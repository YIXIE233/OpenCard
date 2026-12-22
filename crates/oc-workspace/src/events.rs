use oc_domain::{Ack, SessionId};
use std::{
    collections::{BTreeMap, VecDeque},
    future::{Future, poll_fn},
    path::PathBuf,
    sync::{Arc, Mutex},
    task::{Poll, Waker},
    time::Duration,
};
use tokio::{
    sync::{OwnedSemaphorePermit, Semaphore},
    time::{Instant, sleep_until},
};

pub const RELIABLE_CAPACITY: usize = 128;
pub const PATH_CAPACITY: usize = 256;
pub const PROGRESS_CAPACITY: usize = 128;
pub const PATH_WINDOW: Duration = Duration::from_millis(120);

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ReliableEvent {
    CommandAck(Ack),
    SaveFinished(SessionId),
    OpenRequest(PathBuf),
    JobFinished { job_id: String },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum PathChangeKind {
    Content,
    Structure,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PathBatch {
    pub changes: BTreeMap<PathBuf, PathChangeKind>,
    pub needs_full_rescan: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LatestProgress {
    pub job_id: String,
    pub completed: u64,
    pub total: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EventEnvelope {
    Reliable(ReliableEvent),
    PathBatch(PathBatch),
    LatestProgress(LatestProgress),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SendError {
    Closed,
    Full,
}

#[derive(Default)]
struct Lanes {
    reliable: VecDeque<(ReliableEvent, OwnedSemaphorePermit)>,
    paths: PathBatch,
    deadline: Option<Instant>,
    progress: BTreeMap<String, LatestProgress>,
    reader: Option<Waker>,
    closed: bool,
}

struct Shared {
    lanes: Mutex<Lanes>,
    slots: Arc<Semaphore>,
}

#[derive(Clone)]
pub struct WorkspaceHandle(Arc<Shared>);

pub struct WorkspaceEvents(WorkspaceHandle);

impl WorkspaceHandle {
    pub fn new() -> (Self, WorkspaceEvents) {
        let handle = Self(Arc::new(Shared {
            lanes: Mutex::new(Lanes::default()),
            slots: Arc::new(Semaphore::new(RELIABLE_CAPACITY)),
        }));
        (handle.clone(), WorkspaceEvents(handle))
    }

    /// Wait for space; accepted reliable events are delivered in insertion order.
    pub async fn send_reliable(&self, event: ReliableEvent) -> Result<(), SendError> {
        let permit = self
            .0
            .slots
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| SendError::Closed)?;
        self.enqueue(event, permit)
    }

    /// Nonblocking producers must retry on Full, not drop reliable messages.
    pub fn try_send_reliable(&self, event: ReliableEvent) -> Result<(), SendError> {
        let permit = self
            .0
            .slots
            .clone()
            .try_acquire_owned()
            .map_err(|error| match error {
                tokio::sync::TryAcquireError::Closed => SendError::Closed,
                tokio::sync::TryAcquireError::NoPermits => SendError::Full,
            })?;
        self.enqueue(event, permit)
    }

    fn enqueue(&self, event: ReliableEvent, permit: OwnedSemaphorePermit) -> Result<(), SendError> {
        self.publish(|lanes| {
            lanes.reliable.push_back((event, permit));
            Ok(true)
        })
    }

    pub fn publish_path(&self, path: PathBuf, kind: PathChangeKind) -> Result<(), SendError> {
        self.publish(|lanes| {
            if path.components().any(|part| part.as_os_str() == ".git") {
                return Ok(false);
            }
            let first = lanes.deadline.is_none();
            if first {
                lanes.deadline = Some(Instant::now() + PATH_WINDOW);
            }
            if let Some(previous) = lanes.paths.changes.get_mut(&path) {
                *previous = (*previous).max(kind);
            } else if lanes.paths.changes.len() < PATH_CAPACITY {
                lanes.paths.changes.insert(path, kind);
            } else {
                lanes.paths.needs_full_rescan = true;
            }
            Ok(first)
        })
    }

    /// At capacity, existing jobs can still replace their unread snapshot.
    pub fn publish_progress(&self, progress: LatestProgress) -> Result<(), SendError> {
        self.publish(|lanes| {
            if lanes.progress.len() == PROGRESS_CAPACITY
                && !lanes.progress.contains_key(&progress.job_id)
            {
                return Err(SendError::Full);
            }
            lanes.progress.insert(progress.job_id.clone(), progress);
            Ok(true)
        })
    }

    fn publish(
        &self,
        update: impl FnOnce(&mut Lanes) -> Result<bool, SendError>,
    ) -> Result<(), SendError> {
        let wake = {
            let mut lanes = self.0.lanes.lock().unwrap();
            if lanes.closed {
                return Err(SendError::Closed);
            }
            update(&mut lanes)?.then(|| lanes.reader.take()).flatten()
        };
        if let Some(wake) = wake {
            wake.wake();
        }
        Ok(())
    }

    /// Stop accepting events, release blocked writers, and flush accepted work.
    pub fn close(&self) {
        let wake = {
            let mut lanes = self.0.lanes.lock().unwrap();
            lanes.closed = true;
            lanes.reader.take()
        };
        self.0.slots.close();
        if let Some(wake) = wake {
            wake.wake();
        }
    }

    pub fn is_closed(&self) -> bool {
        self.0.lanes.lock().unwrap().closed
    }
}

struct ReadRegistration<'a>(&'a Shared);

impl Drop for ReadRegistration<'_> {
    fn drop(&mut self) {
        self.0.lanes.lock().unwrap().reader.take();
    }
}

impl WorkspaceEvents {
    pub async fn next_batch(&mut self) -> Option<Vec<EventEnvelope>> {
        let registration = ReadRegistration(&self.0.0);
        let mut timer = None;
        poll_fn(|cx| {
            let mut lanes = registration.0.lanes.lock().unwrap();
            let paths_ready = lanes.deadline.is_some_and(|deadline| {
                lanes.closed
                    || timer
                        .get_or_insert_with(|| Box::pin(sleep_until(deadline)))
                        .as_mut()
                        .poll(cx)
                        .is_ready()
            });
            if lanes.reliable.is_empty() && lanes.progress.is_empty() && !paths_ready {
                if lanes.closed {
                    return Poll::Ready(None);
                }
                if !lanes
                    .reader
                    .as_ref()
                    .is_some_and(|reader| reader.will_wake(cx.waker()))
                {
                    lanes.reader = Some(cx.waker().clone());
                }
                return Poll::Pending;
            }
            // Release permits outside the mutex: waking a sender must never run under it.
            let reliable = std::mem::take(&mut lanes.reliable);
            let paths = paths_ready.then(|| {
                lanes.deadline = None;
                std::mem::take(&mut lanes.paths)
            });
            let progress = std::mem::take(&mut lanes.progress);
            drop(lanes);
            let mut result: Vec<_> = reliable
                .into_iter()
                .map(|(event, _)| EventEnvelope::Reliable(event))
                .collect();
            result.extend(paths.map(EventEnvelope::PathBatch));
            result.extend(progress.into_values().map(EventEnvelope::LatestProgress));
            Poll::Ready(Some(result))
        })
        .await
    }
}

impl Drop for WorkspaceEvents {
    fn drop(&mut self) {
        self.0.close();
        let mut lanes = self.0.0.lanes.lock().unwrap();
        *lanes = Lanes {
            closed: true,
            ..Lanes::default()
        };
    }
}

#[cfg(test)]
mod tests;

use nsh_core::prelude::*;
use oc_workspace::{
    EventEnvelope, PathChangeKind, ReliableEvent, WorkspaceEvents, WorkspaceHandle,
};
use serde_json::{Value, json};
use std::{
    future::{Future, poll_fn},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering::SeqCst},
        mpsc,
    },
    task::{Context, Wake, Waker},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const BURSTS: usize = 50;

#[derive(Default)]
struct Counts {
    polls: AtomicUsize,
    wakes: AtomicUsize,
}

struct CountWake(Arc<Counts>, Waker);

impl Wake for CountWake {
    fn wake(self: Arc<Self>) {
        self.wake_by_ref();
    }

    fn wake_by_ref(self: &Arc<Self>) {
        self.0.wakes.fetch_add(1, SeqCst);
        self.1.wake_by_ref();
    }
}

struct Worker {
    cancel: Option<mpsc::Sender<()>>,
    join: Option<JoinHandle<()>>,
}

impl Drop for Worker {
    fn drop(&mut self) {
        self.cancel.take();
        if let Some(join) = self.join.take() {
            let _ = join.join();
        }
    }
}

/// One subscriber. Close, await the read loop, then dispose.
#[class]
/// A single-consumer stream with no timer-based polling.
pub struct OcEventStream {
    handle: WorkspaceHandle,
    reader: Option<WorkspaceEvents>,
    counts: Arc<Counts>,
    probe_times: Arc<Mutex<Vec<Instant>>>,
    worker: Option<Worker>,
    probe_started: bool,
}

#[class]
impl OcEventStream {
    /// Wait until an event arrives or the stream is closed.
    pub async fn next_batch(this: Instance<Self>) -> Result<String, String> {
        let (reader, counts) =
            this.with_mut(|stream| (stream.reader.take(), stream.counts.clone()));
        let mut reader = reader.ok_or("concurrent nextBatch")?;
        let delivered = {
            let mut batch = std::pin::pin!(reader.next_batch());
            let mut wakers: Option<(Waker, Waker)> = None;
            poll_fn(|cx| {
                counts.polls.fetch_add(1, SeqCst);
                if !wakers
                    .as_ref()
                    .is_some_and(|(real, _)| real.will_wake(cx.waker()))
                {
                    let real = cx.waker().clone();
                    let counted = Waker::from(Arc::new(CountWake(counts.clone(), real.clone())));
                    wakers = Some((real, counted));
                }
                let (_, counted) = wakers.as_ref().unwrap();
                batch.as_mut().poll(&mut Context::from_waker(counted))
            })
            .await
        };
        let payload = delivered.map_or_else(String::new, |events| {
            Value::Array(events.into_iter().map(encode_event).collect()).to_string()
        });
        this.with_mut(move |stream| stream.reader = Some(reader));
        Ok(payload)
    }

    /// Whether the producer side has closed.
    pub fn is_closed(&self) -> bool {
        self.handle.is_closed()
    }

    /// Close the stream, wake a parked receiver, and join its test producer.
    pub fn close(&mut self) {
        self.handle.close();
        self.worker.take();
    }

    /// Milliseconds elapsed since the numbered Wave 0 diagnostic event was sent.
    pub fn ack_ms(&self, sequence: u32) -> f64 {
        self.probe_times
            .lock()
            .unwrap()
            .get(sequence.saturating_sub(1) as usize)
            .map_or(-1., |at| at.elapsed().as_secs_f64() * 1000.)
    }

    /// Return close, receiver, delivery, poll, and wake counters as JSON.
    pub fn stats(&self) -> String {
        json!({
            "closed": self.is_closed(), "pending": self.reader.is_none(),
            "sent": self.probe_times.lock().unwrap().len(),
            "polls": self.counts.polls.load(SeqCst), "wakes": self.counts.wakes.load(SeqCst),
        })
        .to_string()
    }

    /// Independent test clock; the event channel itself never checks for idle.
    pub async fn idle_sample(this: Instance<Self>) -> String {
        tokio::time::sleep(Duration::from_millis(30)).await;
        let (counts, pending) =
            this.with(|stream| (stream.counts.clone(), stream.reader.is_none()));
        let start = Instant::now();
        let polls = counts.polls.load(SeqCst);
        let wakes = counts.wakes.load(SeqCst);
        tokio::time::sleep(Duration::from_secs(2)).await;
        json!({
            "pending": pending, "ms": start.elapsed().as_millis(),
            "polls": counts.polls.load(SeqCst) - polls, "wakes": counts.wakes.load(SeqCst) - wakes,
        })
        .to_string()
    }
}

impl OcEventStream {
    /// Create an open stream with an empty reliable FIFO and idle path/progress lanes.
    pub(crate) fn new() -> Self {
        let (handle, reader) = WorkspaceHandle::new();
        Self {
            handle,
            reader: Some(reader),
            counts: Arc::new(Counts::default()),
            probe_times: Arc::new(Mutex::new(Vec::new())),
            worker: None,
            probe_started: false,
        }
    }

    /// Launch one finite producer with exactly 50 ordered diagnostic events.
    pub(crate) fn start_probe(&mut self) -> Result<(), String> {
        if self.is_closed() || self.probe_started {
            return Err("diagnostic requires an open, unused stream".into());
        }
        let (cancel, stop) = mpsc::channel();
        let handle = self.handle.clone();
        let times = self.probe_times.clone();
        let join = thread::Builder::new()
            .name("oc-wave0-probe".into())
            .spawn(move || {
                for sequence in 1..=BURSTS {
                    if stop.recv_timeout(Duration::from_millis(8))
                        != Err(mpsc::RecvTimeoutError::Timeout)
                    {
                        break;
                    }
                    // This finite diagnostic is the only producer on this stream and fits in the FIFO.
                    times.lock().unwrap().push(Instant::now());
                    let event = ReliableEvent::JobFinished {
                        job_id: format!("wave0:{sequence}"),
                    };
                    if handle.try_send_reliable(event).is_err() {
                        times.lock().unwrap().pop();
                        break;
                    }
                }
            })
            .map_err(|error| error.to_string())?;
        self.worker = Some(Worker {
            cancel: Some(cancel),
            join: Some(join),
        });
        self.probe_started = true;
        Ok(())
    }
}

impl Drop for OcEventStream {
    fn drop(&mut self) {
        self.close();
    }
}

fn encode_event(event: EventEnvelope) -> Value {
    match event {
        EventEnvelope::Reliable(ReliableEvent::JobFinished { job_id }) => {
            json!({"lane":"reliable", "kind":"jobFinished", "jobId":job_id})
        }
        EventEnvelope::Reliable(ReliableEvent::CommandAck(ack)) => {
            json!({"lane":"reliable", "kind":"commandAck", "ack":format!("{ack:?}")})
        }
        EventEnvelope::Reliable(ReliableEvent::SaveFinished(id)) => {
            json!({"lane":"reliable", "kind":"saveFinished", "sessionId":id.0})
        }
        EventEnvelope::Reliable(ReliableEvent::OpenRequest(path)) => {
            json!({"lane":"reliable", "kind":"openRequest", "path":path.to_string_lossy()})
        }
        EventEnvelope::PathBatch(batch) => {
            let paths: Vec<_> = batch
                .changes
                .into_iter()
                .map(|(path, kind)| {
                    let kind = match kind {
                        PathChangeKind::Content => "content",
                        PathChangeKind::Structure => "structure",
                    };
                    json!({"path":path.to_string_lossy(), "kind":kind})
                })
                .collect();
            json!({"lane":"pathBatch", "paths":paths, "needsFullRescan":batch.needs_full_rescan})
        }
        EventEnvelope::LatestProgress(progress) => json!({
            "lane":"latestProgress", "jobId":progress.job_id,
            "completed":progress.completed.to_string(), "total":progress.total.to_string(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::task::Poll;

    #[tokio::test]
    async fn parked_reader_is_not_polled_and_close_wakes_it() {
        let stream = Instance::new(OcEventStream::new());
        let mut read = std::pin::pin!(OcEventStream::next_batch(stream.clone()));
        assert!(poll_fn(|cx| Poll::Ready(read.as_mut().poll(cx).is_pending())).await);
        let counts = stream.with(|s| s.counts.clone());
        tokio::time::sleep(Duration::from_millis(30)).await;
        assert_eq!(
            (counts.polls.load(SeqCst), counts.wakes.load(SeqCst)),
            (1, 0)
        );
        stream.with_mut(OcEventStream::close);
        assert_eq!(counts.wakes.load(SeqCst), 1);
        assert_eq!(read.await.unwrap(), "");
    }
}

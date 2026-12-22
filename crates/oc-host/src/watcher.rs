use notify::{
    Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
    event::{ModifyKind, RenameMode},
};
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashMap},
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, TrySendError},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

pub const FILE_CHANGE_BATCH_MS: u64 = 120;
pub const FILE_CHANGE_BATCH_MAX: usize = 256;
const WINDOW: Duration = Duration::from_millis(FILE_CHANGE_BATCH_MS);
const ECHO_TTL: Duration = Duration::from_secs(2);
static WATCHER_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Default)]
pub struct WriteEchoes(Arc<Mutex<HashMap<PathBuf, (Instant, Option<blake3::Hash>)>>>);

fn path_key(path: &Path) -> PathBuf {
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let normalized = fs::canonicalize(parent).ok().zip(path.file_name());
    normalized.map_or_else(|| path.to_owned(), |(parent, name)| parent.join(name))
}

impl WriteEchoes {
    pub(crate) fn mark_temporary(&self, path: &Path) {
        self.insert(path_key(path), None, &mut self.0.lock().unwrap());
    }

    pub(crate) fn commit(
        &self,
        path: &Path,
        hash: blake3::Hash,
        persist: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<()> {
        let key = path_key(path);
        let mut echoes = self.0.lock().unwrap();
        persist()?;
        self.insert(key, Some(hash), &mut echoes);
        Ok(())
    }

    fn insert(
        &self,
        path: PathBuf,
        hash: Option<blake3::Hash>,
        echoes: &mut HashMap<PathBuf, (Instant, Option<blake3::Hash>)>,
    ) {
        let now = Instant::now();
        echoes.retain(|_, (until, _)| *until > now);
        echoes.insert(path, (now + ECHO_TTL, hash));
    }

    fn expected(&self, path: &Path) -> Option<Option<blake3::Hash>> {
        let echoes = self.0.lock().unwrap();
        if echoes.is_empty() {
            return None;
        }
        echoes
            .get(&path_key(path))
            .filter(|(until, _)| *until > Instant::now())
            .map(|(_, hash)| *hash)
    }

    fn matches(&self, change: &FileChange) -> bool {
        if change.old_path.is_some() {
            return false;
        }
        match self.expected(&change.path) {
            None => false,
            Some(None) => true,
            Some(Some(expected)) => {
                let Ok(file) = File::open(&change.path) else {
                    return false;
                };
                let mut hasher = blake3::Hasher::new();
                hasher.update_reader(file).is_ok() && hasher.finalize() == expected
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChangeKind {
    Unknown,
    Content,
    Structure,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: PathBuf,
    pub kind: ChangeKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChangeBatch {
    pub id: String,
    pub root: PathBuf,
    pub changes: Vec<FileChange>,
    pub needs_full_rescan: bool,
}

pub struct DirectoryWatcher {
    id: String,
    watcher: Option<RecommendedWatcher>,
    worker: Option<JoinHandle<()>>,
}

impl DirectoryWatcher {
    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn stop_watching(self) {}
}

impl Drop for DirectoryWatcher {
    fn drop(&mut self) {
        drop(self.watcher.take()); // Close the event sender, then drain the last batch.
        if let Some(worker) = self.worker.take()
            && worker.thread().id() != thread::current().id()
        {
            let _ = worker.join();
        }
    }
}

pub fn watch_directory(
    root: &Path,
    echoes: WriteEchoes,
    emit: impl FnMut(FileChangeBatch) + Send + 'static,
) -> notify::Result<DirectoryWatcher> {
    let id = WATCHER_ID.fetch_add(1, Ordering::Relaxed).to_string();
    let root = std::path::absolute(root)?;
    let (tx, rx) = mpsc::sync_channel(FILE_CHANGE_BATCH_MAX);
    let overflow = Arc::new(AtomicBool::new(false));
    let signal = Arc::clone(&overflow);
    let mut watcher = notify::recommended_watcher(move |event| {
        if let Err(TrySendError::Full(_)) = tx.try_send(event) {
            signal.store(true, Ordering::Release);
        }
    })?;
    watcher.watch(&root, RecursiveMode::Recursive)?;
    let event_id = id.clone();
    let worker = thread::Builder::new()
        .name("opencard-watch".into())
        .spawn(move || deliver(event_id, root, echoes, rx, overflow, emit))?;
    Ok(DirectoryWatcher {
        id,
        watcher: Some(watcher),
        worker: Some(worker),
    })
}

#[derive(Default)]
struct Pending {
    changes: BTreeMap<PathBuf, FileChange>,
    from: Option<(PathBuf, Option<usize>)>,
    rescan: bool,
}

fn ignored(path: &Path) -> bool {
    path.components()
        .any(|part| part.as_os_str().eq_ignore_ascii_case(".git"))
}

impl Pending {
    fn insert(
        &mut self,
        path: PathBuf,
        kind: ChangeKind,
        old_path: Option<PathBuf>,
        echoes: &WriteEchoes,
    ) {
        if ignored(&path) || echoes.expected(&path) == Some(None) {
            return;
        }
        if let Some(change) = self.changes.get_mut(&path) {
            change.kind = change.kind.max(kind);
            if old_path.is_some() {
                change.old_path = old_path;
            }
        } else if self.changes.len() == FILE_CHANGE_BATCH_MAX {
            self.rescan = true;
        } else {
            self.changes.insert(
                path.clone(),
                FileChange {
                    path,
                    kind,
                    old_path,
                },
            );
        }
    }

    fn renamed(&mut self, old: PathBuf, new: PathBuf, echoes: &WriteEchoes) {
        if ignored(&new) {
            self.insert(old, ChangeKind::Structure, None, echoes);
        } else {
            self.changes.remove(&old);
            let old = (!ignored(&old) && echoes.expected(&old) != Some(None)).then_some(old);
            self.insert(new, ChangeKind::Structure, old, echoes);
        }
    }

    fn event(&mut self, event: Event, echoes: &WriteEchoes) {
        self.rescan |= event.need_rescan();
        let tracker = event.tracker();
        let kind = match event.kind {
            EventKind::Create(_)
            | EventKind::Remove(_)
            | EventKind::Modify(ModifyKind::Name(_)) => ChangeKind::Structure,
            EventKind::Modify(ModifyKind::Data(_)) => ChangeKind::Content,
            EventKind::Modify(_) | EventKind::Any | EventKind::Other => ChangeKind::Unknown,
            EventKind::Access(_) => return,
        };
        let mut paths = event.paths;
        match (event.kind, paths.len()) {
            (EventKind::Modify(ModifyKind::Name(RenameMode::Both | RenameMode::Any)), 2) => {
                let new = paths.pop().unwrap();
                self.renamed(paths.pop().unwrap(), new, echoes);
                self.from = None;
            }
            (EventKind::Modify(ModifyKind::Name(RenameMode::From)), 1) => {
                let old = paths.pop().unwrap();
                self.insert(old.clone(), kind, None, echoes);
                self.from = Some((old, tracker));
            }
            (EventKind::Modify(ModifyKind::Name(RenameMode::To)), 1) => {
                let new = paths.pop().unwrap();
                if let Some((old, cookie)) = self.from.take()
                    && cookie == tracker
                {
                    self.renamed(old, new, echoes);
                } else {
                    self.insert(new, kind, None, echoes);
                }
            }
            _ => {
                if self.from.as_ref().is_some_and(|(_, id)| id.is_none()) {
                    self.from = None;
                }
                for path in paths {
                    self.insert(path, kind, None, echoes);
                }
            }
        }
    }

    fn drain(&mut self, echoes: &WriteEchoes) -> (Vec<FileChange>, bool) {
        let changes = std::mem::take(&mut self.changes)
            .into_values()
            .filter(|change| !echoes.matches(change))
            .collect();
        (changes, std::mem::take(&mut self.rescan))
    }
}

fn deliver(
    id: String,
    root: PathBuf,
    echoes: WriteEchoes,
    rx: Receiver<notify::Result<Event>>,
    overflow: Arc<AtomicBool>,
    mut emit: impl FnMut(FileChangeBatch),
) {
    let mut pending = Pending::default();
    let mut deadline = None;
    loop {
        let result = match deadline {
            None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
            Some(end) => rx.recv_timeout(
                Instant::now()
                    .checked_duration_since(end)
                    .map_or_else(|| end - Instant::now(), |_| Duration::ZERO),
            ),
        };
        let disconnected = matches!(result, Err(RecvTimeoutError::Disconnected));
        match result {
            Ok(Ok(event)) => pending.event(event, &echoes),
            Ok(Err(_)) => pending.rescan = true,
            Err(_) => {}
        }
        pending.rescan |= overflow.swap(false, Ordering::AcqRel);
        if !pending.changes.is_empty() || pending.rescan {
            let end = *deadline.get_or_insert_with(|| Instant::now() + WINDOW);
            if disconnected
                || pending.changes.len() == FILE_CHANGE_BATCH_MAX
                || Instant::now() >= end
            {
                let (changes, needs_full_rescan) = pending.drain(&echoes);
                if needs_full_rescan || !changes.is_empty() {
                    emit(FileChangeBatch {
                        id: id.clone(),
                        root: root.clone(),
                        changes,
                        needs_full_rescan,
                    });
                }
                deadline = None;
            }
        }
        if disconnected {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::StdFileService;
    use notify::event::{CreateKind, DataChange};

    #[test]
    fn keeps_packages_and_rename_identity_and_upgrades_content_to_structure() {
        let echoes = WriteEchoes::default();
        let mut pending = Pending::default();
        let old = PathBuf::from(".opencard/packages/old.ocpack");
        let new = PathBuf::from(".opencard/packages/new.ocpack");
        let modify = EventKind::Modify(ModifyKind::Data(DataChange::Any));
        pending.event(
            Event::new(modify)
                .add_path(".git/index".into())
                .add_path(new.clone()),
            &echoes,
        );
        pending.event(
            Event::new(EventKind::Modify(ModifyKind::Name(RenameMode::Both)))
                .add_path(old.clone())
                .add_path(new.clone()),
            &echoes,
        );
        pending.event(Event::new(modify).add_path(new.clone()), &echoes);
        let (changes, rescan) = pending.drain(&echoes);
        assert!(!rescan);
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].path, new);
        assert_eq!(changes[0].old_path.as_ref(), Some(&old));
        assert_eq!(changes[0].kind, ChangeKind::Structure);
    }

    #[test]
    fn bounds_batch_and_flags_overflow() {
        let echoes = WriteEchoes::default();
        let mut pending = Pending::default();
        let mut event = Event::new(EventKind::Create(CreateKind::File));
        event.paths = (0..300).map(|i| PathBuf::from(i.to_string())).collect();
        pending.event(event, &echoes);
        let (changes, rescan) = pending.drain(&echoes);
        assert_eq!(changes.len(), 256);
        assert!(rescan);
    }

    #[test]
    fn suppresses_exact_self_write_but_not_different_bytes() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("card");
        let service = StdFileService::new();
        let echoes = service.echoes();
        service.replace_atomic_hashed(&file, b"mine").unwrap();
        let change = FileChange {
            path: file.clone(),
            kind: ChangeKind::Structure,
            old_path: None,
        };
        assert!(echoes.matches(&change));
        fs::write(&file, b"theirs").unwrap();
        assert!(!echoes.matches(&change));
    }

    #[test]
    fn notifies_on_real_recursive_changes() {
        let root = tempfile::tempdir().unwrap();
        let nested = root.path().join(".opencard/packages");
        fs::create_dir_all(&nested).unwrap();
        let (tx, rx) = mpsc::channel();
        let watcher = watch_directory(root.path(), WriteEchoes::default(), move |batch| {
            let _ = tx.send(batch);
        })
        .unwrap();
        fs::write(nested.join("shared.ocpack"), b"new pack").unwrap();
        let batch = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(batch.id, watcher.id());
        assert!(
            batch
                .changes
                .iter()
                .any(|c| c.path.ends_with(".opencard/packages/shared.ocpack"))
        );
    }
}

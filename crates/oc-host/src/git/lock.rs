use super::error::GitServiceResult;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError, RwLock};

static REPOSITORY_LOCKS: Mutex<BTreeMap<String, Arc<RwLock<()>>>> = Mutex::new(BTreeMap::new());

pub(crate) fn repository_lock(project_root: &str) -> Arc<RwLock<()>> {
    let key = project_root
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_owned();
    REPOSITORY_LOCKS
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .entry(key)
        .or_default()
        .clone()
}

// 持锁线程 panic 只污染锁本身，取回内层值继续用，别让一次失败让这个仓库的 git 命令永久不可用。
pub(crate) fn run_shared<T>(
    project_root: &str,
    operation: impl FnOnce() -> GitServiceResult<T>,
) -> GitServiceResult<T> {
    tokio::task::block_in_place(|| {
        let lock = repository_lock(project_root);
        let _guard = lock.read().unwrap_or_else(PoisonError::into_inner);
        operation()
    })
}

pub(crate) fn run_exclusive<T>(
    project_root: &str,
    operation: impl FnOnce() -> GitServiceResult<T>,
) -> GitServiceResult<T> {
    tokio::task::block_in_place(|| {
        let lock = repository_lock(project_root);
        let _guard = lock.write().unwrap_or_else(PoisonError::into_inner);
        operation()
    })
}

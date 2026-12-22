//! 包缓存根维护：使用印记、半成品回收、按最近使用淘汰、拒绝访问重试。
//!
//! 缓存根由调用方传入，根内部的一切由本模块拥有，包括集合目录里的印记文件。

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use super::types::{STAGING_PREFIX, USED_PREFIX};

/// 缓存根来自前端，所以这里确认它是绝对路径：相对路径会落在进程的工作目录上，
/// 那是"缓存跑到了谁都找不到的地方"，不是可以接受的降级。
pub(crate) fn absolute_snapshots_root(raw: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(raw);
    if !path.is_absolute() {
        return Err("The package cache root must be an absolute path".to_string());
    }
    Ok(path)
}

pub(crate) fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub(crate) fn stamp_path(snapshots_root: &Path, fingerprint: &str) -> PathBuf {
    snapshots_root.join(format!("{USED_PREFIX}{fingerprint}"))
}

/// 记下"这个包刚被用到"。写在文件内容里而不是靠长度：非空写入才一定会刷新修改时间。
/// 写不进去不算失败 —— 最坏只是清理时先删它。
pub(crate) fn mark_used(snapshots_root: &Path, fingerprint: &str) {
    let _ = std::fs::write(
        stamp_path(snapshots_root, fingerprint),
        now_millis().to_string(),
    );
}

pub(crate) fn modified_at(path: &Path) -> SystemTime {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .unwrap_or(UNIX_EPOCH)
}

/// 一个目录自身占用的字节数，递归。原在 `app_storage::directory_bytes`，
/// 只按调用方给的绝对路径现量；读不出来的条目按 0 算，不报错。
pub(crate) fn directory_bytes(path: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    let mut total = 0_u64;
    for entry in entries.flatten() {
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.is_dir() {
            total = total.saturating_add(directory_bytes(&entry.path()));
        } else {
            total = total.saturating_add(metadata.len());
        }
    }
    total
}

/// Windows 上刚写出成百上千个文件后立刻换目录/删目录，会被杀毒软件或索引器的短暂占住挡成
/// "拒绝访问"（os error 5）；稍等重试通常就过去了。其它错误直接返回，不掩盖真实问题。
pub(crate) fn retry_access_denied<T>(
    mut operation: impl FnMut() -> std::io::Result<T>,
) -> std::io::Result<T> {
    let mut denied = None;
    for attempt in 0..5 {
        match operation() {
            Ok(value) => return Ok(value),
            Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied => {
                denied = Some(error);
                std::thread::sleep(std::time::Duration::from_millis(50 * (attempt + 1)));
            }
            Err(error) => return Err(error),
        }
    }
    Err(denied.expect("a denied attempt was recorded"))
}

/// 半个解压目录是进程被中断时留下的，直接删；用户手删缓存也不需要任何恢复。
pub(crate) fn recover_unpacking(snapshots_root: &Path) -> Result<(), String> {
    let entries = match std::fs::read_dir(snapshots_root) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(format!("Cannot read the package cache: {error}")),
    };
    for entry in entries {
        let path = entry.map_err(|error| error.to_string())?.path();
        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("");
        if name.starts_with(STAGING_PREFIX) {
            let _ = retry_access_denied(|| std::fs::remove_dir_all(&path));
        }
    }
    Ok(())
}

/// 超过上限就按"最后一次用到"从旧到新删，直到降回上限以内。
///
/// "最后用到"取自 `.used.<指纹>` 的修改时间，没有印记的按最旧算（刚解开就盖了印记，
/// 所以没有印记只意味着印记被删了）。占用字节数现量一次：目录名是内容指纹，量出来的
/// 值不会变，而省这一次遍历不值得再维护一份必须和磁盘保持一致的清单。
pub(crate) fn prune_cache(snapshots_root: &Path, max_bytes: u64) -> Result<(), String> {
    let entries = match std::fs::read_dir(snapshots_root) {
        Ok(entries) => entries,
        // 还没有任何包被解开过：没有东西要清，这不是错误。
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(format!("Cannot read the package cache: {error}")),
    };
    let mut packages: Vec<(String, PathBuf, u64)> = Vec::new();
    let mut used_at = HashMap::new();
    for entry in entries {
        let path = entry.map_err(|error| error.to_string())?.path();
        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_string();
        if path.is_dir() {
            // 半个解压目录以 `.` 开头，不是包。
            if name.starts_with('.') {
                continue;
            }
            let bytes = directory_bytes(&path);
            packages.push((name, path, bytes));
        } else if let Some(fingerprint) = name.strip_prefix(USED_PREFIX) {
            used_at.insert(fingerprint.to_string(), modified_at(&path));
        }
    }
    // 目录已经不在的印记留着只会攒垃圾，顺手清掉。
    for fingerprint in used_at.keys() {
        if !packages.iter().any(|(name, _, _)| name == fingerprint) {
            let _ = std::fs::remove_file(stamp_path(snapshots_root, fingerprint));
        }
    }
    let total = packages.iter().map(|(_, _, bytes)| *bytes).sum::<u64>();
    if total <= max_bytes {
        return Ok(());
    }
    packages.sort_by_key(|(name, _, _)| *used_at.get(name).unwrap_or(&UNIX_EPOCH));
    let mut remaining = total;
    for (name, path, bytes) in packages {
        if remaining <= max_bytes {
            break;
        }
        if retry_access_denied(|| std::fs::remove_dir_all(&path)).is_ok() {
            remaining = remaining.saturating_sub(bytes);
            let _ = std::fs::remove_file(stamp_path(snapshots_root, &name));
        }
    }
    Ok(())
}

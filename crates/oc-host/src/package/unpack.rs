//! 解开一个包：校验指纹、落到指纹命名的缓存目录、盖使用印记。
//!
//! 解开是派生的：缓存删掉不影响任何东西，下次用到会重新解一遍。
//! 目录名就是内容指纹，所以同一个包被多少个项目用到都只解一次。

use std::fs::File;
use std::io::{Read, Seek};
use std::path::Path;
use std::sync::{Mutex, OnceLock};

use super::archive::{declared_fingerprint, hash_projection, manifest_text, open_archive};
use super::cache::{
    absolute_snapshots_root, mark_used, now_millis, recover_unpacking, retry_access_denied,
};
use super::types::{
    ArchiveProjection, MANIFEST_PATH, NativeResourcePackageUnpack, STAGING_PREFIX,
    UnpackResourcePackageRequest,
};

pub(crate) static PACKAGE_MUTATION_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

/// 解开一个包到 staging 目录。条目表已经在 `open_archive` 里校验过，
/// 这里只做落盘；目标路径由校验过的包内路径拼成。
pub(crate) fn extract_into<R: Read + Seek>(
    projection: &mut ArchiveProjection<R>,
    staging: &Path,
) -> Result<(), String> {
    std::fs::create_dir_all(staging)
        .map_err(|error| format!("Cannot create the package staging directory: {error}"))?;
    for entry in projection.entries.clone() {
        let mut zip_file = projection
            .archive
            .by_index(entry.index)
            .map_err(|error| format!("Cannot read {}: {error}", entry.path))?;
        let destination = staging.join(&entry.path);
        if let Some(parent) = destination.parent() {
            std::fs::create_dir_all(parent).map_err(|error| {
                format!("Cannot create the directory for {}: {error}", entry.path)
            })?;
        }
        let mut out = File::create(&destination)
            .map_err(|error| format!("Cannot write {}: {error}", entry.path))?;
        std::io::copy(&mut zip_file, &mut out)
            .map_err(|error| format!("Cannot write {}: {error}", entry.path))?;
    }
    Ok(())
}

/// 解开核心（泛型读取器）。同一时刻只允许一次解开：两个项目同时开、
/// 各带同一个包时，两边会撞进同一个目标目录。
pub fn unpack_projection_blocking<R: Read + Seek>(
    projection: &mut ArchiveProjection<R>,
    fingerprint: &str,
    snapshots_root: &str,
) -> Result<NativeResourcePackageUnpack, String> {
    let _guard = PACKAGE_MUTATION_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "Package mutation lock is poisoned".to_string())?;

    let manifest = manifest_text(projection)?;
    let declared = declared_fingerprint(projection)?;
    if declared != fingerprint {
        return Err("Package changed since it was inspected".to_string());
    }
    // 纸条是声明，重算是核对：这一步才让"指纹 = 内容"成立，也正因为它成立，
    // 指纹才可以拿去做目录名。
    if hash_projection(projection)? != declared {
        return Err("Package content does not match its fingerprint".to_string());
    }

    let root = absolute_snapshots_root(snapshots_root)?;
    std::fs::create_dir_all(&root)
        .map_err(|error| format!("Cannot create the package cache: {error}"))?;
    recover_unpacking(&root)?;
    let target = root.join(&declared);
    if target.is_dir() {
        // 已经解过了。清单对不上说明有另一个内容不同的包自称同一个指纹 —— 那不是一个包。
        let installed = std::fs::read_to_string(target.join(MANIFEST_PATH)).unwrap_or_default();
        if installed != manifest {
            return Err("Package content does not match its fingerprint".to_string());
        }
        mark_used(&root, &declared);
        return Ok(NativeResourcePackageUnpack {
            root_path: target.to_string_lossy().to_string(),
        });
    }

    let staging = root.join(format!("{STAGING_PREFIX}{}", now_millis()));
    let _ = retry_access_denied(|| std::fs::remove_dir_all(&staging));
    if let Err(error) = extract_into(projection, &staging) {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(error);
    }
    if let Err(error) = std::fs::rename(&staging, &target) {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(format!(
            "Cannot move the unpacked package into place: {error}"
        ));
    }
    mark_used(&root, &declared);
    // 这里不淘汰：会话中缓存是活的，另一个打开的项目可能正在读某个包目录；工作集超过上限时，
    // 「解开这份就淘汰那份」还会和前端的重新排队形成死循环。淘汰只在启动维护做一次。
    // ponytail: 上限是全局的，需要超过它的项目每次启动都要重解压；真有人抱怨再把上限做成设置。
    Ok(NativeResourcePackageUnpack {
        root_path: target.to_string_lossy().to_string(),
    })
}

/// 文件路径入口，签名与原版一致：canonicalize 后开归档，再走泛型核心。
pub(crate) fn unpack_blocking(
    request: &UnpackResourcePackageRequest,
) -> Result<NativeResourcePackageUnpack, String> {
    let source = std::fs::canonicalize(&request.source_path)
        .map_err(|error| format!("Cannot access package: {error}"))?;
    let mut projection = open_archive(&source)?;
    unpack_projection_blocking(
        &mut projection,
        &request.fingerprint,
        &request.snapshots_root,
    )
}

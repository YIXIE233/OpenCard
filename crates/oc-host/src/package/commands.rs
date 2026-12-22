//! 无 Tauri 的命令层：签名与原版 `#[tauri::command]` 一致，仅去掉框架依赖。
//!
//! 封面原版返回 `tauri::ipc::Response`，这里改为裸 `Vec<u8>`（无封面时为空字节）；
//! 打包进度原版用 `emit` 事件，这里改为 `build_resource_package` 的回调参数
//! （见 builder.rs）。重活走 `tokio::task::spawn_blocking`，与原版一致。

use super::archive::{inspect_projection, open_archive, read_cover_from_projection};
use super::cache::{absolute_snapshots_root, mark_used, prune_cache, recover_unpacking};
use super::types::{
    NativeResourcePackageInspection, NativeResourcePackageUnpack, ReadResourcePackageRequest,
    UnpackResourcePackageRequest,
};
use super::unpack::unpack_blocking;

/// 读出包是谁、指纹是什么 —— 不解开归档，也不需要知道缓存在哪。
pub async fn read_resource_package(
    request: ReadResourcePackageRequest,
) -> Result<NativeResourcePackageInspection, String> {
    let source = std::fs::canonicalize(&request.source_path)
        .map_err(|error| format!("Cannot access package: {error}"))?;
    let mut projection = open_archive(&source)?;
    inspect_projection(&mut projection)
}

/// 详情视图要的是"这个文件自己长什么样"：只多读封面那一个条目，不解开、也不看项目里的包表。
/// 没有封面、封面比上限大、读不出来都不是错误 —— 返回空字节，界面自己留空。
/// 返回值由原版的 Tauri `Response` 改为裸字节。
pub async fn read_resource_package_cover(
    request: ReadResourcePackageRequest,
) -> Result<Vec<u8>, String> {
    tokio::task::spawn_blocking(move || read_resource_package_cover_blocking(&request))
        .await
        .map_err(|error| format!("Cannot read the package cover: {error}"))?
}

/// 封面同步核心。
pub fn read_resource_package_cover_blocking(
    request: &ReadResourcePackageRequest,
) -> Result<Vec<u8>, String> {
    let source = std::fs::canonicalize(&request.source_path)
        .map_err(|error| format!("Cannot access package: {error}"))?;
    let mut projection = open_archive(&source)?;
    read_cover_from_projection(&mut projection)
}

pub async fn unpack_resource_package(
    request: UnpackResourcePackageRequest,
) -> Result<NativeResourcePackageUnpack, String> {
    tokio::task::spawn_blocking(move || unpack_blocking(&request))
        .await
        .map_err(|error| format!("Cannot unpack the package: {error}"))?
}

/// 盖使用印记。淘汰按"最后一次用到"从旧到新排序，而"用到"发生在项目加载环境那一次 ——
/// 已经解开的包不会再走 unpack，所以印记只能在这里补。指纹不合法就跳过，写不上也不报错：
/// 印记只影响淘汰顺序，不得阻止缓存使用。
pub async fn mark_resource_packages_used(
    snapshots_root: String,
    fingerprints: Vec<String>,
) -> Result<(), String> {
    let root = absolute_snapshots_root(&snapshots_root)?;
    if !root.is_dir() {
        return Ok(());
    }
    for fingerprint in fingerprints
        .iter()
        .filter_map(|value| super::archive::parse_fingerprint(value))
    {
        mark_used(&root, &fingerprint);
    }
    Ok(())
}

/// 应用启动时清一次：删掉中断留下的半个解压目录，并把缓存降回传入的上限以内。
/// 上限由设置决定，所以由前端传进来；它只影响淘汰顺序，不影响任何包能不能用。
pub async fn recover_resource_package_cache(
    snapshots_root: String,
    max_bytes: u64,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let root = absolute_snapshots_root(&snapshots_root)?;
        recover_unpacking(&root)?;
        prune_cache(&root, max_bytes)
    })
    .await
    .map_err(|error| format!("Cannot clean the package cache: {error}"))?
}

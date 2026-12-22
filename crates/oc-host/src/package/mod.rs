//! 资源包：`.ocpack`（zip）的读取、校验、解包缓存与打包。
//!
//! 一个包在 `.opencard/manifest.json` 里自述身份，并带一张
//! `.opencard/fingerprint.txt` 指纹纸条：包内所有文件内容算出来的 sha256。
//! 纸条自己不算在内，所以"内容一样 → 指纹一样"，与压缩方式、写入时间、条目顺序无关。
//!
//! - `read_resource_package` 只随机访问 zip 里两个小条目，**不解开**就知道包是谁、指纹是什么。
//! - `unpack_resource_package` 才真正落到包缓存根下的 `<指纹>/`，同包只解一次。
//! - `build_resource_package` 边写边算哈希，进度走回调；指纹纸条最后写入。
//!
//! 解开是派生的：缓存删掉不影响任何东西，下次用到会重新解一遍。
//! 缓存根由调用方传入；根**内部**的一切由 `cache` 模块拥有。
//!
//! 校验/读取/哈希核心全部泛型于 `R: Read + Seek`（见 `archive`），
//! 文件（`ZipArchive<File>`）与 mmap/内存（`ZipArchive<Cursor<...>>`）共用一条路。

// Keep the original helper surface available to sibling modules and unit tests.
#![allow(unused_imports)]

// 原 resource_package.rs 的导入面放在这里：子模块（含 vfs）`use super::*;` 时和原版一样可达。
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use unicode_normalization::UnicodeNormalization;
use zip::ZipArchive;

mod archive;
mod builder;
mod cache;
mod commands;
#[cfg(test)]
mod tests;
mod types;
mod unpack;
mod vfs;

pub use builder::{build_resource_package, build_resource_package_blocking};
pub use commands::{
    mark_resource_packages_used, read_resource_package, read_resource_package_cover,
    read_resource_package_cover_blocking, recover_resource_package_cache, unpack_resource_package,
};
pub use types::{
    BuildProgress, NativeResourcePackageInspection, NativeResourcePackageUnpack, PROGRESS_EVENT,
    ReadResourcePackageRequest, ResourcePackageBuildFile,
    ResourcePackageBuildPublicBlockCollection, ResourcePackageBuildPublicFont,
    ResourcePackageBuildPublicIconSeries, ResourcePackageBuildRequest, ResourcePackageBuildResult,
    ResourcePackageBuildText, UnpackResourcePackageRequest,
};
pub use unpack::unpack_projection_blocking;
pub use vfs::OcPackMmapVfs;

// 同级 vfs.rs 以 `use super::*;` 取用下列全部原版名字。
pub(crate) use archive::{
    declared_fingerprint, hash_entry_preamble, hash_projection, inspect_projection,
    is_hashed_entry, manifest_cover, manifest_text, normalize_archive_path, open_archive,
    open_archive_from_bytes, open_archive_from_reader, parse_fingerprint, portable_segment,
    project_archive, read_cover_from_projection, read_entry_by_path, read_zip_entry,
};
pub(crate) use builder::{PlannedEntry, archive_entry_path, build_manifest, zip_error};
pub(crate) use cache::{
    absolute_snapshots_root, directory_bytes, mark_used, modified_at, now_millis, prune_cache,
    recover_unpacking, retry_access_denied, stamp_path,
};
pub(crate) use types::{
    ArchiveEntry, ArchiveProjection, CONTENT_HASH_TAG, FINGERPRINT_PATH, MANIFEST_PATH,
    MAX_ARCHIVE_BYTES, MAX_COMPRESSION_RATIO, MAX_ENTRIES, MAX_FILE_BYTES, MAX_FINGERPRINT_BYTES,
    MAX_MANIFEST_BYTES, MAX_PATH_BYTES, MAX_PATH_DEPTH, MAX_UNPACKED_BYTES, STAGING_PREFIX,
    USED_PREFIX,
};
pub(crate) use unpack::{PACKAGE_MUTATION_LOCK, extract_into, unpack_blocking};

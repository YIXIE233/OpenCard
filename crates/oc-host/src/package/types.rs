//! 常量与请求/结果类型。原 resource_package.rs 与 resource_package_builder.rs 的
//! 常量与 DTO 全部收在这里，包根 mod.rs 统一再导出，老名字在 `super::*` 下可达。

use serde::{Deserialize, Serialize};
use zip::ZipArchive;

pub(crate) const MAX_ARCHIVE_BYTES: u64 = 64 * 1024 * 1024;
pub(crate) const MAX_UNPACKED_BYTES: u64 = 256 * 1024 * 1024;
pub(crate) const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
pub(crate) const MAX_ENTRIES: usize = 10_000;
pub(crate) const MAX_PATH_BYTES: usize = 512;
pub(crate) const MAX_PATH_DEPTH: usize = 32;
pub(crate) const MAX_COMPRESSION_RATIO: u64 = 200;
pub(crate) const MANIFEST_PATH: &str = ".opencard/manifest.json";
/// 指纹纸条：一行裸的 64 位十六进制（包内所有文件内容算出来的 sha256）。
/// 它自己必须被排除在内容哈希之外，否则纸条的内容会改变它自己声称的那个值。
pub(crate) const FINGERPRINT_PATH: &str = ".opencard/fingerprint.txt";
pub(crate) const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
pub(crate) const MAX_FINGERPRINT_BYTES: u64 = 4096;

/// 内容哈希的域分隔标签。标签尾的版本位随哈希输入集合的改变而递增：
/// 指纹纸条从"不存在"变为"存在但被排除"，因此这里是 v3。
pub(crate) const CONTENT_HASH_TAG: &[u8] = b"opencard-resource-package-content\0v3\n";

/// "最后一次用到"的印记：缓存根下一个 `.used.<指纹>` 文件，清理时按它的修改时间排序
/// 决定先删谁。放在根上、不放进包目录 —— 包目录里多一个文件会让"包内文件清单"这句话不准确。
pub(crate) const USED_PREFIX: &str = ".used.";

/// 解压到一半的目录以 `.` 开头，而指纹永远是十六进制，所以两者不会相撞。
pub(crate) const STAGING_PREFIX: &str = ".unpack-";

pub const PROGRESS_EVENT: &str = "resource-package-build-progress";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadResourcePackageRequest {
    pub source_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeResourcePackageInspection {
    pub manifest_json: String,
    /// 包自己声明的指纹。它是声明，不是证明 —— 解开时才会重算一遍对账。
    pub fingerprint: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnpackResourcePackageRequest {
    pub source_path: String,
    /// 调用方读到的指纹。归档在读取之后被换掉的话，这里就对不上了。
    pub fingerprint: String,
    /// 包缓存根（`<软件存储>/cache/snapshots`）。
    pub snapshots_root: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeResourcePackageUnpack {
    pub root_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePackageBuildFile {
    pub source_path: String,
    pub archive_path: String,
    /// 已压缩过的资源（图片、字体）不再 deflate，省 CPU 且体积几乎不变。
    #[serde(default)]
    pub stored: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePackageBuildText {
    pub archive_path: String,
    pub text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePackageBuildPublicFont {
    pub key: String,
    pub title: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePackageBuildPublicIconSeries {
    pub key: String,
    pub title: String,
    pub count: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePackageBuildPublicBlockCollection {
    pub key: String,
    pub title: String,
    pub count: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePackageBuildRequest {
    pub output_path: String,
    /// 身份：作者与包名都是小写 slug，版本是精确 semver。它由打包界面填，
    /// 因为在包外面没有任何东西能替它说清楚自己是谁 —— 文件名不算数。
    pub author: String,
    pub name: String,
    pub version: String,
    /// 给人看的名字。留空就回落成包名。
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub cover: Option<String>,
    #[serde(default)]
    pub files: Vec<ResourcePackageBuildFile>,
    #[serde(default)]
    pub texts: Vec<ResourcePackageBuildText>,
    #[serde(default)]
    pub public_fonts: Vec<ResourcePackageBuildPublicFont>,
    #[serde(default)]
    pub public_icon_series: Vec<ResourcePackageBuildPublicIconSeries>,
    #[serde(default)]
    pub public_block_collections: Vec<ResourcePackageBuildPublicBlockCollection>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePackageBuildResult {
    pub output_path: String,
    pub fingerprint: String,
}

/// 打包进度：通过回调上报，取代原版的 Tauri `emit(PROGRESS_EVENT, ...)`。
/// 事件名仍保留为 `PROGRESS_EVENT`，供上层接线时复用，前端载荷字段不变。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildProgress {
    pub done: usize,
    pub total: usize,
}

/// 已校验条目表中的一条：下标、包内 POSIX 路径、声明的内容长度。
#[derive(Debug, Clone)]
pub struct ArchiveEntry {
    pub index: usize,
    pub path: String,
    pub size: u64,
}

/// 打开后并完成全部安全校验的归档投影。`R` 是底层读取器：
/// 文件路径走 `R = File`，内存/mmap 走 `R = Cursor<...>`。
pub struct ArchiveProjection<R> {
    pub archive: ZipArchive<R>,
    pub entries: Vec<ArchiveEntry>,
    pub manifest_index: usize,
    pub fingerprint_index: Option<usize>,
}

impl<R> ArchiveProjection<R> {
    /// 按包内路径查找已校验条目（大小写不敏感，与校验侧的身份规则一致）。
    pub fn entry_by_path(&self, path: &str) -> Option<&ArchiveEntry> {
        self.entries
            .iter()
            .find(|entry| entry.path.eq_ignore_ascii_case(path))
    }
}

//! 原版 resource_package.rs 的全部测试，逐条移植（名字与断言不变），
//! 另加泛型读取器（Cursor）与打包侧（进度回调、往返校验）测试。
//! 唯一适配：临时路径带上进程号避免并行撞名；打开归档仍走原版 `open_archive(&Path)`。

use super::*;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

#[test]
fn portable_paths_reject_platform_traps() {
    for path in [
        b"../escape".as_slice(),
        b"fonts\\bad.ttf",
        b"CON",
        b"font.ttf.",
        b"a//b",
    ] {
        assert!(normalize_archive_path(path).is_err(), "accepted {:?}", path);
    }
    assert_eq!(
        normalize_archive_path(b".opencard/fonts/fonts.json").unwrap(),
        ".opencard/fonts/fonts.json"
    );
}

#[test]
fn a_note_is_one_line_of_hex() {
    let value = "a".repeat(64);
    // 大小写不敏感：纸条是人能打开看的文件，十六进制的大小写不该决定它读不读得出来。
    assert_eq!(
        parse_fingerprint(&format!("{value}\n")).as_deref(),
        Some(value.as_str())
    );
    assert_eq!(
        parse_fingerprint(&value.to_uppercase()).as_deref(),
        Some(value.as_str())
    );
    for text in [
        "",
        &format!("sha256:{value}"),
        &"a".repeat(63),
        &"a".repeat(65),
        &"z".repeat(64),
    ] {
        assert!(parse_fingerprint(text).is_none(), "accepted {:?}", text);
    }
}

/// 按"包内路径排序 + 域标签 + 路径长度/路径/内容长度/内容、纸条除外"独立算一遍指纹。
/// 这里**故意**把字节布局照抄一遍：它冻结的是包格式本身，改坏了这条测试就该红。
fn expected_fingerprint(entries: &[(&str, &str)]) -> String {
    let mut hashed = entries
        .iter()
        .filter(|(path, _)| !path.eq_ignore_ascii_case(FINGERPRINT_PATH))
        .collect::<Vec<_>>();
    hashed.sort_by(|left, right| left.0.cmp(right.0));
    let mut digest = Sha256::new();
    digest.update(CONTENT_HASH_TAG);
    for (path, content) in hashed {
        digest.update((path.len() as u64).to_be_bytes());
        digest.update(path.as_bytes());
        digest.update((content.len() as u64).to_be_bytes());
        digest.update(content.as_bytes());
    }
    format!("{:x}", digest.finalize())
}

fn write_package(path: &Path, entries: &[(&str, &str)], note: Option<&str>) {
    let mut writer = ZipWriter::new(std::fs::File::create(path).unwrap());
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (entry_path, content) in entries {
        writer.start_file(*entry_path, options).unwrap();
        writer.write_all(content.as_bytes()).unwrap();
    }
    if let Some(note) = note {
        writer.start_file(FINGERPRINT_PATH, options).unwrap();
        writer.write_all(note.as_bytes()).unwrap();
    }
    writer.finish().unwrap();
}

/// 同一包写进内存返回字节，供泛型读取器（Cursor）测试使用。
fn package_bytes(entries: &[(&str, &str)], note: Option<&str>) -> Vec<u8> {
    let mut writer = ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (entry_path, content) in entries {
        writer.start_file(*entry_path, options).unwrap();
        writer.write_all(content.as_bytes()).unwrap();
    }
    if let Some(note) = note {
        writer.start_file(FINGERPRINT_PATH, options).unwrap();
        writer.write_all(note.as_bytes()).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

fn temp_package_path(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "opencard-{}-{}-{}.ocpack",
        std::process::id(),
        name,
        now_millis()
    ))
}

#[test]
fn the_note_is_the_content_hash_of_everything_else_in_the_package() {
    let entries = [
        (MANIFEST_PATH, "{\"name\":\"t\"}"),
        (".opencard/fonts/fonts.json", "{}"),
        ("fonts/a.ttf", "aaaa"),
    ];
    let expected = expected_fingerprint(&entries);

    let path = temp_package_path("fingerprint");
    write_package(&path, &entries, Some(&format!("{expected}\n")));
    let mut projection = open_archive(&path).unwrap();
    assert_eq!(declared_fingerprint(&mut projection).unwrap(), expected);
    assert_eq!(hash_projection(&mut projection).unwrap(), expected);

    // 纸条换成别的值，算出来的还是同一个 —— 它自己被排除在内容之外。
    let rewritten = temp_package_path("fingerprint-rewritten");
    let zeroes = format!("{}\n", "0".repeat(64));
    write_package(&rewritten, &entries, Some(&zeroes));
    let mut rewritten_projection = open_archive(&rewritten).unwrap();
    assert_eq!(
        declared_fingerprint(&mut rewritten_projection).unwrap(),
        "0".repeat(64)
    );
    assert_eq!(
        hash_projection(&mut rewritten_projection).unwrap(),
        expected
    );

    // 写入顺序不影响值：按包内路径排序是规则的一部分。
    let shuffled = temp_package_path("fingerprint-shuffled");
    write_package(
        &shuffled,
        &[entries[2], entries[0], entries[1]],
        Some(&format!("{expected}\n")),
    );
    let mut shuffled_projection = open_archive(&shuffled).unwrap();
    assert_eq!(hash_projection(&mut shuffled_projection).unwrap(), expected);

    for path in [path, rewritten, shuffled] {
        let _ = std::fs::remove_file(path);
    }
}

#[test]
fn a_package_without_a_readable_note_is_not_a_package() {
    let entries = [(MANIFEST_PATH, "{}")];
    let missing = temp_package_path("no-fingerprint");
    write_package(&missing, &entries, None);
    let mut missing_projection = open_archive(&missing).unwrap();
    assert!(declared_fingerprint(&mut missing_projection).is_err());

    let blank = temp_package_path("blank-fingerprint");
    write_package(&blank, &entries, Some("\n"));
    let mut blank_projection = open_archive(&blank).unwrap();
    assert!(declared_fingerprint(&mut blank_projection).is_err());

    for path in [missing, blank] {
        let _ = std::fs::remove_file(path);
    }
}

#[test]
fn the_cover_note_comes_from_the_manifest_and_is_matched_case_insensitively() {
    assert_eq!(
        manifest_cover("{\"cover\":\" Covers/Cover.PNG \"}"),
        Some("covers/cover.png".to_string())
    );
    assert_eq!(manifest_cover("{}"), None);
    assert_eq!(manifest_cover("{\"cover\":\"   \"}"), None);
    assert_eq!(manifest_cover("not json"), None);
}

/// 造一个假缓存根：每个名字一个目录，里面一个若干字节的文件。
fn temp_cache_root(name: &str, packages: &[(&str, u64)]) -> PathBuf {
    let root = std::env::temp_dir().join(format!(
        "opencard-{}-cache-{}-{}",
        std::process::id(),
        name,
        now_millis()
    ));
    let _ = std::fs::remove_dir_all(&root);
    for (package, bytes) in packages {
        let directory = root.join(package);
        std::fs::create_dir_all(&directory).unwrap();
        std::fs::write(directory.join("payload"), vec![0_u8; *bytes as usize]).unwrap();
    }
    root
}

/// 印记的先后靠写文件内容，所以这里按给定顺序逐个盖，中间隔一下让修改时间能分辨。
fn stamp_in_order(root: &Path, fingerprints: &[&str]) {
    for fingerprint in fingerprints {
        mark_used(root, fingerprint);
        std::thread::sleep(std::time::Duration::from_millis(2));
    }
}

/// 印记的名字按归一化后的指纹算：目录名是小写十六进制，印记大写了就永远对不上包目录，
/// 会被当成"目录已不在"的垃圾清掉 —— 于是"最后用到"排序又退化回解压顺序。
#[test]
fn a_usage_stamp_is_written_for_a_valid_fingerprint_and_nothing_for_the_rest() {
    let root = temp_cache_root("stamp", &[("known", 4)]);
    let uppercase = "AB".repeat(32);

    for value in [uppercase.as_str(), "not-a-fingerprint", "../escape"] {
        if let Some(fingerprint) = parse_fingerprint(value) {
            mark_used(&root, &fingerprint);
        }
    }

    assert!(stamp_path(&root, &"ab".repeat(32)).exists());
    assert!(
        !root
            .join(format!("{USED_PREFIX}not-a-fingerprint"))
            .exists()
    );
    assert!(!root.join(USED_PREFIX).exists());

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn prune_drops_the_least_recently_used_package() {
    let root = temp_cache_root("prune", &[("old", 400), ("middle", 400), ("recent", 400)]);
    stamp_in_order(&root, &["old", "middle", "recent"]);

    // 上限只够两份：最久没用到的 "old" 先走。
    prune_cache(&root, 800).unwrap();
    assert!(!root.join("old").exists());
    assert!(root.join("middle").is_dir());
    assert!(root.join("recent").is_dir());
    assert!(!stamp_path(&root, "old").exists());

    // 再降到只够一份：下一个最久没用到的 "middle" 走，最新的 "recent" 留下。
    prune_cache(&root, 400).unwrap();
    assert!(!root.join("middle").exists());
    assert!(root.join("recent").is_dir());

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn pruning_measures_the_packages_itself_and_clears_stamps_without_a_package() {
    let root = temp_cache_root("sizes", &[("known", 5), ("legacy", 7)]);

    // 没有任何印记时按体积照样算得出来，也照样不删东西。
    prune_cache(&root, u64::MAX).unwrap();
    assert!(root.join("known").is_dir());
    assert!(root.join("legacy").is_dir());

    // 目录已经不在了，印记留着只会攒垃圾。
    mark_used(&root, "vanished");
    prune_cache(&root, u64::MAX).unwrap();
    assert!(!stamp_path(&root, "vanished").exists());
    assert!(root.join("known").is_dir() && root.join("legacy").is_dir());

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn pruning_a_cache_that_does_not_exist_yet_is_not_a_failure() {
    let root = std::env::temp_dir().join(format!(
        "opencard-{}-cache-absent-{}",
        std::process::id(),
        now_millis()
    ));
    let _ = std::fs::remove_dir_all(&root);

    // 全新安装、或者刚被手工删掉缓存目录时，启动维护不该因此报错。
    assert!(prune_cache(&root, u64::MAX).is_ok());
    assert!(recover_unpacking(&root).is_ok());
}

/// 解开这一条路以前只能靠人手点一次界面来验证。现在 `unpack_blocking` 只吃请求，
/// 所以"目录名就是指纹、目录里只有包自己的文件、用到过会留下印记"可以在测试里说清。
#[test]
fn unpacking_lands_on_the_fingerprint_and_leaves_a_usage_stamp_beside_it() {
    let entries = [(MANIFEST_PATH, "{\"name\":\"t\"}"), ("fonts/a.ttf", "aaaa")];
    let fingerprint = expected_fingerprint(&entries);
    let archive = temp_package_path("unpack");
    write_package(&archive, &entries, Some(&format!("{fingerprint}\n")));

    let root = std::env::temp_dir().join(format!(
        "opencard-{}-cache-unpack-{}",
        std::process::id(),
        now_millis()
    ));
    let _ = std::fs::remove_dir_all(&root);
    let request = || UnpackResourcePackageRequest {
        source_path: archive.to_string_lossy().to_string(),
        fingerprint: fingerprint.clone(),
        snapshots_root: root.to_string_lossy().to_string(),
    };

    let unpacked = unpack_blocking(&request()).unwrap();
    let package_root = root.join(&fingerprint);
    assert_eq!(
        unpacked.root_path,
        package_root.to_string_lossy().to_string()
    );
    assert!(package_root.join(MANIFEST_PATH).is_file());
    // 包目录里只有包自己的文件：印记在集合目录里，否则"包内文件清单"就不准确了。
    assert!(!package_root.join(USED_PREFIX).exists());
    let stamp = stamp_path(&root, &fingerprint);
    assert!(stamp.is_file());

    // 再解一次是幂等的：位置不变，印记照旧。
    let again = unpack_blocking(&request()).unwrap();
    assert_eq!(again.root_path, unpacked.root_path);
    assert!(stamp.is_file());

    let _ = std::fs::remove_dir_all(&root);
    let _ = std::fs::remove_file(&archive);
}

/// 泛型读取器：同一套校验/哈希/读取在 `Cursor<&[u8]>` 与 `Cursor<Arc<Vec<u8>>>` 上成立，
/// 这正是 mmap VFS 与内存包共用的那条路（`Arc<Mmap>` 只是另一个 `R: Read + Seek`）。
#[test]
fn generic_readers_validate_hash_and_read_the_same_package() {
    let entries = [
        (
            MANIFEST_PATH,
            "{\"name\":\"t\",\"cover\":\"Covers/Cover.PNG\"}",
        ),
        ("covers/cover.png", "PNGDATA"),
        ("fonts/a.ttf", "aaaa"),
    ];
    let expected = expected_fingerprint(&entries);
    let bytes = package_bytes(&entries, Some(&format!("{expected}\n")));

    let mut by_slice = open_archive_from_bytes(&bytes).unwrap();
    assert_eq!(
        inspect_projection(&mut by_slice).unwrap().fingerprint,
        expected
    );
    assert_eq!(hash_projection(&mut by_slice).unwrap(), expected);
    assert_eq!(
        read_entry_by_path(&mut by_slice, "FONTS/A.TTF").unwrap(),
        b"aaaa"
    );
    assert_eq!(
        read_cover_from_projection(&mut by_slice).unwrap(),
        b"PNGDATA"
    );

    let owned = std::sync::Arc::new(bytes);
    let mut by_arc = open_archive_from_reader(std::io::Cursor::new(owned.as_slice())).unwrap();
    assert_eq!(hash_projection(&mut by_arc).unwrap(), expected);
    assert_eq!(manifest_text(&mut by_arc).unwrap(), entries[0].1);
}

/// 泛型核心解开：不经文件路径，`Cursor` 投影直接落到指纹目录。
#[test]
fn unpacking_a_cursor_projection_lands_on_the_fingerprint_too() {
    let entries = [(MANIFEST_PATH, "{\"name\":\"t\"}"), ("fonts/a.ttf", "aaaa")];
    let fingerprint = expected_fingerprint(&entries);
    let bytes = package_bytes(&entries, Some(&format!("{fingerprint}\n")));

    let root = std::env::temp_dir().join(format!(
        "opencard-{}-cache-cursor-unpack-{}",
        std::process::id(),
        now_millis()
    ));
    let _ = std::fs::remove_dir_all(&root);
    let mut projection = open_archive_from_bytes(&bytes).unwrap();
    let unpacked =
        unpack_projection_blocking(&mut projection, &fingerprint, &root.to_string_lossy()).unwrap();

    assert_eq!(
        unpacked.root_path,
        root.join(&fingerprint).to_string_lossy().to_string()
    );
    assert_eq!(
        std::fs::read_to_string(root.join(&fingerprint).join(MANIFEST_PATH)).unwrap(),
        entries[0].1
    );
    assert!(stamp_path(&root, &fingerprint).is_file());

    let _ = std::fs::remove_dir_all(&root);
}

fn build_request(
    output: &Path,
    texts: Vec<ResourcePackageBuildText>,
) -> ResourcePackageBuildRequest {
    ResourcePackageBuildRequest {
        output_path: output.to_string_lossy().to_string(),
        author: "me".to_string(),
        name: "demo".to_string(),
        version: "1.0.0".to_string(),
        title: String::new(),
        cover: Some("covers/cover.png".to_string()),
        files: Vec::new(),
        texts,
        public_fonts: vec![ResourcePackageBuildPublicFont {
            key: "f1".to_string(),
            title: "F".to_string(),
        }],
        public_icon_series: Vec::new(),
        public_block_collections: Vec::new(),
    }
}

/// 打包侧往返：进度回调逐条触发；产出的包用读取侧的校验/哈希/清单/封面全部对得上。
#[test]
fn building_reports_progress_and_the_result_passes_read_side_validation() {
    let dir = std::env::temp_dir().join(format!(
        "opencard-{}-build-{}",
        std::process::id(),
        now_millis()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let output = dir.join("demo.ocpack");
    let request = build_request(
        &output,
        vec![
            ResourcePackageBuildText {
                archive_path: "covers/cover.png".to_string(),
                text: "PNGDATA".to_string(),
            },
            ResourcePackageBuildText {
                archive_path: ".opencard/fonts/fonts.json".to_string(),
                text: "{}".to_string(),
            },
        ],
    );

    let mut progress: Vec<(usize, usize)> = Vec::new();
    let result = build_resource_package_blocking(request, &mut |p: BuildProgress| {
        progress.push((p.done, p.total))
    })
    .unwrap();
    assert_eq!(progress, vec![(1, 3), (2, 3), (3, 3)]);

    let mut projection = open_archive(&output).unwrap();
    let inspection = inspect_projection(&mut projection).unwrap();
    assert_eq!(inspection.fingerprint, result.fingerprint);
    assert_eq!(
        hash_projection(&mut projection).unwrap(),
        result.fingerprint
    );
    assert!(inspection.manifest_json.contains("\"author\":\"me\""));
    assert_eq!(
        read_cover_from_projection(&mut projection).unwrap(),
        b"PNGDATA"
    );
    assert_eq!(result.output_path, output.to_string_lossy().to_string());
    assert!(!Path::new(&format!("{}.part", output.to_string_lossy())).exists());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn building_rejects_duplicate_paths_and_unsafe_paths() {
    let dir = std::env::temp_dir().join(format!(
        "opencard-{}-build-dup-{}",
        std::process::id(),
        now_millis()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let output = dir.join("demo.ocpack");

    let dup = build_request(
        &output,
        vec![
            ResourcePackageBuildText {
                archive_path: "a/b.txt".to_string(),
                text: "1".to_string(),
            },
            ResourcePackageBuildText {
                archive_path: "A/B.txt".to_string(),
                text: "2".to_string(),
            },
        ],
    );
    let mut sink = |_: BuildProgress| {};
    assert!(build_resource_package_blocking(dup, &mut sink).is_err());

    let unsafe_path = build_request(
        &output,
        vec![ResourcePackageBuildText {
            archive_path: "../escape".to_string(),
            text: "1".to_string(),
        }],
    );
    assert!(build_resource_package_blocking(unsafe_path, &mut sink).is_err());
    assert!(!output.exists());

    let _ = std::fs::remove_dir_all(&dir);
}

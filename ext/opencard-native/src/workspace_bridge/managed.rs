use crate::desktop::{file_kind, leaf};
use oc_render::font::{extract_collection_faces, sfnt::sfnt_flavor};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn managed_dir(project: &Path, requested: &str, parts: &[&str]) -> Result<PathBuf, String> {
    let mut root = project.canonicalize().map_err(err)?;
    if Path::new(requested).canonicalize().map_err(err)? != root {
        return Err("Project changed during import".into());
    }
    for part in parts {
        root.push(leaf(part)?);
        match fs::create_dir(&root) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => (),
            Err(e) => return Err(err(e)),
        }
        if file_kind(&root) != "directory" {
            return Err("Managed directory is not a real directory".into());
        }
    }
    Ok(root)
}

fn read_source(path: &Path, allowed: &[&str]) -> Result<(String, Vec<u8>), String> {
    let ext = path
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !allowed.contains(&ext.as_str()) || file_kind(path) != "file" {
        return Err("Unsupported project asset".into());
    }
    let stem = leaf(
        path.file_stem()
            .and_then(|v| v.to_str())
            .ok_or("Missing filename")?,
    )?;
    let mut bytes = Vec::new();
    const MAX: u64 = 128 << 20;
    fs::File::open(path)
        .map_err(err)?
        .take(MAX + 1)
        .read_to_end(&mut bytes)
        .map_err(err)?;
    if bytes.is_empty() || bytes.len() as u64 > MAX {
        return Err("Invalid asset size".into());
    }
    Ok((stem.into(), bytes))
}

fn store(dir: &Path, prefix: &str, stem: &str, ext: &str, bytes: &[u8]) -> Result<String, String> {
    for entry in fs::read_dir(dir).map_err(err)? {
        let entry = entry.map_err(err)?;
        let path = entry.path();
        if !entry.file_type().map_err(err)?.is_file()
            || !path
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case(ext))
            || entry.metadata().map_err(err)?.len() != bytes.len() as u64
        {
            continue;
        }
        if fs::read(&path).map_err(err)? == bytes {
            return Ok(format!("{prefix}/{}", entry.file_name().to_string_lossy()));
        }
    }
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(err)?;
    tmp.write_all(bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;
    for n in 1..=10000 {
        let name = if n == 1 {
            format!("{stem}.{ext}")
        } else {
            format!("{stem}-{n}.{ext}")
        };
        let source = format!("{prefix}/{name}");
        if !oc_domain::project::reference_syntax_is_valid(&source) {
            return Err("Invalid project asset name".into());
        }
        match tmp.persist_noclobber(dir.join(&name)) {
            Ok(_) => return Ok(source),
            Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => tmp = e.file,
            Err(e) => return Err(err(e)),
        }
    }
    Err("Too many filename collisions".into())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FontRequest {
    path: String,
    collection_index: Option<usize>,
    face_index: Option<usize>,
}

pub(super) fn fonts(root: &Path, request: &str, files: &str) -> Result<String, String> {
    let requests: Vec<FontRequest> = serde_json::from_str(files).map_err(err)?;
    let mut result = Vec::new();
    let dir = managed_dir(root, request, &[".opencard", "fonts"])?;
    for file in requests {
        let (stem, data) = read_source(Path::new(&file.path), &["ttf", "otf", "ttc", "otc"])?;
        let index = file.collection_index.or(file.face_index);
        let flavor = sfnt_flavor(&data).ok_or("Unsupported SFNT header")?;
        let mut save = |name: &str, ext: &str, bytes: &[u8], i: usize| -> Result<(), String> {
            let (family, face_name, weight, italic) =
                oc_host::os_shell::private_face_metadata(bytes)?;
            let source = store(&dir, ".opencard/fonts", name, ext, bytes)?;
            let slot = match weight {
                0..=350 => "light",
                600.. => "bold",
                _ => "normal",
            };
            result.push(json!({"inputPath":file.path,"family":family,"faceName":face_name,"weight":slot,"weightClass":weight,
                "style":if italic {"italic"} else {"upright"},"source":source,"faceIndex":0,"collectionIndex":i}));
            Ok(())
        };
        if flavor == "ttc" {
            let faces = extract_collection_faces(&data).map_err(err)?;
            if index.is_some_and(|i| i >= faces.len()) {
                return Err("Invalid collection index".into());
            }
            for (i, face) in faces.iter().enumerate() {
                if index.is_none_or(|wanted| wanted == i) {
                    save(&format!("{stem}-{}", i + 1), face.extension, &face.bytes, i)?;
                }
            }
        } else {
            if index.unwrap_or(0) != 0 {
                return Err("Invalid standalone face index".into());
            }
            save(&stem, flavor, &data, 0)?;
        }
    }
    serde_json::to_string(&result).map_err(err)
}

pub(super) fn icons(root: &Path, request: &str, set: &str, files: &str) -> Result<String, String> {
    let paths: Vec<String> = serde_json::from_str(files).map_err(err)?;
    if !set.starts_with(|c: char| c.is_ascii_alphanumeric())
        || !set
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        || set.ends_with('.')
    {
        return Err("Invalid icon set key".into());
    }
    let dir = managed_dir(root, request, &[".opencard", "icons", set])?;
    let mut result = Vec::new();
    for path in paths {
        let file = Path::new(&path);
        let (name, bytes) = read_source(
            file,
            &["svg", "png", "webp", "jpg", "jpeg", "gif", "bmp", "ico"],
        )?;
        let ext = file
            .extension()
            .and_then(|v| v.to_str())
            .ok_or("Missing icon extension")?
            .to_ascii_lowercase();
        let source = store(&dir, &format!(".opencard/icons/{set}"), &name, &ext, &bytes)?;
        result.push(json!({"name":name,"source":source,"inputPath":path}));
    }
    serde_json::to_string(&result).map_err(err)
}

pub(super) fn clipboard_text(layers: &[Value]) -> Result<String, String> {
    if layers.is_empty() {
        return Err("Nothing copied".into());
    }
    let (kind, payload) = if layers.len() == 1 {
        ("card-block", layers[0].clone())
    } else {
        ("card-blocks", json!({"blocks":layers}))
    };
    Ok(
        json!({"protocol":"opencard.clipboard","version":1,"kind":kind,"payload":payload})
            .to_string(),
    )
}

pub(super) fn clipboard_layers(text: &str) -> Result<Vec<Value>, String> {
    if text.len() > 8 * 1024 * 1024 {
        return Err("Clipboard too large".into());
    }
    let data: Value = serde_json::from_str(text).map_err(err)?;
    if data["protocol"] != "opencard.clipboard" || data["version"] != 1 {
        return Err("Invalid clipboard".into());
    }
    let layers = match data["kind"].as_str() {
        Some("card-block") => vec![data["payload"].clone()],
        Some("card-blocks") => data["payload"]["blocks"]
            .as_array()
            .ok_or("Invalid layers")?
            .clone(),
        _ => return Err("Invalid clipboard kind".into()),
    };
    if layers.is_empty()
        || layers
            .iter()
            .any(|v| !v["block"]["id"].is_string() || !v["location"].is_object())
    {
        return Err("Expected block and location".into());
    }
    Ok(layers)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clipboard_matches_original_single_and_multiple_envelopes() {
        let item = json!({"block":{"id":"b"},"location":{"id":"l"}});
        for layers in [vec![item.clone()], vec![item.clone(), item.clone()]] {
            let text = clipboard_text(&layers).unwrap();
            assert_eq!(clipboard_layers(&text).unwrap(), layers);
            assert!(clipboard_layers(&text.replace("\"version\":1", "\"version\":9")).is_err());
        }
        assert!(clipboard_layers("{}").is_err());
    }

    #[test]
    fn managed_import_never_overwrites_and_is_project_relative() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let req = root.to_str().unwrap();
        let input = root.join("star.svg");
        let paths = json!([input]).to_string();
        fs::write(&input, b"<svg/>").unwrap();
        let import =
            || serde_json::from_str::<Value>(&icons(root, req, "game", &paths).unwrap()).unwrap();
        assert_eq!(import()[0]["source"], ".opencard/icons/game/star.svg");
        assert_eq!(import()[0]["source"], ".opencard/icons/game/star.svg");
        fs::write(&input, b"<svg>changed</svg>").unwrap();
        assert_eq!(import()[0]["source"], ".opencard/icons/game/star-2.svg");
        assert_eq!(
            fs::read(root.join(".opencard/icons/game/star.svg")).unwrap(),
            b"<svg/>"
        );
        assert!(icons(root, req, "../escape", &paths).is_err());
        let font = root.join("invalid.ttf");
        fs::write(&font, b"invalid").unwrap();
        assert!(fonts(root, req, &json!([{"path":font}]).to_string()).is_err());
    }
}

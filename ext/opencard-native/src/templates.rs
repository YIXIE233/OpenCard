use crate::desktop::{leaf, write};
use serde_json::{Value, json};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
};
use zip::{ZipArchive, ZipWriter, write::SimpleFileOptions};

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn archive(home: &str, request: &str, import: bool) -> Result<String, String> {
    if import {
        let root = Path::new(home).join("templates");
        fs::create_dir_all(&root).map_err(err)?;
        let dir = tempfile::tempdir_in(&root).map_err(err)?;
        let mut zip = ZipArchive::new(fs::File::open(request).map_err(err)?).map_err(err)?;
        if zip.len() > 10000 {
            return Err("Too many entries".into());
        }
        let mut budget = 256 * 1024 * 1024u64;
        for i in 0..zip.len() {
            let file = zip.by_index(i).map_err(err)?;
            let path = file.enclosed_name().ok_or("Invalid archive path")?;
            if file.is_dir() {
                continue;
            }
            if path != Path::new("template.json") && !path.starts_with("content") {
                return Err("Unexpected template entry".into());
            }
            for part in path.iter() {
                leaf(part.to_str().ok_or("Invalid filename")?)?;
            }
            let mut bytes = vec![];
            file.take(budget + 1).read_to_end(&mut bytes).map_err(err)?;
            budget = budget.checked_sub(bytes.len() as u64).ok_or("Template too large")?;
            write(&dir.path().join(path), &bytes)?;
        }
        let manifest = fs::read_to_string(dir.path().join("template.json")).map_err(err)?;
        let info: Value = serde_json::from_str(&manifest).map_err(err)?;
        let id = leaf(info["id"].as_str().ok_or("Missing template id")?)?;
        if info["schemaVersion"] != 1 || !dir.path().join("content").is_dir() || root.join(id).exists() {
            return Err("Invalid or duplicate template".into());
        }
        fs::rename(dir.path(), root.join(id)).map_err(err)?;
        return Ok(manifest);
    }
    let req: Value = serde_json::from_str(request).map_err(err)?;
    let source = Path::new(req["sourcePath"].as_str().ok_or("Missing project")?);
    let output = Path::new(req["outputPath"].as_str().ok_or("Missing output")?);
    let mut temp = tempfile::NamedTempFile::new_in(output.parent().ok_or("Missing directory")?).map_err(err)?;
    let temp_path = temp.path().to_path_buf();
    let mut zip = ZipWriter::new(temp.as_file_mut());
    let options = SimpleFileOptions::default();
    let id = format!(
        "project-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
    );
    let mut info = json!({"schemaVersion":1,"id":id,"name":req["name"],"description":req["description"]});
    for key in ["entry", "entries", "covers"] {
        if !req[key].is_null() && req[key] != "" {
            info[key] = req[key].clone();
        }
    }
    zip.start_file("template.json", options).map_err(err)?;
    zip.write_all(info.to_string().as_bytes()).map_err(err)?;
    let mut pending = vec![source.to_path_buf()];
    while let Some(dir) = pending.pop() {
        for item in fs::read_dir(dir).map_err(err)? {
            let file = item.map_err(err)?;
            let p = file.path();
            let path = p
                .strip_prefix(source)
                .map_err(err)?
                .to_string_lossy()
                .replace('\\', "/");
            if path == ".git"
                || path == ".opencard-cache"
                || p == output
                || p == temp_path
                || req["excludedPaths"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .any(|x| x == &path)
            {
                continue;
            }
            let ty = file.file_type().map_err(err)?;
            if ty.is_dir() {
                pending.push(p);
            } else if ty.is_file() {
                zip.start_file(format!("content/{path}"), options).map_err(err)?;
                std::io::copy(&mut fs::File::open(p).map_err(err)?, &mut zip).map_err(err)?;
            }
        }
    }
    zip.finish().map_err(err)?;
    temp.persist(output).map_err(err)?;
    Ok(output.to_string_lossy().into_owned())
}

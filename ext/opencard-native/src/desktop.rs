use oc_host::StdFileService;
use serde_json::{Value, json};
use std::fs;
use std::path::{Component, Path, PathBuf};

const GAME_ICONS: &[u8] = include_bytes!("../../../assets/resources/packages/game-icons.ocpack");
const STANDARD: &[u8] =
    include_bytes!("../../../assets/resources/templates/standard/content/Card 1.ocdocument");
const TUTORIAL: &[u8] =
    include_bytes!("../../../assets/resources/templates/tutorial/content/四色数字牌.ocdocument");

pub fn write(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(err)?;
    }
    StdFileService::new()
        .replace_atomic_hashed(path, data)
        .map_err(err)?;
    Ok(())
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn leaf(name: &str) -> Result<&str, String> {
    match Path::new(name).components().collect::<Vec<_>>().as_slice() {
        [Component::Normal(n)] if *n == name && !name.contains([':', '/', '\\']) => Ok(name),
        _ => Err(format!("Invalid name: {name}")),
    }
}

pub fn bootstrap(temporary: bool, temp: &mut Option<tempfile::TempDir>) -> Result<String, String> {
    let root = if temporary {
        let dir = tempfile::Builder::new()
            .prefix("OpenCard-")
            .tempdir()
            .map_err(err)?;
        let path = dir.path().to_owned();
        *temp = Some(dir);
        path
    } else {
        std::env::home_dir()
            .ok_or("Home directory unavailable")?
            .join(".opencard")
    };
    fs::create_dir_all(&root).map_err(err)?;
    let icons = root.join("icons");
    #[cfg(target_os = "windows")]
    {
        for (name, data) in [
            (
                "ocblock.ico",
                &include_bytes!("../../../assets/icons/ocblock.ico")[..],
            ),
            (
                "ocpack.ico",
                &include_bytes!("../../../assets/icons/ocpack.ico")[..],
            ),
        ] {
            let path = icons.join(name);
            if fs::read(&path).ok().as_deref() != Some(data) {
                write(&path, data)?;
            }
        }
    }
    Ok(json!({
        "home":root, "icons":icons, "notes":include_str!("../../../RELEASE_NOTES.md")
    })
    .to_string())
}

pub fn load_storage(path: &str, key: &str) -> Result<String, String> {
    let value =
        oc_host::app_storage::load_json_store(Path::new(path), key).map_err(storage_error)?;
    serde_json::to_string(&json!({"value":value})).map_err(err)
}

pub fn save_storage(path: &str, key: &str, value: &str) -> Result<(), String> {
    let value: Value = serde_json::from_str(value).map_err(err)?;
    oc_host::app_storage::save_json_store(Path::new(path), key, &value).map_err(storage_error)
}

pub fn scan_user_locales(path: &str) -> Result<String, String> {
    let scan = oc_host::app_storage::scan_user_locales(Path::new(path));
    serde_json::to_string(&scan).map_err(err)
}

fn storage_error(error: oc_host::app_storage::AppStorageError) -> String {
    serde_json::to_string(&error).unwrap_or_else(|_| error.to_string())
}

pub fn files(path: &str) -> Result<String, String> {
    let mut entries = vec![];
    if Path::new(path).is_dir() {
        for file in fs::read_dir(path).map_err(err)? {
            let file = file.map_err(err)?;
            let ty = file.file_type().map_err(err)?;
            if !ty.is_symlink() {
                entries.push(
                    json!({"name":file.file_name().to_string_lossy(),"isDirectory":ty.is_dir(),"isFile":ty.is_file()}),
                );
            }
        }
    }
    Ok(json!(entries).to_string())
}

pub fn create(request: &str, home: &str) -> Result<String, String> {
    let req: Value = serde_json::from_str(request).map_err(err)?;
    let name = leaf(req["projectName"].as_str().ok_or("Missing project name")?)?;
    let parent = Path::new(req["parentPath"].as_str().ok_or("Missing workspace")?);
    let template = &req["template"];
    let destination = parent.join(name);
    if destination.try_exists().map_err(err)? {
        return Err(format!("{} already exists", destination.display()));
    }
    let staging = tempfile::Builder::new()
        .prefix(".opencard-new-")
        .tempdir_in(parent)
        .map_err(err)?;
    let root = staging.path();
    let entry = match template["key"].as_str().unwrap_or_default() {
        "builtin:tutorial" => {
            let locale = include_bytes!(
                "../../../assets/resources/templates/tutorial/content/.opencard/locale.json"
            );
            write(&root.join(".opencard/locale.json"), locale)?;
            write(&root.join("四色数字牌.ocdocument"), TUTORIAL)?;
            "四色数字牌.ocdocument"
        }
        "builtin:standard" => {
            write(&root.join("Card 1.ocdocument"), STANDARD)?;
            "Card 1.ocdocument"
        }
        _ => {
            let id = leaf(template["id"].as_str().ok_or("Missing template")?)?;
            let source = Path::new(home).join("templates").join(id).join("content");
            copy_tree(&source, root)?;
            template["entry"].as_str().unwrap_or_default()
        }
    };
    let config = root.join(".opencard/project.json");
    if !config.exists() {
        write(
            &config,
            json!({"name":name, "version":"1.0.0"})
                .to_string()
                .as_bytes(),
        )?;
    }
    for key in req["resourcePackageKeys"].as_array().into_iter().flatten() {
        let id = leaf(key.as_str().ok_or("Invalid package")?)?;
        let target = root.join(".opencard/packages").join(format!("{id}.ocpack"));
        if id == "game-icons" {
            write(&target, GAME_ICONS)?;
        } else {
            let src = Path::new(home)
                .join("packages")
                .join(format!("{id}.ocpack"));
            write(&target, &fs::read(src).map_err(err)?)?;
        }
    }
    fs::rename(root, &destination).map_err(err)?;
    Ok(json!({"path":destination, "entry":entry}).to_string())
}

fn copy_tree(source: &Path, dest: &Path) -> Result<(), String> {
    for item in fs::read_dir(source).map_err(err)? {
        let file = item.map_err(err)?;
        let path = dest.join(file.file_name());
        let ty = file.file_type().map_err(err)?;
        if ty.is_dir() {
            fs::create_dir(&path).map_err(err)?;
            copy_tree(&file.path(), &path)?;
        } else if ty.is_file() {
            fs::copy(file.path(), &path).map_err(err)?;
        }
    }
    Ok(())
}

pub fn read_text(path: &str) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(err)?;
    if !meta.is_file() || meta.len() > 32 * 1024 * 1024 {
        return Err("Not a regular text document or too large".into());
    }
    fs::read_to_string(path).map_err(err)
}

pub fn file_action(action: &str, path: &str, arg: &str) -> Result<(), String> {
    let target = PathBuf::from(path);
    match action {
        "create" => {
            let mut f = fs::File::create_new(target).map_err(err)?;
            use std::io::Write;
            let data = if arg == "new-open-card" {
                STANDARD
            } else {
                arg.as_bytes()
            };
            f.write_all(data).map_err(err)
        }
        "mkdir" => fs::create_dir_all(target).map_err(err),
        "write" => write(&target, arg.as_bytes()),
        "rename" => {
            let dest = target.with_file_name(leaf(arg)?);
            if dest.try_exists().map_err(err)? {
                return Err("Name already in use".into());
            }
            fs::rename(target, dest).map_err(err)
        }
        "copy" => write(&target, &fs::read(arg).map_err(err)?),
        "copy-new" => copy_new(Path::new(arg), &target),
        _ => Err("Invalid file action".into()),
    }
}

pub fn file_kind(path: &Path) -> &'static str {
    match path.symlink_metadata() {
        Ok(meta) if meta.is_symlink() => "symlink",
        Ok(meta) if meta.is_file() => "file",
        Ok(meta) if meta.is_dir() => "directory",
        _ => "",
    }
}

fn copy_new(source: &Path, target: &Path) -> Result<(), String> {
    if file_kind(source) != "file" {
        return Err("Expected a regular file, not a directory or symbolic link".into());
    }
    let mut input = fs::File::open(source).map_err(err)?;
    if !input.metadata().map_err(err)?.is_file() || file_kind(source) != "file" {
        return Err("Source changed during import".into());
    }
    copy_reader(&mut input, target)
}

fn copy_reader(input: &mut impl std::io::Read, target: &Path) -> Result<(), String> {
    let mut output = fs::File::create_new(target).map_err(err)?;
    let result = std::io::copy(input, &mut output).and_then(|_| output.sync_all());
    if let Err(error) = result {
        drop(output);
        fs::remove_file(target).map_err(|cleanup| format!("{error}; cleanup failed: {cleanup}"))?;
        return Err(err(error));
    }
    Ok(())
}

pub fn profile(temp: &Option<tempfile::TempDir>) -> Option<PathBuf> {
    temp.as_ref()
        .map(|t| t.path().to_owned())
        .or_else(|| std::env::home_dir().map(|h| h.join(".opencard")))
}

pub fn profile_store(path: &str, temp: &Option<tempfile::TempDir>) -> Option<&'static str> {
    let file = Path::new(path);
    if file.parent()? != profile(temp)? {
        return None;
    }
    oc_host::app_storage::store_key(file)
}

pub fn clear_cache(temp: &Option<tempfile::TempDir>, project_open: bool) -> Result<(), String> {
    if project_open {
        return Err("Close the project before clearing its cache".into());
    }
    let cache = profile(temp)
        .ok_or("Home directory unavailable")?
        .join("cache");
    for category in oc_host::app_storage::CACHE_CATEGORIES {
        let dir = cache.join(category);
        if oc_host::app_storage::is_cache_directory(&dir) {
            oc_host::os_shell::trash_path(dir.to_string_lossy().into_owned())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copy_new_does_not_overwrite_or_leave_partial_imports() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a");
        let dst = dir.path().join("b");
        assert!(copy_new(dir.path(), &dst).is_err());
        assert!(!dst.exists());
        fs::write(&src, b"original").unwrap();
        file_action("copy-new", dst.to_str().unwrap(), src.to_str().unwrap()).unwrap();
        fs::write(&src, b"changed").unwrap();
        assert!(copy_new(&src, &dst).is_err());
        assert_eq!(fs::read(&dst).unwrap(), b"original");
        struct Fault;
        impl std::io::Read for Fault {
            fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
                Err(std::io::Error::other("read failed"))
            }
        }
        use std::io::Read;
        let partial = dir.path().join("partial");
        assert!(copy_reader(&mut b"test".as_slice().chain(Fault), &partial).is_err());
        assert!(!partial.exists());
        #[cfg(unix)]
        {
            let link = dir.path().join("alias");
            std::os::unix::fs::symlink(src, &link).unwrap();
            assert_eq!(file_kind(&link), "symlink");
            assert!(copy_new(&link, &partial).is_err());
        }
    }
}

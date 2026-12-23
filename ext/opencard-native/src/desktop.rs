use oc_host::StdFileService;
use serde_json::{Value, json};
use std::fs;
use std::path::{Component, Path, PathBuf};

const GAME_ICONS: &[u8] = include_bytes!("../../../assets/resources/packages/game-icons.ocpack");
const STANDARD: &[u8] = include_bytes!("../../../assets/resources/templates/standard/content/Card 1.ocdocument");
const TUTORIAL: &[u8] = include_bytes!("../../../assets/resources/templates/tutorial/content/四色数字牌.ocdocument");

pub fn write(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(err)?;
    }
    StdFileService::new().replace_atomic_hashed(path, data).map_err(err)?;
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
        let dir = tempfile::Builder::new().prefix("OpenCard-").tempdir().map_err(err)?;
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
    for (name, data) in [
        ("ocblock.ico", &include_bytes!("../../../assets/icons/ocblock.ico")[..]),
        ("ocpack.ico", &include_bytes!("../../../assets/icons/ocpack.ico")[..]),
    ] {
        let path = icons.join(name);
        if fs::read(&path).ok().as_deref() != Some(data) {
            write(&path, data)?;
        }
    }
    Ok(json!({
        "home":root, "icons":icons, "notes":include_str!("../../../RELEASE_NOTES.md")
    })
    .to_string())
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
            let locale = include_bytes!("../../../assets/resources/templates/tutorial/content/.opencard/locale.json");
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
        write(&config, json!({"name":name, "version":"1.0.0"}).to_string().as_bytes())?;
    }
    for key in req["resourcePackageKeys"].as_array().into_iter().flatten() {
        let id = leaf(key.as_str().ok_or("Invalid package")?)?;
        let target = root.join(".opencard/packages").join(format!("{id}.ocpack"));
        if id == "game-icons" {
            write(&target, GAME_ICONS)?;
        } else {
            let src = Path::new(home).join("packages").join(format!("{id}.ocpack"));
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
        _ => Err("Invalid file action".into()),
    }
}

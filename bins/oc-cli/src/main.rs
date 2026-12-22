use oc_workspace::{
    ExportFace, WorkspaceHandle, inspect_ocpack, plan_export_file, read_file, validate_project,
    validate_roundtrip,
};
use std::{path::Path, process::ExitCode};

fn main() -> ExitCode {
    match run(std::env::args().skip(1).collect()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("error: {message}");
            ExitCode::FAILURE
        }
    }
}

fn run(args: Vec<String>) -> Result<(), String> {
    match args.as_slice() {
        [arg] if arg == "--version" => println!("OpenCard CLI {}", env!("CARGO_PKG_VERSION")),
        [arg] if arg == "doctor" => doctor()?,
        [command, path] if command == "inspect-pack" => inspect_pack(Path::new(path))?,
        [command, path] if command == "roundtrip" => {
            let file = Path::new(path);
            roundtrip(file.extension().and_then(|s| s.to_str()).unwrap_or(""), file)?;
        }
        [command, kind, path] if command == "roundtrip" => roundtrip(kind, Path::new(path))?,
        [command, path] if command == "validate-project" => validate_project_command(Path::new(path))?,
        [command, path] if command == "export-plan" => export_plan(Path::new(path))?,
        _ => return Err(concat!(
            "usage: oc-cli --version | doctor | inspect-pack <path> | ",
            "roundtrip <ocdocument|ocstate> <path> | validate-project <dir> | export-plan <ocdocument>"
        ).into()),
    }
    Ok(())
}

fn doctor() -> Result<(), String> {
    let (workspace, _events) = WorkspaceHandle::new();
    if workspace.is_closed() {
        return Err("event lane closed during initialization".into());
    }
    workspace.close();
    println!(
        "OpenCard workspace: OK ({}; headless event channel)",
        std::env::consts::OS
    );
    Ok(())
}

fn inspect_pack(path: &Path) -> Result<(), String> {
    let pack = inspect_ocpack(path)?;
    println!("fingerprint={} entries={}", pack.fingerprint, pack.entries);
    Ok(())
}

fn roundtrip(kind: &str, path: &Path) -> Result<(), String> {
    let bytes = read_file(path)?;
    validate_roundtrip(kind, &bytes)?;
    println!(
        "roundtrip ok: type={kind} bytes={} diff=0 path={}",
        bytes.len(),
        path.display()
    );
    Ok(())
}

fn validate_project_command(root: &Path) -> Result<(), String> {
    let checked = validate_project(root)?;
    println!("project valid: root={} checked={checked}", root.display());
    Ok(())
}

fn export_plan(path: &Path) -> Result<(), String> {
    let (revision, plan) = plan_export_file(path)?;
    println!("revision={revision} entries={}", plan.len());
    for entry in plan {
        println!(
            "{}\t{}\t{}\t{}",
            entry.source_path,
            match entry.face {
                ExportFace::Front => "front",
                ExportFace::Back => "back",
            },
            entry.instance_id.as_deref().unwrap_or("blueprint"),
            entry.output_path.display()
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_workspace::{ExportOptions, plan_export_bytes, read_ocpack_entry};
    use std::path::PathBuf;

    fn fixture(relative: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join(relative)
    }

    #[test]
    fn doctor_closes_headless_event_channel() {
        doctor().unwrap();
    }

    #[test]
    fn real_pack_fixture_is_validated_by_mmap_vfs() {
        let path = fixture("assets/resources/packages/game-icons.ocpack");
        let pack = inspect_ocpack(&path).unwrap();
        assert_eq!(pack.entries, 1602);
        assert_eq!(
            pack.fingerprint,
            "39de55f4585fb38005175fc6ce56d5a867a7cf1e37764098a67be87f766cd6dc"
        );
        assert!(
            read_ocpack_entry(&path, ".opencard/icons/arimaa/camel-head.svg")
                .unwrap()
                .starts_with(b"<svg")
        );
    }

    #[test]
    fn real_card_fixture_roundtrips_and_plans_both_faces() {
        let path = fixture("assets/resources/templates/tutorial/content/四色数字牌.ocdocument");
        let bytes = read_file(&path).unwrap();
        validate_roundtrip("ocdocument", &bytes).unwrap();
        let (_, plan) =
            plan_export_bytes("四色数字牌.ocdocument", &bytes, &ExportOptions::default()).unwrap();
        assert!(!plan.is_empty());
        assert!(plan.iter().any(|entry| entry.face == ExportFace::Front));
        assert!(plan.iter().any(|entry| entry.face == ExportFace::Back));
    }

    #[test]
    fn invalid_subcommands_fail_without_gui_or_nsh() {
        assert!(run(vec!["roundtrip".into(), "anything".into(), "x".into()]).is_err());
        assert!(run(vec!["unknown".into()]).is_err());
    }
}

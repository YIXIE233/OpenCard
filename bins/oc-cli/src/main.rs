use oc_workspace::WorkspaceHandle;
use std::process::ExitCode;

fn main() -> ExitCode {
    match std::env::args().skip(1).collect::<Vec<_>>().as_slice() {
        [arg] if arg == "--version" => println!("OpenCard CLI {}", env!("CARGO_PKG_VERSION")),
        [arg] if arg == "doctor" => {
            let (workspace, _events) = WorkspaceHandle::new();
            assert!(!workspace.is_closed());
            workspace.close();
            assert!(workspace.is_closed());
            println!(
                "OpenCard workspace: OK ({}; headless event channel)",
                std::env::consts::OS
            );
        }
        _ => {
            eprintln!("Usage: oc-cli --version | doctor");
            return ExitCode::from(2);
        }
    }
    ExitCode::SUCCESS
}

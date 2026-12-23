use std::{path::Path, process::Command};

const DECK: &str = "assets/resources/templates/tutorial/content/四色数字牌.ocdocument";
fn run(args: &[&str]) -> String {
    let out = Command::new(env!("CARGO_BIN_EXE_oc-cli"))
        .current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap()
}
#[test]
fn state_file_roundtrips_with_extension_fields() {
    assert!(
        run(&[
            "roundtrip",
            "ocstate",
            "bins/oc-cli/tests/fixtures/board.ocstate"
        ])
        .contains("diff=0")
    );
}

#[test]
fn real_assets_through_headless_binary() {
    assert!(run(&["--version"]).contains(env!("CARGO_PKG_VERSION")));
    assert!(run(&["doctor"]).contains("OK"));
    assert!(
        run(&[
            "inspect-pack",
            "assets/resources/packages/game-icons.ocpack"
        ])
        .contains("entries=1602")
    );
    assert!(run(&["roundtrip", DECK]).contains("diff=0"));
    assert!(
        run(&[
            "validate-project",
            "assets/resources/templates/tutorial/content"
        ])
        .contains("checked=2") // The card document and its project dictionary.
    );
    let plan = run(&["export-plan", DECK]);
    assert!(plan.contains("entries=18") && !plan.contains("{{"));
    assert_eq!(plan.matches("\tfront\t").count(), 9);
    assert_eq!(plan.matches("\tback\t").count(), 9);
}

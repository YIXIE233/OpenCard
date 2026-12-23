use super::*;

fn temp_root(name: &str) -> String {
    let root = std::env::temp_dir().join(format!("oc-git-bridge-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root).unwrap();
    root.to_string_lossy().into_owned()
}

#[tokio::test]
async fn inspect_and_decode_errors_are_reported() {
    let root = temp_root("inspect");
    let handle = Instance::new(OcGitHandle::new());
    let inspected = OcGitHandle::git_inspect(handle.clone(), root.clone()).await.unwrap();
    assert!(inspected.contains(r#""ok""#));
    let staged = OcGitHandle::git_stage(handle.clone(), root.clone(), "not json".into()).await;
    assert!(staged.is_err());
    let _ = std::fs::remove_dir_all(&root);
}

#[tokio::test]
async fn initialize_stage_commit_and_history() {
    let root = temp_root("lifecycle");
    let handle = Instance::new(OcGitHandle::new());
    let identity = r#"{"name":"Test","email":"t@example.com"}"#;
    let initialized = OcGitHandle::git_initialize(handle.clone(), root.clone(), identity.into()).await.unwrap();
    assert!(initialized.contains(r#""ok":true"#), "{initialized}");
    std::fs::write(std::path::Path::new(&root).join("a.txt"), b"hello").unwrap();
    let staged = OcGitHandle::git_stage_all(handle.clone(), root.clone()).await.unwrap();
    assert!(staged.contains(r#""ok":true"#), "{staged}");
    let payload = r#"{"message":"init"}"#;
    let committed = OcGitHandle::git_commit(handle.clone(), root.clone(), payload.into()).await.unwrap();
    assert!(committed.contains(r#""ok":true"#), "{committed}");
    let history_payload = r#"{"limit":10}"#;
    let history = OcGitHandle::git_history(handle, root.clone(), history_payload.into()).await.unwrap();
    assert!(history.contains("init"), "{history}");
    let _ = std::fs::remove_dir_all(&root);
}

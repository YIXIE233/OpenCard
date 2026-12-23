//! Inherent-level bridge tests (no JS runtime involved).

use super::*;
use oc_host::package::{ResourcePackageBuildRequest, ResourcePackageBuildText};
use oc_workspace::{EventEnvelope, ReliableEvent, WorkspaceHandle};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};

static COUNTER: AtomicU64 = AtomicU64::new(1);

/// Unique temp project root per test (tempfile is not a dev-dependency).
fn temp_root(tag: &str) -> PathBuf {
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    let root = std::env::temp_dir().join(format!("oc-ws-bridge-{}-{tag}-{n}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
    root
}

/// Parse a bridge JSON result string.
fn parse(text: &str) -> Value {
    serde_json::from_str(text).unwrap()
}

#[test]
fn tutorial_stages_package_and_edits_a_reopened_custom_block() {
    let (handle, _events) = WorkspaceHandle::new();
    let mut ws = OcWorkspaceSession::new(handle);
    let home = parse(&ws.desktop(true).unwrap())["home"].as_str().unwrap().to_owned();
    let request = json!({
        "parentPath":home, "projectName":"Tutorial","template":{"key":"builtin:tutorial"},"resourcePackageKeys":["game-icons"]
    });
    let result = parse(&crate::desktop::create(&request.to_string(), &home).unwrap());
    assert!(crate::desktop::create(&request.to_string(), &home).is_err());
    let root = Path::new(result["path"].as_str().unwrap());
    assert!(root.join(".opencard/packages/game-icons.ocpack").is_file());
    ws.open_project_sync(root.to_str().unwrap()).unwrap();
    let entry = result["entry"].as_str().unwrap();
    assert_eq!(entry, "四色数字牌.ocdocument");
    let info = parse(&ws.open_document_sync(entry).unwrap());
    let id = info["sessionId"].as_str().unwrap().to_owned();
    let view = parse(&ws.designer(id.clone(), "front".into()).unwrap());
    assert!(view["instances"].as_array().unwrap().len() >= 4);
    let path = root.join("number.ocblock");
    let action = json!({"face":"front","type":"exportBlock","id":"number","path":path,"fieldKeys":["content"]});
    ws.design_edit(id, "0".into(), action.to_string()).unwrap();
    let opened = parse(&ws.open_document_sync("number.ocblock").unwrap());
    let block_id = opened["sessionId"].as_str().unwrap();
    let fields = parse(&ws.designer(block_id.into(), "front".into()).unwrap())["fields"].clone();
    let mut grid = crate::OcTransposedGridHandle::from_session(
        ws.sessions[block_id].clone(), serde_json::from_value(fields).unwrap(), 115.,
    ).unwrap();
    grid.edit("__blueprint__".into(), "number".into(), "content".into(), json!("19").to_string()).unwrap();
    grid.commit_to(&mut ws).unwrap();
    ws.save_document_sync(block_id).unwrap();
    let saved = parse(&fs::read_to_string(path).unwrap());
    assert_eq!(saved["block"]["content"], "19");
    assert!(saved.get("faces").is_none());
    assert_eq!(saved["fieldKeys"][0], "content");
}

#[test]
fn template_path_must_be_one_component() {
    for invalid in ["", ".", "..", "../Tutorial", "C:Tutorial", "a\\b", "a/b"] {
        assert!(crate::desktop::leaf(invalid).is_err());
    }
}

/// Session over a fresh handle with the project already open.
fn session_with_project(root: &Path) -> OcWorkspaceSession {
    let (handle, _events) = WorkspaceHandle::new();
    let mut session = OcWorkspaceSession::new(handle);
    session.open_project_sync(root.to_str().unwrap()).unwrap();
    session
}

/// Write a tiny card document fixture.
fn write_card(root: &Path, name: &str) {
    let dir = root.join("cards");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join(name), "{\"title\":\"A\"}").unwrap();
}

#[test]
fn document_dispatch_undo_save_and_freeze() {
    let root = temp_root("doc");
    write_card(&root, "a.ocdocument");
    let mut session = session_with_project(&root);
    let opened = parse(&session.open_document_sync("cards/a.ocdocument").unwrap());
    let session_id = opened["sessionId"].as_str().unwrap().to_string();
    assert_eq!(opened["rev"], "0");
    let intent = json!({
        "sessionId": session_id,
        "sessionEpoch": opened["sessionEpoch"],
        "baseRev": "0",
        "clientSeq": 1,
        "segments": ["title"],
        "op": { "kind": "setJson", "value": "\"B\"" },
    });
    let ack = parse(&session.dispatch_intent_sync(&intent.to_string()).unwrap());
    assert_eq!(ack["status"], "committed");
    assert_eq!(ack["newRev"], "1");
    let stale = parse(&session.dispatch_intent_sync(&intent.to_string()).unwrap());
    assert_eq!(stale["status"], "conflict");
    let field = parse(&session.read_field_sync(&session_id, "[\"title\"]").unwrap());
    assert_eq!(field["valueJson"], "\"B\"");
    let undone = parse(&session.undo_document_sync(&session_id).unwrap());
    assert_eq!(undone["changed"], true);
    assert_eq!(undone["dirty"], false); // back at the saved bytes
    let redone = parse(&session.redo_document_sync(&session_id).unwrap());
    assert_eq!(redone["changed"], true);
    assert_eq!(redone["dirty"], true);
    assert_eq!(session.save_document_sync(&session_id).unwrap(), true);
    assert_eq!(session.save_document_sync(&session_id).unwrap(), false);
    let on_disk = fs::read_to_string(root.join("cards/a.ocdocument")).unwrap();
    assert!(on_disk.contains("\"B\""));
    let freeze = session.freeze(session_id.clone()).unwrap();
    let source = freeze.sources()["cards/a.ocdocument"].as_bytes();
    assert!(String::from_utf8_lossy(source).contains("\"B\""));
    assert!(session.freeze("nope".to_string()).is_err());
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn config_write_validates_registry_shape() {
    let root = temp_root("config");
    let fonts_dir = root.join(".opencard/fonts");
    fs::create_dir_all(&fonts_dir).unwrap();
    fs::write(fonts_dir.join("fonts.json"), "{}\n").unwrap();
    let mut session = session_with_project(&root);
    assert!(session.write_text_sync(".opencard/fonts/fonts.json", "{nope").is_err());
    session.write_text_sync(".opencard/fonts/fonts.json", "{}").unwrap();
    let text = session.read_text_sync(".opencard/fonts/fonts.json").unwrap();
    assert!(text.contains("{}"));
    assert!(session.write_text_sync("notes/plain.txt", "\"x\"").is_err());
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn project_directory_pages_in_256_entry_batches() {
    let root = temp_root("dir");
    let sub = root.join("many");
    fs::create_dir_all(&sub).unwrap();
    for index in 0..300 {
        fs::write(sub.join(format!("f{index:03}.txt")), "x").unwrap();
    }
    let mut session = session_with_project(&root);
    let first = parse(&session.read_project_directory_sync("many", "test-req", false).unwrap());
    assert_eq!(first["entries"].as_array().unwrap().len(), 256);
    assert_eq!(first["done"], false);
    let second = parse(&session.read_project_directory_sync("many", "test-req", false).unwrap());
    assert_eq!(second["entries"].as_array().unwrap().len(), 44);
    assert_eq!(second["done"], true);
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn pack_build_then_read_entry_round_trip() {
    let root = temp_root("pack");
    let mut session = session_with_project(&root);
    let output = root.join("out/test.ocpack");
    let request = ResourcePackageBuildRequest {
        output_path: output.to_string_lossy().into_owned(),
        author: "test-author".to_string(),
        name: "test-pack".to_string(),
        version: "1.0.0".to_string(),
        title: "Test Pack".to_string(),
        cover: None,
        files: Vec::new(),
        texts: vec![ResourcePackageBuildText { archive_path: "hello.txt".to_string(), text: "hi".to_string() }],
        public_fonts: Vec::new(),
        public_icon_series: Vec::new(),
        public_block_collections: Vec::new(),
    };
    let result = session.pack_build_blocking_sync(request).unwrap();
    assert!(!result.fingerprint.is_empty());
    let entry = parse(&session.pack_read_entry_sync(&output.to_string_lossy(), "hello.txt").unwrap());
    assert_eq!(entry["text"], "hi");
    assert_eq!(entry["fingerprint"], result.fingerprint.as_str());
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn freeze_all_captures_independent_revisions_without_mutating_prior_snapshot() {
    let root = temp_root("freeze");
    write_card(&root, "a.ocdocument");
    write_card(&root, "b.ocdocument");
    let mut session = session_with_project(&root);
    let a = parse(&session.open_document_sync("cards/a.ocdocument").unwrap());
    session.open_document_sync("cards/b.ocdocument").unwrap();
    let before = session.freeze_all().unwrap();
    let intent = json!({
        "sessionId": a["sessionId"],
        "sessionEpoch": a["sessionEpoch"],
        "baseRev": 0,
        "segments": ["title"],
        "op": { "kind": "setJson", "value": "\"B\"" },
    });
    session.dispatch_intent_sync(&intent.to_string()).unwrap();
    let after = session.freeze_all().unwrap();
    assert_eq!(after.sources().len(), 2);
    let file = "cards/a.ocdocument";
    assert_ne!(before.sources()[file].as_bytes(), after.sources()[file].as_bytes());
    assert!(session.read_text_sync(file).is_err());
    assert!(session.read_field_sync(a["sessionId"].as_str().unwrap(), "[]").is_err());
    let _ = fs::remove_dir_all(&root);
}

#[tokio::test]
async fn external_open_queue_reaches_reliable_lane() {
    let (handle, mut events) = WorkspaceHandle::new();
    let mut session = OcWorkspaceSession::new(handle);
    assert!(session.queue_external_open(vec!["x.ocdocument".to_string()]));
    let batch = tokio::time::timeout(Duration::from_secs(2), events.next_batch())
        .await
        .expect("batch should arrive")
        .expect("stream stays open");
    let delivered = batch.iter().any(|envelope| {
        matches!(
            envelope,
            EventEnvelope::Reliable(ReliableEvent::OpenRequest(path))
                if path.to_string_lossy().contains("x.ocdocument")
        )
    });
    assert!(delivered);
    let drained = parse(&session.drain_external_open_sync());
    assert_eq!(drained.as_array().unwrap().len(), 1);
}

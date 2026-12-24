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
fn tree_creation_writes_localized_empty_documents_without_sessions_or_overwrites() {
    let root = tempfile::tempdir().unwrap();
    let ws = session_with_project(root.path());
    let create = |action: &str, file: &str, base: &str| {
        ws.file_action(action.into(), root.path().join(file).to_str().unwrap().into(), base.into())
    };
    let read = |file: &str| fs::read_to_string(root.path().join(file)).unwrap();
    let first = "未命名.ocdocument";
    let next = "未命名 2.ocdocument";
    create("create-card", first, first).unwrap();
    let bytes = read(first);
    assert!(create("create-card", first, first).is_err());
    assert_eq!(read(first), bytes);
    assert!(!bytes.ends_with('\n'));
    create("create-card", next, first).unwrap();
    let other = parse(&read(next));
    assert_ne!(parse(&bytes)["id"], other["id"]);
    assert_eq!(other["name"], "未命名");
    assert_eq!(other["width"], "63");
    assert_eq!(other["height"], "88");
    assert_eq!(other["instances"], json!([]));
    for face in ["front", "back"] {
        assert_eq!(other["faces"][face]["children"], json!([]));
    }
    assert!(create("create-card", "bad.ocdocument", "../escape.ocdocument").is_err());
    assert!(!root.path().join("bad.ocdocument").exists());
    create("create-state", "Untitled.ocstate", "").unwrap();
    assert_eq!(read("Untitled.ocstate"), oc_domain::ocstate::create_default_ocstate_content());
    assert!(ws.sessions.is_empty());
}

#[test]
fn blank_cards_have_independent_ids_and_no_file_until_first_save() {
    let root = tempfile::tempdir().unwrap();
    let (handle, _events) = WorkspaceHandle::new();
    let mut ws = OcWorkspaceSession::new(handle);
    let draft = parse(&ws.create_card_draft("UNTITLED.ocdocument".into()).unwrap());
    let id = draft["sessionId"].as_str().unwrap();
    assert_eq!(draft["dirty"], false);
    assert_eq!(ws.dictionary_values("en-US".into()).unwrap(), "{}");
    assert!(ws.save_document_sync(id).is_err());
    assert!(ws.freeze_all().is_err());
    assert!(ws.create_card_draft("../invalid.ocdocument".into()).is_err());
    let view = parse(&ws.designer(id.into(), "front".into()).unwrap());
    assert_eq!(view["title"], "UNTITLED");
    let bytes = ws.sessions[id].source().as_bytes().to_vec();
    let text = std::str::from_utf8(&bytes).unwrap();
    assert!(text.starts_with("{\n  \"type\": \"card-document\",\n  \"id\": \"card-document-"));
    assert!(text.ends_with("\n  \"instances\": []\n}"));
    let doc = parse(text);
    assert_eq!(doc["width"], "63");
    assert_eq!(doc["height"], "88");
    assert_eq!(doc["faces"]["front"]["children"], json!([]));
    assert_eq!(doc["faces"]["back"]["background"], "#FFFFFF");
    assert_ne!(doc["faces"]["front"]["id"], doc["faces"]["back"]["id"]);
    let second = parse(&ws.create_card_draft("UNTITLED-2.ocdocument".into()).unwrap());
    let id2 = second["sessionId"].as_str().unwrap();
    let other = parse(std::str::from_utf8(ws.sessions[id2].source().as_bytes()).unwrap());
    assert_ne!(other["id"], doc["id"]);
    assert_eq!(other["name"], "UNTITLED-2");
    ws.open_project_sync(root.path().to_str().unwrap()).unwrap();
    assert!(!root.path().join("UNTITLED.ocdocument").exists());
    ws.save_card_as(id.into(), "chosen.ocdocument".into()).unwrap();
    assert_eq!(fs::read(root.path().join("chosen.ocdocument")).unwrap(), bytes);
    assert_eq!(parse(&ws.open_document_sync("chosen.ocdocument").unwrap())["sessionId"], id);
    assert!(ws.save_card_as(id2.into(), "chosen.ocdocument".into()).is_err());
    assert!(ws.save_card_as(id2.into(), "../escape.ocdocument".into()).is_err());
    assert!(ws.save_card_as(id2.into(), "bad.txt".into()).is_err());
    assert_eq!(ws.freeze_all().unwrap().sources().len(), 1);
    ws.close_project_sync().unwrap();
    assert!(ws.sessions.contains_key(id2));
    assert!(!ws.sessions.contains_key(id));
}

#[test]
fn draft_save_errors_and_project_switches_keep_history_and_external_destination() {
    let root = tempfile::tempdir().unwrap();
    let mut ws = session_with_project(root.path());
    let draft = parse(&ws.create_card_draft("UNTITLED.ocdocument".into()).unwrap());
    let id = draft["sessionId"].as_str().unwrap();
    let intent = json!({
        "sessionId": id, "sessionEpoch": draft["sessionEpoch"], "baseRev": "0",
        "clientSeq": 1, "segments": ["name"], "op": { "kind": "setJson", "value": "\"编辑\"" },
    });
    assert_eq!(parse(&ws.dispatch_intent_sync(&intent.to_string()).unwrap())["status"], "committed");
    fs::create_dir(root.path().join("directory.ocdocument")).unwrap();
    assert!(ws.save_card_as(id.into(), "directory.ocdocument".into()).is_err());
    assert_eq!(ws.sessions[id].target.path, draft["path"]);
    assert!(ws.sessions[id].is_dirty());
    let other = tempfile::tempdir().unwrap();
    ws.open_project_sync(other.path().to_str().unwrap()).unwrap();
    assert!(ws.sessions[id].is_dirty());
    ws.close_project_sync().unwrap();
    let file = root.path().join("saved.ocdocument");
    ws.save_card_as(id.into(), file.to_str().unwrap().into()).unwrap();
    assert_eq!(parse(&fs::read_to_string(&file).unwrap())["name"], "编辑");
    assert!(!ws.sessions[id].is_dirty());
    ws.undo_document_sync(id).unwrap();
    assert!(ws.sessions[id].is_dirty());
    assert!(ws.save_document_sync(id).unwrap());
    assert_eq!(parse(&fs::read_to_string(&file).unwrap())["name"], "UNTITLED");
    assert!(!ws.save_document_sync(id).unwrap());
}

#[test]
fn project_rename_preserves_dirty_sessions_and_history_without_writing_them() {
    let root = tempfile::tempdir().unwrap();
    write_card(root.path(), "a.ocdocument");
    write_card(root.path(), "taken.ocdocument");
    let mut ws = session_with_project(root.path());
    let initial = if cfg!(windows) { "Cards/a.ocdocument" } else { "cards/a.ocdocument" };
    let opened = parse(&ws.open_document_sync(initial).unwrap());
    let id = opened["sessionId"].as_str().unwrap();
    let intent = json!({
        "sessionId": id, "sessionEpoch": opened["sessionEpoch"], "baseRev": "0", "clientSeq": 1,
        "segments": ["title"], "op": { "kind": "setJson", "value": "\"B\"" },
    });
    assert_eq!(parse(&ws.dispatch_intent_sync(&intent.to_string()).unwrap())["status"], "committed");
    let read = |p: &str| fs::read_to_string(root.path().join(p)).unwrap();
    assert!(ws.rename_project_entry_sync("cards/a.ocdocument", "taken.ocdocument").is_err());
    assert!(ws.rename_project_entry_sync("cards/a.ocdocument", "../bad.ocdocument").is_err());
    assert!(ws.rename_project_entry_sync("cards/a.ocdocument", "a.md").is_err());
    assert_eq!(ws.sessions[id].target.path, initial);
    assert_eq!(read("cards/taken.ocdocument"), r#"{"title":"A"}"#);
    ws.rename_project_entry_sync("cards/a.ocdocument", "b#2.ocdocument").unwrap();
    ws.rename_project_entry_sync("cards", "deck").unwrap();
    let next = "deck/b#2.ocdocument";
    assert_eq!(read(next), r#"{"title":"A"}"#);
    assert_eq!(ws.sessions[id].target.backing_files, vec![ws.project_ref().unwrap().root.join(next)]);
    let reopened = parse(&ws.open_document_sync(next).unwrap());
    assert_eq!(reopened["sessionId"], id);
    assert_eq!(reopened["dirty"], true);
    assert_eq!(parse(&ws.undo_document_sync(id).unwrap())["dirty"], false);
    assert_eq!(parse(&ws.redo_document_sync(id).unwrap())["dirty"], true);
    assert!(ws.save_document_sync(id).unwrap());
    assert_eq!(parse(&read(next))["title"], "B");
    assert!(!root.path().join("cards").exists());
    assert!(!root.path().join("deck/a.ocdocument").exists());
}

#[test]
fn project_rename_uses_literal_entry_names_and_protects_internal_files() {
    let root = tempfile::tempdir().unwrap();
    let mut ws = session_with_project(root.path());
    let literal = "e\u{301}#1.md";
    fs::write(root.path().join(literal), b"unchanged").unwrap();
    assert!(ws.rename_project_entry_sync(literal, ".opencard").is_err());
    assert!(ws.rename_project_entry_sync("../outside.md", "x.md").is_err());
    ws.rename_project_entry_sync(literal, "draft#2.md").unwrap();
    assert_eq!(fs::read(root.path().join("draft#2.md")).unwrap(), b"unchanged");
    assert!(!root.path().join(literal).exists());
}

#[test]
fn project_rename_never_reuses_plain_text_encoding_for_json() {
    let root = tempfile::tempdir().unwrap();
    let original = r#"{"name":"A"}"#;
    fs::write(root.path().join("a.txt"), original).unwrap();
    let mut ws = session_with_project(root.path());
    let opened = parse(&ws.open_document_sync("a.txt").unwrap());
    let id = opened["sessionId"].as_str().unwrap();
    let edit = json!({
        "sessionId": id, "sessionEpoch": opened["sessionEpoch"], "baseRev": "0", "clientSeq": 1,
        "segments": [], "op": { "kind": "setJson", "value": "\"unsaved\"" },
    });
    assert_eq!(parse(&ws.dispatch_intent_sync(&edit.to_string()).unwrap())["status"], "committed");
    assert!(ws.rename_project_entry_sync("a.txt", "a.json").is_err());
    assert_eq!(fs::read_to_string(root.path().join("a.txt")).unwrap(), original);
    assert_eq!(parse(&ws.undo_document_sync(id).unwrap())["dirty"], false);
    assert_eq!(parse(&ws.rename_project_entry_sync("a.txt", "a.json").unwrap()), json!([id]));
    assert!(!ws.sessions.contains_key(id));
    let json = parse(&ws.open_document_sync("a.json").unwrap());
    let new_id = json["sessionId"].as_str().unwrap();
    assert_ne!(new_id, id);
    assert_eq!(parse(&ws.read_field_sync(new_id, r#"["name"]"#).unwrap())["valueJson"], "\"A\"");
}

#[test]
fn project_move_retargets_open_dirty_session_and_rejects_descendant() {
    let root = tempfile::tempdir().unwrap();
    fs::create_dir_all(root.path().join("cards/child")).unwrap();
    write_card(root.path(), "a.ocdocument");
    fs::create_dir_all(root.path().join("archive")).unwrap();
    let mut ws = session_with_project(root.path());
    let opened = parse(&ws.open_document_sync("cards/a.ocdocument").unwrap());
    let id = opened["sessionId"].as_str().unwrap();
    let edit = json!({
        "sessionId": id, "sessionEpoch": opened["sessionEpoch"], "baseRev": "0", "clientSeq": 1,
        "segments": ["title"], "op": { "kind": "setJson", "value": "\"Moved\"" },
    });
    assert_eq!(parse(&ws.dispatch_intent_sync(&edit.to_string()).unwrap())["status"], "committed");
    assert!(ws.move_project_entry_sync("cards", "cards/child/cards").is_err());
    ws.move_project_entry_sync("cards/a.ocdocument", "archive/a.ocdocument").unwrap();
    assert_eq!(ws.sessions[id].target.path, "archive/a.ocdocument");
    assert!(root.path().join("archive/a.ocdocument").is_file());
    assert!(!root.path().join("cards/a.ocdocument").exists());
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

#[tokio::test]
async fn index_pages_share_only_the_current_projects_cursor() {
    let root = tempfile::tempdir().unwrap();
    let sub = root.path().join("many");
    fs::create_dir(&sub).unwrap();
    for index in 0..257 {
        fs::write(sub.join(format!("f{index:03}.txt")), "x").unwrap();
    }
    let session = Instance::new(session_with_project(root.path()));
    let read = || OcWorkspaceSession::read_project_index_page(session.clone(), "many".into(), "filter".into());
    let first = read().await.unwrap();
    assert!(!first.done);
    assert_eq!(first.entries.len(), 256);
    assert!(first.entries[0].is_file);
    assert_eq!(first.entries[0].name, "f000.txt");
    let second = read().await.unwrap();
    assert!(second.done);
    assert_eq!(second.entries.len(), 1);
    assert_eq!(second.entries[0].name, "f256.txt");
    assert!(!read().await.unwrap().done);
    session.with_mut(|s| s.close_project_sync()).unwrap();
    assert!(read().await.is_err());
    session.with_mut(|s| s.open_project_sync(root.path().to_str().unwrap())).unwrap();
    assert_eq!(read().await.unwrap().entries[0].name, "f000.txt");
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

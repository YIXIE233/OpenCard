use super::*;
use oc_domain::{SessionId, source::Source};
use oc_workspace::TextAddress;

fn sample_session() -> Session {
    let raw = concat!(
        r#"{"id":"test","faces":{"front":{"children":[{"block":{"id":"b","type":"text-block","content":"7"}}]}},"#,
        r#""instances":[{"id":"a","name":"A","data":{}},{"id":"c","name":"C","extends":["a"],"data":{}}]}"#
    );
    Session::new(SessionId("s".into()), 0, TextAddress::parse("x.ocdocument").unwrap(), Source::from_str(raw).unwrap())
}

fn sample_handle() -> Instance<OcTransposedGridHandle> {
    let selection: BTreeMap<String, Vec<String>> = [("b".into(), vec!["content".into()])].into();
    let handle = OcTransposedGridHandle::from_session(sample_session(), selection, 120.0).unwrap();
    Instance::new(handle)
}

fn projection(handle: &Instance<OcTransposedGridHandle>, card: &str) -> Value {
    let text = handle.with(|h| h.cell_projection(card.into(), "b".into(), "content".into())).unwrap();
    serde_json::from_str(&text).unwrap()
}

#[test]
fn rows_prefix_projection_and_reset() {
    let handle = sample_handle();
    let rows = handle.with(|h| h.rows());
    assert!(rows.contains("content"), "{rows}");
    let prefix_text = handle.with(|h| h.prefix_heights());
    let prefix: Value = serde_json::from_str(&prefix_text).unwrap();
    assert_eq!(prefix["totalHeight"], serde_json::json!(124.0));
    assert_eq!(projection(&handle, "c")["state"], serde_json::json!("inherited"));
    let seven = serde_json::json!("7").to_string();
    handle.with_mut(|h| h.edit("c".into(), "b".into(), "content".into(), seven)).unwrap();
    assert_eq!(projection(&handle, "c")["state"], serde_json::json!("overridden"));
    handle.with_mut(|h| h.reset("c".into(), "b".into(), "content".into())).unwrap();
    assert_eq!(projection(&handle, "c")["state"], serde_json::json!("inherited"));
}

#[test]
fn add_instance_combination_and_combinations() {
    let handle = sample_handle();
    handle.with_mut(|h| h.add_instance("D".into())).unwrap();
    let columns = handle.with(|h| h.columns());
    assert!(columns.contains("instance-3"), "{columns}");
    let parents = r#"["a"]"#;
    handle.with_mut(|h| h.set_combination("instance-3".into(), parents.into())).unwrap();
    let payload = r#"[[{"id":"a","name":"A"}],[{"id":"c","name":"C"}]]"#;
    let created_text = handle.with_mut(|h| h.create_combinations(payload.into(), false)).unwrap();
    let created: Value = serde_json::from_str(&created_text).unwrap();
    assert_eq!(created["created"].as_array().map(Vec::len), Some(1));
}

#[tokio::test]
async fn card_workbook_roundtrip() {
    let path = std::env::temp_dir().join(format!("oc-grid-card-{}.xlsx", std::process::id()));
    let path_text = path.to_string_lossy().into_owned();
    let source = sample_handle();
    source.with_mut(|h| h.rename_block("b".into(), "New title".into())).unwrap();
    let nine = serde_json::json!("9").to_string();
    source.with_mut(|h| h.edit("c".into(), "b".into(), "content".into(), nine)).unwrap();
    let exported = OcTransposedGridHandle::export_card_workbook(source, path_text.clone()).await.unwrap();
    assert!(exported.contains("bytes"), "{exported}");
    let dest = sample_handle();
    let imported = OcTransposedGridHandle::import_card_workbook(dest.clone(), path_text).await.unwrap();
    let summary: Value = serde_json::from_str(&imported).unwrap();
    assert!(summary["rev"].is_string(), "{imported}");
    assert_eq!(summary["addedCards"], 0);
    assert_eq!(summary["newInstances"], json!([]));
    assert_eq!(summary["renamedBlocks"], 1);
    assert_eq!(summary["blockRenames"], json!([{"blockId":"b", "previousName":"b", "nextName":"New title"}]));
    assert!(summary["updatedCells"].as_u64().unwrap() >= 1);
    assert!(summary["warnings"].is_array());
    assert_eq!(projection(&dest, "c")["value"], serde_json::json!("9"));
    assert_eq!(projection(&dest, "c")["overridden"], true);
    assert_eq!(projection(&dest, "c")["inherited"], false);
    let _ = std::fs::remove_file(&path);
}

#[tokio::test]
async fn dictionary_roundtrip() {
    let raw = r#"{"active":"en","base":{"a":"A"},"languages":{"en":{"a":"Abc"}}}"#;
    let session = Session::new(
        SessionId("loc".into()),
        0,
        TextAddress::parse(".opencard/locale.json").unwrap(),
        Source::from_str(raw).unwrap(),
    );
    let empty_model = TransposedGridModel::new(Vec::new(), Vec::new());
    let handle = Instance::new(OcTransposedGridHandle::new(session, empty_model));
    let path = std::env::temp_dir().join(format!("oc-grid-dict-{}.xlsx", std::process::id()));
    let path_text = path.to_string_lossy().into_owned();
    OcTransposedGridHandle::export_dictionary_workbook(handle.clone(), path_text.clone(), "Key".into(), "Base".into())
        .await
        .unwrap();
    OcTransposedGridHandle::import_dictionary_workbook(handle.clone(), path_text).await.unwrap();
    assert!(!handle.with(|h| h.is_dirty()));
    let _ = std::fs::remove_file(&path);
}

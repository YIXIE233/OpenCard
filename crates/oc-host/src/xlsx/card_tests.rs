use super::card_import::decode_cell;
use super::*;
use serde_json::json;

fn cell(card_id: &str, value: serde_json::Value) -> CardDataCell {
    CardDataCell {
        card_id: card_id.to_string(),
        value,
        ..Default::default()
    }
}

fn sample_groups() -> Vec<CardDataFaceGroup> {
    let mut overridden = cell("instance-1", json!("Override"));
    overridden.overridden = true;
    vec![CardDataFaceGroup {
        key: "front".into(),
        title: "Front".into(),
        blocks: vec![CardDataBlock {
            key: "block-1".into(),
            title: "Title Block".into(),
            fields: vec![CardDataField {
                key: "content".into(),
                title: "Content".into(),
                definition: CardFieldDefinition {
                    field_type: "string".into(),
                    options: vec![],
                },
                cells: vec![cell(BLUEPRINT_CARD_ID, json!("Blueprint")), overridden],
            }],
        }],
    }]
}

fn sample_input(groups: Vec<CardDataFaceGroup>) -> CardDataWorkbookExportInput {
    CardDataWorkbookExportInput {
        document_id: "document-1".into(),
        columns: vec![
            CardDataColumn {
                key: BLUEPRINT_CARD_ID.into(),
                kind: CardColumnKind::Blueprint,
                title: "Blueprint".into(),
            },
            CardDataColumn {
                key: "instance-1".into(),
                kind: CardColumnKind::Instance,
                title: "Instance 1".into(),
            },
        ],
        face_groups: groups,
        export_instance_ids: vec!["instance-1".into()],
        ..Default::default()
    }
}

fn import(bytes: &[u8], groups: &[CardDataFaceGroup]) -> CardDataWorkbookImportResult {
    import_card_data_workbook(bytes, "document-1", &["instance-1".to_string()], groups).unwrap()
}

fn text(bytes: &[u8], row: usize, col: usize) -> String {
    let mut book = open(bytes).unwrap();
    let range = book.worksheet_range(WORKSHEET_NAME).unwrap();
    match range.get_value((row as u32, col as u32)) {
        Some(Data::String(s)) => s.clone(),
        other => panic!("expected string at {row},{col}, got {other:?}"),
    }
}

#[test]
fn export_hidden_identity_guide_and_values() {
    let bytes = export_card_data_workbook(&sample_input(sample_groups())).unwrap();
    assert_eq!(text(&bytes, 2, 0), "block-1");
    assert_eq!(text(&bytes, 2, 1), "content");
    assert_eq!(text(&bytes, 0, 5), BLUEPRINT_CARD_ID);
    assert_eq!(text(&bytes, 0, 6), "instance-1");
    assert_eq!(text(&bytes, 2, 6), "Override");
    let guide = text(&bytes, 1, 0);
    assert!(guide.contains("leave its row 1 id empty"), "{guide}");
    assert!(guide.contains("=$F<row>"), "{guide}");
}

#[test]
fn multi_field_merge_roundtrip_is_clean() {
    let mut groups = sample_groups();
    let mut inherited = cell("instance-1", json!("Blueprint"));
    inherited.inherited = true;
    groups[0].blocks[0].fields.push(CardDataField {
        key: "opacity".into(),
        title: "Opacity".into(),
        definition: CardFieldDefinition {
            field_type: "number".into(),
            options: vec![],
        },
        cells: vec![cell(BLUEPRINT_CARD_ID, json!("1")), inherited],
    });
    let bytes = export_card_data_workbook(&sample_input(groups.clone())).unwrap();
    let merged = formulas(&bytes, WORKSHEET_NAME).unwrap();
    assert_eq!(merged.get(&(3, 6)).map(String::as_str), Some("$F4"));
    let result = import(&bytes, &groups);
    assert!(result.updates.is_empty(), "{:?}", result.updates);
    assert!(result.block_renames.is_empty());
}

#[test]
fn inherited_from_other_card_stays_inherited_when_unchanged() {
    let mut groups = sample_groups();
    let instance = &mut groups[0].blocks[0].fields[0].cells[1];
    instance.value = json!("\u{7ea2}");
    instance.inherited = true;
    instance.overridden = false;
    instance.inherited_from = Some("red".into());
    let bytes = export_card_data_workbook(&sample_input(groups.clone())).unwrap();
    assert!(import(&bytes, &groups).updates.is_empty());
}

#[test]
fn blueprint_formula_resets_overridden_cell() {
    let mut groups = sample_groups();
    let instance = &mut groups[0].blocks[0].fields[0].cells[1];
    instance.value = json!("Blueprint");
    instance.inherited = true;
    instance.overridden = false;
    let bytes = export_card_data_workbook(&sample_input(groups)).unwrap();
    let result = import(&bytes, &sample_groups());
    assert_eq!(result.updates.len(), 1);
    assert!(result.updates[0].reset);
}

#[test]
fn detects_renamed_block_and_rejects_other_document() {
    let mut groups = sample_groups();
    groups[0].blocks[0].title = "Block Name".into();
    let bytes = export_card_data_workbook(&sample_input(groups)).unwrap();
    let result = import(&bytes, &sample_groups());
    assert_eq!(result.block_renames.len(), 1);
    assert_eq!(result.block_renames[0].previous_name, "Title Block");
    assert_eq!(result.block_renames[0].next_name, "Block Name");
    let rejected = import_card_data_workbook(
        &bytes,
        "different-document",
        &["instance-1".to_string()],
        &sample_groups(),
    );
    assert!(rejected.is_err());
}

#[test]
fn decode_and_validation_units() {
    let sample = json!({"a": "x"});
    let decoded = decode_cell(&Data::String("{\"a\":\"y\"}".into()), Some(&sample), "G3").unwrap();
    assert_eq!(decoded, json!({"a": "y"}));
    assert!(decode_cell(&Data::String("nope".into()), Some(&sample), "G3").is_err());
    assert_eq!(
        decode_cell(&Data::Float(1.5), None, "G3").unwrap(),
        json!("1.5")
    );
    let bool_def = CardFieldDefinition {
        field_type: "boolean".into(),
        ..Default::default()
    };
    assert_eq!(validation_values(&bool_def), ["true", "false"]);
    let anchor_def = CardFieldDefinition {
        field_type: "anchorPosition[]".into(),
        ..Default::default()
    };
    assert_eq!(validation_values(&anchor_def).len(), 9);
}

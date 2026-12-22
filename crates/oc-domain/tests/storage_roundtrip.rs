use oc_domain::card_storage::*;
use oc_domain::json_value::JsonValue as J;
use oc_domain::ocstate_storage::*;

#[test]
fn card_storage_rejects_only_non_objects_and_keeps_unknown_nested_values() {
    let source = r#"{"type":"card-document","mystery":{"version":4,"values":["x",null]},"faces":{"front":{"custom":true}}}"#;
    let document = parse_card_document_json(source).unwrap();
    assert_eq!(
        document.value.get("mystery"),
        Some(&J::parse(r#"{"version":4,"values":["x",null]}"#).unwrap())
    );
    let roundtrip = parse_card_document_json(&stringify_card_document_json(&document)).unwrap();
    assert_eq!(roundtrip.value, document.value);
    assert_eq!(
        stringify_card_document_json(&document).ends_with('\n'),
        false
    );
    assert!(matches!(
        parse_card_document_json("[]"),
        Err(CardStorageError::DocumentMustBeObject)
    ));
    assert!(
        parse_stored_card_block(&J::parse(r#"{"type":"text-block","opaque":12}"#).unwrap())
            .is_some()
    );
    assert!(parse_stored_card_block(&J::parse(r#"{"type":""}"#).unwrap()).is_none());
}

#[test]
fn ocstate_roundtrip_preserves_unknowns_normalizes_names_and_has_one_lf() {
    let source = r#"{
        "version":9,"format":"old","root":"table","opaque":{"x":1},
        "objects":{"table":{"custom":"keep","slots":{"deck":{}},
          "faces":{"front":{"w":12,"h":8,"layout":{},"extra":true}}}},
        "entities":{"table":{"object":"table","unknown":[1,2]}}
    }"#;
    let document = read_ocstate_json(source).unwrap();
    assert_eq!(
        document.value.get("format"),
        Some(&J::String("ocstate".into()))
    );
    assert_eq!(document.value.get("version"), Some(&J::Number("1".into())));
    assert!(document.value.get("opaque").is_some());
    assert_eq!(
        document
            .value
            .get("objects")
            .unwrap()
            .get("table")
            .unwrap()
            .get("custom"),
        Some(&J::String("keep".into()))
    );
    let encoded = stringify_ocstate_json(&document);
    assert!(encoded.ends_with("}\n") && !encoded.ends_with("}\n\n"));
    assert_eq!(read_ocstate_json(&encoded).unwrap().value, document.value);
    assert!(matches!(
        read_ocstate_json(r#"{"objects":{"bad.key":{}}}"#),
        Err(oc_domain::ocstate::OcstateReadError::InvalidName(_))
    ));
    assert!(matches!(
        read_ocstate_json("[]"),
        Err(oc_domain::ocstate::OcstateReadError::InvalidDocument)
    ));
}

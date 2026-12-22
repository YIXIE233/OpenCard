use oc_domain::card::{CardStoredValue, FieldCategory, PropertyFieldType};
use oc_domain::card_schema::*;
use oc_domain::json_value::JsonValue as J;
use oc_domain::source::Source;
use std::collections::BTreeMap;

#[test]
fn all_categories_and_scalar_array_field_types_are_registered() {
    assert_eq!(PROPERTY_EDITOR_CATEGORIES.len(), 15);
    assert_eq!(
        FieldCategory::from_str("textStyle"),
        Some(FieldCategory::TextStyle)
    );
    assert_eq!(
        PropertyFieldType::from_str("object[]"),
        Some(PropertyFieldType::Array(Box::new(
            PropertyFieldType::Object
        )))
    );
    assert_eq!(
        PropertyFieldType::from_str("string[]").unwrap().as_str(),
        "string[]"
    );
    assert!(PropertyFieldType::from_str("unknown[]").is_none());
    let schema = type_property_schema("flow-container-block");
    assert_eq!(schema["children"].field_type.as_str(), "object[]");
    assert_eq!(schema["children"].category, FieldCategory::Data);
    assert!(schema["children"].non_overridable);
}

#[test]
fn additional_field_definitions_filter_invalid_types_keys_and_native_reserved_fields() {
    let source = Source::from_str(r#"{
      "score": {"fieldType":"number","min":2,"step":0.5,"title":" Score ","categoryId":"customFields"},
      "COLOR": {"fieldType":"color"},
      "id": {"fieldType":"string"},
      "children": {"fieldType":"string"},
      "bad-key": {"fieldType":"string"},
      "badType": {"fieldType":"object"},
      "clip": {"fieldType":"not-real"}
    }"#).unwrap();
    let defs = parse_additional_field_definitions(
        &J::from_source(&source, source.root()),
        &["Reserved"],
        Some("simple-container-block"),
    );
    assert_eq!(defs.len(), 3);
    assert_eq!(defs["score"].title.as_deref(), Some("Score"));
    assert_eq!(defs["score"].category, Some(FieldCategory::CustomFields));
    assert!(defs["score"].editor_options.contains_key("step"));
    assert!(defs.contains_key("COLOR"));
    assert_eq!(defs["clip"].field_type, PropertyFieldType::Boolean);
    let reserved = BTreeMap::new();
    assert!(
        oc_domain::card::validate_additional_field_key(&reserved, &defs, &[], "COLOR").is_err()
    );
    assert!(parse_additional_field_definitions(&J::String("no".into()), &[], None).is_empty());
}

#[test]
fn additional_field_editor_constraints_match_normalization_rules() {
    let source = Source::from_str(
        r#"{
          "file":{"fieldType":"filePath","filter":{"target":"both","pattern":"  *.png  ","future":true}},
          "badFilter":{"fieldType":"filePath","filter":{"target":"invalid","future":true}},
          "step":{"fieldType":"number","step":0},
          "negativeStep":{"fieldType":"number","step":-1}
        }"#,
    )
    .unwrap();
    let definitions = parse_additional_field_definitions(
        &J::from_source(&source, source.root()),
        &[],
        None,
    );
    assert_eq!(
        definitions["file"].editor_options["filter"],
        J::parse(r#"{"target":"both","pattern":"*.png"}"#).unwrap()
    );
    assert!(!definitions["badFilter"].editor_options.contains_key("filter"));
    assert!(!definitions["step"].editor_options.contains_key("step"));
    assert!(!definitions["negativeStep"].editor_options.contains_key("step"));
}

#[test]
fn defaults_match_schema_synthesis_and_stored_value_is_recursive() {
    let source = Source::from_str(
        r#"{
      "choice":{"fieldType":"string","options":["  red ","RED","blue"]},
      "count":{"fieldType":"number","min":3.5},
      "flag":{"fieldType":"boolean"},
      "tags":{"fieldType":"string[]"}
    }"#,
    )
    .unwrap();
    let defs =
        parse_additional_field_definitions(&J::from_source(&source, source.root()), &[], None);
    assert_eq!(
        create_property_default_value(&defs["choice"]),
        CardStoredValue::from("red")
    );
    assert_eq!(
        create_property_default_value(&defs["count"]),
        CardStoredValue::from("3.5")
    );
    assert_eq!(
        create_property_default_value(&defs["flag"]),
        CardStoredValue::from("false")
    );
    assert_eq!(
        card_stored_value_from_json(&J::parse(r#"{"parts":["a",{"name":"b"}]}"#).unwrap()),
        Some(CardStoredValue::Object(BTreeMap::from([(
            "parts".into(),
            CardStoredValue::Array(vec![
                CardStoredValue::from("a"),
                CardStoredValue::Object(BTreeMap::from([(
                    "name".into(),
                    CardStoredValue::from("b")
                )])),
            ])
        )])))
    );
    assert!(card_stored_value_from_json(&J::parse(r#"{"x":true}"#).unwrap()).is_none());
    let empty_default = create_property_default_value_for_type(
        &PropertyFieldType::Array(Box::new(PropertyFieldType::String)),
        &BTreeMap::new(),
    );
    assert!(matches!(empty_default, CardStoredValue::Array(items) if items.is_empty()));
}

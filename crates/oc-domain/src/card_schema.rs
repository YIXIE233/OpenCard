//! Dynamic additional-field parsing and default synthesis.
mod native;
pub use native::{PropertyDefinition, PROPERTY_EDITOR_CATEGORIES, type_property_schema};
use std::collections::BTreeMap;
use crate::card::{AdditionalFieldDefinition, CardStoredValue, FieldCategory, PropertyFieldType};
use crate::json_value::JsonValue as J;

fn is_reserved_key(key: &str, reserved: &[&str]) -> bool {
    reserved
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(key))
}

fn as_nonnegative_integer(value: &J) -> Option<u64> {
    let value = value.number()?;
    (value >= 0.0 && value.fract() == 0.0 && value <= u64::MAX as f64).then_some(value as u64)
}

fn normalized_options(value: &J) -> Option<Vec<String>> {
    let values = value.array()?;
    let mut seen = Vec::<String>::new();
    for item in values {
        let Some(text) = item.string() else {
            continue;
        };
        let text = text.trim();
        if !text.is_empty() && !seen.iter().any(|old| old.eq_ignore_ascii_case(text)) {
            seen.push(text.into());
        }
    }
    Some(seen)
}

fn filtered_editor_options(source: &J, field_type: &PropertyFieldType) -> BTreeMap<String, J> {
    let Some(members) = source.object() else {
        return BTreeMap::new();
    };
    let mut result = BTreeMap::new();
    for (key, value) in members {
        let valid = match key.as_str() {
            "unremovable" | "isHidden" | "isReadonly" | "resettable" | "multiline"
            | "allowRemote" => value.boolean().is_some(),
            "categoryId" => value.string().and_then(FieldCategory::from_str).is_some(),
            "displayFieldKey" => value.string().is_some_and(|text| !text.trim().is_empty()),
            "presentation" => value
                .string()
                .is_some_and(|text| matches!(text, "select" | "stepper")),
            "minLength" | "maxLength" => as_nonnegative_integer(value).is_some(),
            "min" | "max" => value.number().is_some_and(f64::is_finite),
            "step" => value.number().is_some_and(|number| number.is_finite() && number > 0.0),
            "options" | "autocomplete" => value.array().is_some(),
            "optionLabelKeys" => value.object().is_some(),
            "filter" => normalized_file_filter(value).is_some(),
            _ => false,
        };
        let permitted = match key.as_str() {
            "minLength" | "maxLength" => matches!(
                field_type,
                PropertyFieldType::String | PropertyFieldType::FilePath
            ),
            "options" | "autocomplete" | "multiline" | "presentation" | "optionLabelKeys" => {
                matches!(field_type, PropertyFieldType::String)
            }
            "filter" => matches!(field_type, PropertyFieldType::FilePath),
            "allowRemote" => matches!(field_type, PropertyFieldType::ImageSource),
            "min" | "max" | "step" => matches!(field_type, PropertyFieldType::Number),
            _ => true,
        };
        if valid && permitted {
            if key == "filter" {
                if let Some(filter) = normalized_file_filter(value) {
                    result.insert(key.clone(), filter);
                }
            } else {
                result.insert(key.clone(), value.clone());
            }
        }
    }
    for key in ["options", "autocomplete"] {
        if let Some(J::Array(values)) = result.get(key) {
            if let Some(normalized) = normalized_options(&J::Array(values.clone())) {
                result.insert(
                    key.into(),
                    J::Array(normalized.into_iter().map(J::String).collect()),
                );
            }
        }
    }
    if let Some(J::Object(labels)) = result.get("optionLabelKeys") {
        let labels = labels
            .iter()
            .filter_map(|(key, value)| {
                let label = value.string()?.trim();
                (!key.is_empty() && !label.is_empty())
                    .then(|| (key.clone(), J::String(label.into())))
            })
            .collect();
        result.insert("optionLabelKeys".into(), J::Object(labels));
    }
    result
}

fn normalized_file_filter(value: &J) -> Option<J> {
    let Some(fields) = value.object() else {
        return None;
    };
    let mut normalized = Vec::new();
    if let Some(target) = fields
        .iter()
        .find(|(key, _)| key == "target")
        .and_then(|(_, value)| value.string())
        .filter(|target| matches!(*target, "file" | "directory" | "both"))
    {
        normalized.push(("target".into(), J::String(target.into())));
    }
    if let Some(pattern) = fields
        .iter()
        .find(|(key, _)| key == "pattern")
        .and_then(|(_, value)| value.string())
        .map(str::trim)
        .filter(|pattern| !pattern.is_empty())
    {
        normalized.push(("pattern".into(), J::String(pattern.into())));
    }
    (!normalized.is_empty()).then_some(J::Object(normalized))
}

pub fn parse_additional_field_definitions(
    value: &J,
    reserved: &[&str],
    type_name: Option<&str>,
) -> BTreeMap<String, AdditionalFieldDefinition> {
    let Some(members) = value.object() else {
        return BTreeMap::new();
    };
    let schema = type_name.map(type_property_schema).unwrap_or_default();
    let native_by_identity: BTreeMap<_, _> = schema
        .keys()
        .map(|key| (key.to_ascii_lowercase(), key))
        .collect();
    let mut output = BTreeMap::new();
    for (key, raw) in members {
        if !crate::card::is_valid_additional_field_key(key) || is_reserved_key(key, reserved) {
            continue;
        }
        let Some(definition_fields) = raw.object() else {
            continue;
        };
        let native_key = native_by_identity.get(&key.to_ascii_lowercase()).copied();
        let native = native_key.and_then(|key| schema.get(key));
        if native.is_some_and(|definition| definition.non_overridable) {
            continue;
        }
        let explicit_type = raw
            .get("fieldType")
            .and_then(J::string)
            .and_then(PropertyFieldType::from_str)
            .filter(|field_type| {
                PropertyFieldType::additional_types()
                    .iter()
                    .any(|supported| supported == field_type)
            });
        let field_type =
            explicit_type.or_else(|| native.map(|definition| definition.field_type.clone()));
        let Some(field_type) = field_type.filter(|field_type| !field_type.is_object_like()) else {
            continue;
        };
        let normalized_key = native_key.cloned().unwrap_or_else(|| key.clone());
        let title = raw
            .get("title")
            .and_then(J::string)
            .map(str::trim)
            .filter(|title| !title.is_empty())
            .map(str::to_owned);
        let category = raw
            .get("categoryId")
            .and_then(J::string)
            .and_then(FieldCategory::from_str);
        let options = filtered_editor_options(raw, &field_type);
        let mut editor_options = BTreeMap::new();
        for (name, value) in options {
            editor_options.insert(name, value);
        }
        let _ = definition_fields;
        output.insert(
            normalized_key,
            AdditionalFieldDefinition {
                field_type,
                title,
                category,
                default: raw.get("defaultValue").and_then(card_stored_value_from_json),
                non_overridable: false,
                editor_options,
            },
        );
    }
    output
}

pub fn create_property_default_value(definition: &AdditionalFieldDefinition) -> CardStoredValue {
    definition.default.clone().unwrap_or_else(|| {
        create_property_default_value_for_type(&definition.field_type, &definition.editor_options)
    })
}

pub fn create_property_default_value_for_type(
    field_type: &PropertyFieldType,
    editor_options: &BTreeMap<String, J>,
) -> CardStoredValue {
    let options = editor_options.get("options").and_then(J::array);
    match field_type {
        PropertyFieldType::String => options
            .and_then(|items| items.first())
            .and_then(J::string)
            .map(CardStoredValue::from)
            .unwrap_or_else(|| CardStoredValue::from("")),
        PropertyFieldType::RichText
        | PropertyFieldType::FilePath
        | PropertyFieldType::ImageSource
        | PropertyFieldType::FontFamily
        | PropertyFieldType::CustomBlockSource
        | PropertyFieldType::Color => "".into(),
        PropertyFieldType::AnchorPosition => "cc".into(),
        PropertyFieldType::AlignPosition => "start".into(),
        PropertyFieldType::VerticalAlignPosition => "top".into(),
        PropertyFieldType::FlowDirection => "lr".into(),
        PropertyFieldType::Number => {
            let min = editor_options.get("min").and_then(J::number).unwrap_or(0.0);
            crate::source::format_number_js(min)
                .unwrap_or_else(|_| "0".into())
                .into()
        }
        PropertyFieldType::Boolean => "false".into(),
        PropertyFieldType::Object => CardStoredValue::Object(BTreeMap::new()),
        PropertyFieldType::Array(_) => CardStoredValue::Array(Vec::new()),
    }
}

pub fn card_stored_value_from_json(value: &J) -> Option<CardStoredValue> {
    match value {
        J::String(value) => Some(CardStoredValue::String(value.clone())),
        J::Array(values) => values
            .iter()
            .map(card_stored_value_from_json)
            .collect::<Option<Vec<_>>>()
            .map(CardStoredValue::Array),
        J::Object(values) => values
            .iter()
            .map(|(key, value)| Some((key.clone(), card_stored_value_from_json(value)?)))
            .collect::<Option<BTreeMap<_, _>>>()
            .map(CardStoredValue::Object),
        J::Null | J::Bool(_) | J::Number(_) => None,
    }
}

pub fn card_stored_value_to_json(value: &CardStoredValue) -> J {
    match value {
        CardStoredValue::String(value) => J::String(value.clone()),
        CardStoredValue::Array(items) => {
            J::Array(items.iter().map(card_stored_value_to_json).collect())
        }
        CardStoredValue::Object(fields) => J::Object(
            fields
                .iter()
                .map(|(key, value)| (key.clone(), card_stored_value_to_json(value)))
                .collect(),
        ),
    }
}

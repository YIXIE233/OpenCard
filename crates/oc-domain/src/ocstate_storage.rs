//! Unknown-field-preserving `.ocstate` JSON storage with the exact one-LF policy.
use crate::json_value::JsonValue as J;
use crate::ocstate::{OcstateReadError, is_ocstate_name};
use crate::source::ParseError;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredOcstateDocument {
    pub value: J,
}

pub fn read_ocstate_json(text: &str) -> Result<StoredOcstateDocument, OcstateReadError> {
    let value = J::parse(text)
        .map_err(|error: ParseError| OcstateReadError::InvalidJson(error.to_string()))?;
    normalize_ocstate_json(value)
}

pub fn normalize_ocstate_json(value: J) -> Result<StoredOcstateDocument, OcstateReadError> {
    let Some(input) = value.object() else {
        return Err(OcstateReadError::InvalidDocument);
    };
    let mut output = input
        .iter()
        .filter(|(key, _)| {
            !matches!(
                key.as_str(),
                "format" | "version" | "root" | "objects" | "entities"
            )
        })
        .cloned()
        .collect::<Vec<_>>();
    let root = value
        .get("root")
        .and_then(J::string)
        .map(|root| J::String(root.to_owned()));
    let objects = normalize_record_values(value.get("objects"));
    let entities = normalize_record_values(value.get("entities"));
    let mut names = Vec::new();
    collect_keys(&objects, &entities, &mut names);
    let mut invalid = Vec::new();
    for name in names {
        if !is_ocstate_name(&name) && !invalid.contains(&name) {
            invalid.push(name);
        }
    }
    if !invalid.is_empty() {
        return Err(OcstateReadError::InvalidName(invalid));
    }
    output.push(("format".into(), J::String("ocstate".into())));
    output.push(("version".into(), J::Number("1".into())));
    if let Some(root) = root {
        output.push(("root".into(), root));
    }
    output.push(("objects".into(), objects));
    output.push(("entities".into(), entities));
    Ok(StoredOcstateDocument {
        value: J::Object(output),
    })
}

fn normalize_record_values(value: Option<&J>) -> J {
    J::Object(
        value
            .and_then(J::object)
            .unwrap_or_default()
            .iter()
            .map(|(key, item)| {
                let normalized = if item.object().is_some() {
                    item.clone()
                } else {
                    J::Object(Vec::new())
                };
                (key.clone(), normalized)
            })
            .collect(),
    )
}

fn object_or_empty(value: Option<&J>) -> Vec<(String, J)> {
    value
        .and_then(J::object)
        .map_or_else(Vec::new, <[(String, J)]>::to_vec)
}

fn collect_keys(objects: &J, entities: &J, output: &mut Vec<String>) {
    for (object_name, object) in object_or_empty(Some(objects)) {
        output.push(object_name);
        let slots = object.get("slots");
        output.extend(object_or_empty(slots).into_iter().map(|(key, _)| key));
        for (face_name, face) in object_or_empty(object.get("faces")) {
            output.push(face_name);
            output.extend(
                object_or_empty(face.get("layout"))
                    .into_iter()
                    .map(|(key, _)| key),
            );
        }
    }
    for (entity_name, entity) in object_or_empty(Some(entities)) {
        output.push(entity_name);
        for (slot, _) in object_or_empty(entity.get("slots")) {
            output.push(slot);
        }
    }
}

pub fn stringify_ocstate_json(document: &StoredOcstateDocument) -> String {
    format!("{}\n", document.value.stringify_pretty())
}

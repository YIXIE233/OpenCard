use super::common::*;
use crate::json_value::JsonValue as J;
use crate::project::*;

fn parse_string_record(value: &J) -> Option<Vec<(String, String)>> {
    object(value)?
        .iter()
        .map(|(key, value)| Some((key.clone(), string(value)?.to_owned())))
        .collect()
}

pub fn parse_locale_registry_json(text_value: &str) -> Option<ProjectDictionary> {
    let value = parse_json(text_value).ok()?;
    let fields = object(&value)?;
    if fields
        .iter()
        .any(|(key, _)| !matches!(key.as_str(), "active" | "base" | "languages"))
    {
        return None;
    }
    let active = text(&value, "active").map(str::to_owned);
    if field(&value, "active").is_some_and(|item| string(item).is_none()) {
        return None;
    }
    let base = match field(&value, "base") {
        Some(value) => parse_string_record(value)?,
        None => Vec::new(),
    };
    let languages = match field(&value, "languages") {
        None => Vec::new(),
        Some(value) => object(value)?
            .iter()
            .map(|(key, entries)| Some((key.clone(), parse_string_record(entries)?)))
            .collect::<Option<Vec<_>>>()?,
    };
    normalize_project_dictionary(&ProjectDictionary {
        active,
        base,
        languages,
    })
}

pub fn serialize_locale_registry_json(
    dictionary: &ProjectDictionary,
) -> Result<String, &'static str> {
    let dictionary = normalize_project_dictionary(dictionary).ok_or("Invalid locale registry")?;
    let mut fields = Vec::new();
    if let Some(active) = dictionary.active {
        fields.push(("active", string_value(active)));
    }
    if !dictionary.base.is_empty() {
        fields.push((
            "base",
            J::Object(
                dictionary
                    .base
                    .into_iter()
                    .map(|(key, value)| (key, string_value(value)))
                    .collect(),
            ),
        ));
    }
    if !dictionary.languages.is_empty() {
        let languages = dictionary
            .languages
            .into_iter()
            .map(|(language, values)| {
                let entries = values
                    .into_iter()
                    .map(|(key, value)| (key, string_value(value)))
                    .collect();
                (language, J::Object(entries))
            })
            .collect();
        fields.push(("languages", J::Object(languages)));
    }
    let owned = fields
        .into_iter()
        .map(|(key, value)| (key.to_string(), value))
        .collect();
    Ok(pretty(&J::Object(owned)))
}


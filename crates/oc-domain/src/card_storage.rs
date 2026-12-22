//! Lossless JSON storage boundary for Card documents.
use crate::json_value::JsonValue;
use crate::source::ParseError;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CardStorageError {
    InvalidJson(ParseError),
    DocumentMustBeObject,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredCardDocument {
    /// Persistence keeps fields the current domain model does not understand.
    pub value: JsonValue,
}

pub fn parse_card_document_json(text: &str) -> Result<StoredCardDocument, CardStorageError> {
    let value = JsonValue::parse(text).map_err(CardStorageError::InvalidJson)?;
    if value.object().is_none() {
        return Err(CardStorageError::DocumentMustBeObject);
    }
    Ok(StoredCardDocument { value })
}

pub fn stringify_card_document_json(document: &StoredCardDocument) -> String {
    document.value.stringify_pretty()
}

pub fn parse_stored_card_block(value: &JsonValue) -> Option<&JsonValue> {
    let kind = value.get("type")?.string()?;
    (!kind.is_empty()).then_some(value)
}

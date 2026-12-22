//! JSON boundaries for the six `.opencard` project registries.
use crate::json_value::JsonValue as J;
use crate::source::ParseError;

pub(super) fn field<'a>(value: &'a J, key: &str) -> Option<&'a J> {
    value.get(key)
}
pub(super) fn string(value: &J) -> Option<&str> {
    value.string()
}
pub(super) fn text<'a>(value: &'a J, key: &str) -> Option<&'a str> {
    field(value, key).and_then(string)
}
pub(super) fn array<'a>(value: &'a J, key: &str) -> Option<&'a [J]> {
    field(value, key).and_then(J::array)
}
pub(super) fn object(value: &J) -> Option<&[(String, J)]> {
    value.object()
}
pub(super) fn number(value: &J) -> Option<f64> {
    value.number().filter(|n| n.is_finite())
}
pub(super) fn boolean(value: &J) -> Option<bool> {
    value.boolean()
}
pub(super) fn string_value(value: impl Into<String>) -> J {
    J::String(value.into())
}
pub(super) fn number_value(value: impl ToString) -> J {
    J::Number(value.to_string())
}
pub(super) fn obj(values: Vec<(&str, J)>) -> J {
    J::Object(
        values
            .into_iter()
            .map(|(key, value)| (key.to_string(), value))
            .collect(),
    )
}
pub(super) fn arr(values: impl IntoIterator<Item = J>) -> J {
    J::Array(values.into_iter().collect())
}
pub(super) fn parse_json(text: &str) -> Result<J, ParseError> {
    J::parse(text)
}
pub(super) fn pretty(value: &J) -> String {
    value.stringify_pretty()
}


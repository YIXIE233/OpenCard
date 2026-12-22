//! Dependency-free JSON values used by the pure domain parsers.
use crate::source::{NodeId, NodeKind, Source, escape_json_string};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum JsonValue {
    Null,
    Bool(bool),
    Number(String),
    String(String),
    Array(Vec<JsonValue>),
    Object(Vec<(String, JsonValue)>),
}

impl JsonValue {
    pub fn parse(text: &str) -> Result<Self, crate::source::ParseError> {
        let source = Source::from_str(text)?;
        Ok(Self::from_source(&source, source.root()))
    }

    pub fn from_source(source: &Source, id: NodeId) -> Self {
        match &source.node(id).expect("node id from parsed source").kind {
            NodeKind::Null => Self::Null,
            NodeKind::Bool(value) => Self::Bool(*value),
            NodeKind::Number => Self::Number(
                String::from_utf8(source.text_of(id).expect("valid node span").to_vec())
                    .expect("strict JSON source is UTF-8"),
            ),
            NodeKind::String(value) => Self::String(value.clone()),
            NodeKind::Array(items) => Self::Array(
                items
                    .iter()
                    .map(|item| Self::from_source(source, *item))
                    .collect(),
            ),
            NodeKind::Object(members) => Self::Object(
                members
                    .iter()
                    .map(|member| (member.key.clone(), Self::from_source(source, member.value)))
                    .collect(),
            ),
        }
    }

    pub fn get(&self, key: &str) -> Option<&Self> {
        match self {
            Self::Object(members) => members
                .iter()
                .rev()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value),
            _ => None,
        }
    }

    pub fn object(&self) -> Option<&[(String, Self)]> {
        match self {
            Self::Object(value) => Some(value),
            _ => None,
        }
    }

    pub fn array(&self) -> Option<&[Self]> {
        match self {
            Self::Array(value) => Some(value),
            _ => None,
        }
    }

    pub fn string(&self) -> Option<&str> {
        match self {
            Self::String(value) => Some(value),
            _ => None,
        }
    }

    pub fn boolean(&self) -> Option<bool> {
        match self {
            Self::Bool(value) => Some(*value),
            _ => None,
        }
    }

    pub fn number(&self) -> Option<f64> {
        match self {
            Self::Number(value) => value.parse().ok(),
            _ => None,
        }
    }

    pub fn stringify_pretty(&self) -> String {
        let mut output = String::new();
        self.write_pretty(&mut output, 0);
        output
    }

    fn write_pretty(&self, output: &mut String, depth: usize) {
        match self {
            Self::Null => output.push_str("null"),
            Self::Bool(value) => output.push_str(if *value { "true" } else { "false" }),
            Self::Number(value) => output.push_str(value),
            Self::String(value) => output.push_str(&escape_json_string(value)),
            Self::Array(items) => {
                if items.is_empty() {
                    output.push_str("[]");
                    return;
                }
                output.push_str("[\n");
                for (index, item) in items.iter().enumerate() {
                    indent(output, depth + 1);
                    item.write_pretty(output, depth + 1);
                    if index + 1 < items.len() {
                        output.push(',');
                    }
                    output.push('\n');
                }
                indent(output, depth);
                output.push(']');
            }
            Self::Object(members) => {
                if members.is_empty() {
                    output.push_str("{}");
                    return;
                }
                output.push_str("{\n");
                for (index, (key, value)) in members.iter().enumerate() {
                    indent(output, depth + 1);
                    output.push_str(&escape_json_string(key));
                    output.push_str(": ");
                    value.write_pretty(output, depth + 1);
                    if index + 1 < members.len() {
                        output.push(',');
                    }
                    output.push('\n');
                }
                indent(output, depth);
                output.push('}');
            }
        }
    }
}

fn indent(output: &mut String, depth: usize) {
    for _ in 0..depth {
        output.push_str("  ");
    }
}

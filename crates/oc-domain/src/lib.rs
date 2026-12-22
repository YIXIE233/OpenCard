use std::{error::Error, fmt};

pub mod geometry;
pub mod markup;
pub mod card;
pub mod card_schema;
pub mod card_storage;
pub mod ocstate;
pub mod ocstate_storage;
pub mod project;
pub mod source;
pub mod json_value;
pub mod project_json;
pub mod theme;
pub mod theme_transition;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OcError {
    pub code: &'static str,
    pub message: String,
}

impl fmt::Display for OcError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl Error for OcError {}

/// Monotonic Rust revision. Bridges must encode it as a decimal string.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct DocRev(pub u64);

impl fmt::Display for DocRev {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct SessionId(pub String);

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct FieldAddr {
    pub source: String,
    pub segments: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum TriField<T> {
    #[default]
    Absent,
    ExplicitNull,
    Present(T),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EditOp {
    Reset,
    SetNull,
    /// A value token, to be validated against the addressed field on dispatch.
    SetJson(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Intent {
    pub session_id: SessionId,
    pub session_epoch: u64,
    pub base_rev: DocRev,
    pub client_seq: u64,
    pub field: FieldAddr,
    pub op: EditOp,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Ack {
    Committed { new_rev: DocRev },
    Queued { job_id: String },
    Conflict(OcError),
}

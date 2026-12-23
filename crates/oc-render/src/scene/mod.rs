//! Immutable card proof compilation and geometric hit testing.
mod bindings;
mod compile;
mod hit;
#[cfg(test)]
mod tests;

pub use bindings::BindingContext;
pub use compile::{
    CompileDiagnostic, NodePlace, PlaceMap, Proof,
    ProofData, compile_card, compile_card_with, compile_card_with_limits, compile_face,
    compile_face_with, compile_face_with_limits,
};
pub use hit::{box_select, hit_test};

pub const MAX_DEPTH: usize = 32;
pub const MAX_NODES: usize = 10_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CustomBlockLimits {
    pub max_depth: usize,
    pub max_nodes: usize,
}

impl Default for CustomBlockLimits {
    fn default() -> Self {
        Self { max_depth: MAX_DEPTH, max_nodes: MAX_NODES }
    }
}

//! Immutable card proof compilation and geometric hit testing.
mod bindings;
mod compile;
mod hit;
#[cfg(test)]
mod tests;

pub use bindings::BindingContext;
pub use compile::{
    CompileDiagnostic, MAX_DEPTH, MAX_NODES, NodePlace, PlaceMap, Proof, ProofData, compile_card,
    compile_card_with, compile_face, compile_face_with,
};
pub use hit::{box_select, hit_test};

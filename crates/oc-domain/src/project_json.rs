//! JSON boundaries for the six `.opencard` project registries.
mod common;
mod profile;
mod fonts;
mod custom_blocks;
mod icons;
mod locale;
mod exports;
pub use profile::{parse_project_profile_json, serialize_project_profile_json};
pub use fonts::{parse_font_registry_json, serialize_font_registry_json};
pub use custom_blocks::{parse_custom_block_registry_json, serialize_custom_block_registry_json};
pub use icons::{parse_icon_set_manifest_json, serialize_icon_set_manifest_json};
pub use locale::{parse_locale_registry_json, serialize_locale_registry_json};
pub use exports::{parse_export_profile_json, serialize_export_profile_json};

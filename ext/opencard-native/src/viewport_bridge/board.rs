//! `.ocstate` board documents: JSON parsing into `oc_domain` types and
//! tile rendering through the painter's `draw_ocstate`.
//!
//! No JSON -> `OcstateDocument` converter exists in oc-domain (storage only
//! normalises an already-typed document), so the stage bridge owns this small
//! tolerant parser: unknown fields are ignored, missing numbers default to 0.

use super::tile::{TileRect, ppm_physical, tile_grid, to_image_src};
use nsh_core::element::ImageSrc;
use oc_domain::ocstate::{
    OcstateArrange, OcstateDocument, OcstateEntity, OcstateFace, OcstateLayoutSlot, OcstateObject, OcstateScene,
    validate_names,
};
use oc_render::painter::ocstate::draw_ocstate;
use oc_workspace::ProjectResourceEnv;
use oc_workspace::export_runner::raster_bridge::RenderResources;
use serde_json::Value;
use std::collections::BTreeMap;
use tiny_skia::{Pixmap, Transform};

fn finite(value: f64) -> f64 {
    if value.is_finite() { value } else { 0.0 }
}

fn num(object: &Value, key: &str) -> f64 {
    object.get(key).and_then(Value::as_f64).map_or(0.0, finite)
}

fn text(object: &Value, key: &str) -> Option<String> {
    object.get(key).and_then(Value::as_str).map(str::to_string)
}

fn parse_layout_slot(value: &Value) -> OcstateLayoutSlot {
    let arrange = match value.get("arrange").and_then(Value::as_str) {
        Some("row") => Some(OcstateArrange::Row),
        Some("stack") => Some(OcstateArrange::Stack),
        _ => None,
    };
    OcstateLayoutSlot { x: num(value, "x"), y: num(value, "y"), w: num(value, "w"), h: num(value, "h"), arrange }
}

fn parse_face(value: &Value) -> OcstateFace {
    let mut layout = BTreeMap::new();
    if let Some(slots) = value.get("layout").and_then(Value::as_object) {
        for (name, slot) in slots {
            layout.insert(name.clone(), parse_layout_slot(slot));
        }
    }
    OcstateFace { w: num(value, "w"), h: num(value, "h"), image: text(value, "image"), layout }
}

fn parse_object(value: &Value) -> OcstateObject {
    let mut slots: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
    if let Some(defs) = value.get("slots").and_then(Value::as_object) {
        for (slot_name, slot_value) in defs {
            let mut fields = BTreeMap::new();
            if let Some(entries) = slot_value.as_object() {
                for (field, field_value) in entries {
                    if let Some(s) = field_value.as_str() {
                        fields.insert(field.clone(), s.to_string());
                    }
                }
            }
            slots.insert(slot_name.clone(), fields);
        }
    }
    let mut faces = BTreeMap::new();
    if let Some(defs) = value.get("faces").and_then(Value::as_object) {
        for (face_name, face_value) in defs {
            faces.insert(face_name.clone(), parse_face(face_value));
        }
    }
    OcstateObject { slots, faces }
}

fn parse_entity(value: &Value) -> OcstateEntity {
    let mut slots: BTreeMap<String, Vec<String>> = BTreeMap::new();
    if let Some(defs) = value.get("slots").and_then(Value::as_object) {
        for (slot_name, slot_value) in defs {
            let ids: Vec<String> = slot_value
                .as_array()
                .map(|items| items.iter().filter_map(|i| i.as_str().map(str::to_string)).collect())
                .unwrap_or_default();
            if !ids.is_empty() {
                slots.insert(slot_name.clone(), ids);
            }
        }
    }
    OcstateEntity {
        object: text(value, "object"),
        face: text(value, "face"),
        rotation: value.get("rotation").and_then(Value::as_f64).map(finite),
        slots,
    }
}

/// Parse `{root?, objects, entities}` JSON into a validated document.
pub(crate) fn parse_ocstate_document(source: &str) -> Result<OcstateDocument, String> {
    let value: Value = serde_json::from_str(source).map_err(|e| format!("ocstate json: {e}"))?;
    if !value.is_object() {
        return Err("ocstate document must be a JSON object".to_string());
    }
    let mut objects = BTreeMap::new();
    if let Some(defs) = value.get("objects").and_then(Value::as_object) {
        for (name, object_value) in defs {
            objects.insert(name.clone(), parse_object(object_value));
        }
    }
    let mut entities = BTreeMap::new();
    if let Some(defs) = value.get("entities").and_then(Value::as_object) {
        for (name, entity_value) in defs {
            entities.insert(name.clone(), parse_entity(entity_value));
        }
    }
    let document = OcstateDocument { root: text(&value, "root"), objects, entities };
    validate_names(&document).map_err(|e| format!("ocstate names: {e:?}"))?;
    if document.root.as_deref().is_some_and(|s| !oc_domain::ocstate::is_ocstate_name(s)) {
        return Err("invalid board root name".into());
    }
    Ok(document)
}

/// Board extent in millimetres (root node size; 0 when there is no root).
pub(crate) fn board_extent(scene: &OcstateScene) -> (f64, f64) {
    scene.root.as_ref().map_or((0.0, 0.0), |root| (root.w, root.h))
}

/// Render `.ocstate` tiles on the same 512px grid and camera maths as cards.
/// The board scene root sits at (0,0), so the painter transform is just the
/// physical scale minus the integer tile origin.
#[allow(clippy::too_many_arguments)]
pub(crate) fn render_board_tiles(
    scene: &OcstateScene,
    env: &ProjectResourceEnv,
    scope: &str,
    selected: Option<&str>,
    zoom: f64,
    dpr: f64,
    pan_x: f64,
    pan_y: f64,
    view_w: f64,
    view_h: f64,
) -> Result<(Vec<ImageSrc>, Vec<TileRect>, f64), String> {
    let (width_mm, height_mm) = board_extent(scene);
    let ppm = ppm_physical(zoom, dpr);
    let rects = tile_grid(width_mm, height_mm, ppm, view_w, view_h, dpr, pan_x, pan_y);
    let port = RenderResources::new(env.clone());
    let scale = ppm as f32;
    let mut images = Vec::new();
    for rect in &rects {
        let mut pixmap = Pixmap::new(rect.w, rect.h).ok_or("board tile allocation failed")?;
        let transform = Transform::from_scale(scale, scale).post_translate(-(rect.x_px as f32), -(rect.y_px as f32));
        draw_ocstate(&mut pixmap, transform, scene, selected, &port, scope);
        images.push(to_image_src(&pixmap, dpr));
    }
    Ok((images, rects, ppm))
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_domain::ocstate::{build_ocstate_scene, create_default_ocstate_content};

    #[test]
    fn default_board_content_builds_a_600x400_root() {
        let document = parse_ocstate_document(create_default_ocstate_content()).expect("default ocstate content parses");
        assert_eq!(document.root.as_deref(), Some("table"));
        let scene = build_ocstate_scene(&document);
        let root = scene.root.as_ref().expect("root node built");
        assert_eq!((root.w, root.h), (600.0, 400.0));
        assert_eq!(board_extent(&scene), (600.0, 400.0));
    }

    #[test]
    fn parser_rejects_invalid_json_and_names() {
        assert!(parse_ocstate_document("{nope").is_err());
        assert!(parse_ocstate_document("[1,2]").is_err());
        let bad_name = r#"{"root":"a b","objects":{},"entities":{}}"#;
        assert!(parse_ocstate_document(bad_name).is_err());
    }

    #[test]
    fn parser_reads_faces_slots_and_entities() {
        let source = r#"{
            "root": "table",
            "objects": {
                "table": {
                    "slots": {"cup_holder": {}},
                    "faces": {"default": {"w": 600, "h": 400, "layout": {
                        "cup_holder": {"x": 10, "y": 20, "w": 90, "h": 90, "arrange": "row"}
                    }}}
                },
                "cup": {"faces": {"default": {"w": 80, "h": 80}}}
            },
            "entities": {
                "table": {"object": "table"},
                "cup1": {"object": "cup", "rotation": 15,
                         "slots": {"cup_holder": ["cup1"]}}
            }
        }"#;
        // cup1 is placed by the table entity in real documents; here the point
        // is only that the fields survive parsing.
        let document = parse_ocstate_document(source).expect("fixture parses");
        let face = &document.objects["table"].faces["default"];
        assert_eq!(face.layout["cup_holder"].arrange, Some(OcstateArrange::Row));
        assert_eq!(document.entities["cup1"].rotation, Some(15.0));
    }
}

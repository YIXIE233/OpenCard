//! Pure `.ocstate` operations, scene projection, and `.ocobject` data serialization.
use std::collections::{BTreeMap, HashMap, HashSet};

pub const OBJECT_FOLDER_SUFFIX: &str = ".ocobject";
pub const PLACEHOLDER_SIZE_MM: f64 = 20.0;
pub const STACK_OFFSET_MM: f64 = 0.35;
pub const STACK_OFFSET_LIMIT: usize = 12;
pub const ROW_GAP_MM: f64 = 2.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OcstateArrange { Stack, Row }

#[derive(Clone, Debug, PartialEq)]
pub struct OcstateLayoutSlot { pub x: f64, pub y: f64, pub w: f64, pub h: f64, pub arrange: Option<OcstateArrange> }

#[derive(Clone, Debug, PartialEq)]
pub struct OcstateFace { pub w: f64, pub h: f64, pub image: Option<String>,
    pub layout: BTreeMap<String, OcstateLayoutSlot> }

#[derive(Clone, Debug, Default, PartialEq)]
pub struct OcstateObject { pub slots: BTreeMap<String, BTreeMap<String, String>>, pub faces: BTreeMap<String, OcstateFace> }

#[derive(Clone, Debug, Default, PartialEq)]
pub struct OcstateEntity { pub object: Option<String>, pub face: Option<String>, pub rotation: Option<f64>,
    pub slots: BTreeMap<String, Vec<String>> }

#[derive(Clone, Debug, PartialEq)]
pub struct OcstateDocument { pub root: Option<String>, pub objects: BTreeMap<String, OcstateObject>,
    pub entities: BTreeMap<String, OcstateEntity> }

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OcstateReadError { InvalidJson(String), InvalidDocument, InvalidName(Vec<String>) }

pub fn is_ocstate_name(name: &str) -> bool {
    !name.is_empty() && name.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
}

pub fn validate_names(document: &OcstateDocument) -> Result<(), OcstateReadError> {
    let mut names = Vec::new();
    names.extend(document.objects.keys().cloned());
    names.extend(document.entities.keys().cloned());
    for (object_name, object) in &document.objects {
        let _ = object_name;
        names.extend(object.slots.keys().cloned());
        for (face_name, face) in &object.faces {
            names.push(face_name.clone());
            names.extend(face.layout.keys().cloned());
        }
    }
    for entity in document.entities.values() { names.extend(entity.slots.keys().cloned()); }
    let mut invalid: Vec<_> = names.into_iter().filter(|name| !is_ocstate_name(name)).collect();
    invalid.sort();
    invalid.dedup();
    if invalid.is_empty() { Ok(()) } else { Err(OcstateReadError::InvalidName(invalid)) }
}

pub fn create_default_ocstate_content() -> &'static str {
    concat!(
        "{\n  \"format\": \"ocstate\",\n  \"version\": 1,\n  \"root\": \"table\",\n",
        "  \"objects\": {\n    \"table\": {\n      \"faces\": {\n",
        "        \"default\": {\n          \"w\": 600,\n          \"h\": 400\n",
        "        }\n      }\n    }\n  },\n  \"entities\": {\n",
        "    \"table\": {\n      \"object\": \"table\"\n",
        "    }\n  }\n}\n",
    )
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OcstateOpError { EntityMissing(String), ObjectMissing(String), FaceUnknown(String), RotationInvalid,
    SlotUnknown(String), Duplicate(String), Cycle(String), Root(String) }

pub fn set_face(document: &mut OcstateDocument, id: &str, face: &str) -> Result<(), OcstateOpError> {
    let entity = document.entities.get_mut(id).ok_or_else(|| OcstateOpError::EntityMissing(id.into()))?;
    let object_id = entity.object.as_deref().unwrap_or("");
    let object = document.objects.get(object_id).ok_or_else(|| OcstateOpError::ObjectMissing(object_id.into()))?;
    if !object.faces.contains_key(face) { return Err(OcstateOpError::FaceUnknown(face.into())); }
    entity.face = Some(face.into());
    Ok(())
}

pub fn set_rotation(document: &mut OcstateDocument, id: &str, degrees: f64) -> Result<(), OcstateOpError> {
    let entity = document.entities.get_mut(id).ok_or_else(|| OcstateOpError::EntityMissing(id.into()))?;
    if !degrees.is_finite() { return Err(OcstateOpError::RotationInvalid); }
    entity.rotation = if degrees == 0.0 { None } else { Some(degrees) };
    Ok(())
}

fn entity_parents(document: &OcstateDocument) -> HashMap<String, String> {
    let mut parents = HashMap::new();
    for (owner, entity) in &document.entities {
        for ids in entity.slots.values() {
            for id in ids { parents.entry(id.clone()).or_insert_with(|| owner.clone()); }
        }
    }
    parents
}

fn is_inside(inner: &str, outer: &str, parent_of: &HashMap<String, String>) -> bool {
    let mut current = Some(inner);
    let mut seen = HashSet::new();
    while let Some(id) = current {
        if id == outer { return true; }
        if !seen.insert(id.to_owned()) { return false; }
        current = parent_of.get(id).map(String::as_str);
    }
    false
}

fn set_slot(entity: &mut OcstateEntity, slot: &str, ids: Vec<String>) {
    if ids.is_empty() { entity.slots.remove(slot); } else { entity.slots.insert(slot.into(), ids); }
}

pub fn set_slot_contents(document: &mut OcstateDocument, owner: &str, slot: &str,
    ids: &[String]) -> Result<(), OcstateOpError>
{
    let entity = document.entities.get(owner).ok_or_else(|| OcstateOpError::EntityMissing(owner.into()))?;
    let object_id = entity.object.as_deref().unwrap_or("");
    let object = document.objects.get(object_id).ok_or_else(|| OcstateOpError::ObjectMissing(object_id.into()))?;
    if !object.slots.contains_key(slot) { return Err(OcstateOpError::SlotUnknown(slot.into())); }
    let next: Vec<_> = ids.iter().filter(|id| !id.is_empty()).cloned().collect();
    let mut unique = HashSet::new();
    let parent_of = entity_parents(document);
    for id in &next {
        if !unique.insert(id.clone()) { return Err(OcstateOpError::Duplicate(id.clone())); }
        if !document.entities.contains_key(id) { return Err(OcstateOpError::EntityMissing(id.clone())); }
        if document.root.as_deref() == Some(id) { return Err(OcstateOpError::Root(id.clone())); }
        if is_inside(owner, id, &parent_of) { return Err(OcstateOpError::Cycle(id.clone())); }
    }
    for (other_id, other) in &mut document.entities {
        for (other_slot, content) in &mut other.slots {
            if other_id == owner && other_slot == slot { continue; }
            content.retain(|id| !unique.contains(id));
        }
        other.slots.retain(|_, content| !content.is_empty());
    }
    set_slot(document.entities.get_mut(owner).expect("checked owner"), slot, next);
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OcstateIssueCode { RootMissing, ObjectMissing, FaceMissing, LayoutSlotUnknown, EntitySlotUnknown,
    EntityMissing, EntityRepeated, Cycle }

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OcstateIssue { pub code: OcstateIssueCode, pub entity: Option<String>, pub name: Option<String> }

#[derive(Clone, Debug, PartialEq)]
pub struct OcstateSceneSlot { pub name: String, pub x: f64, pub y: f64, pub w: f64, pub h: f64,
    pub arrange: OcstateArrange, pub children: Vec<OcstateSceneNode> }

#[derive(Clone, Debug, PartialEq)]
pub struct OcstateSceneNode { pub id: String, pub x: f64, pub y: f64, pub w: f64, pub h: f64,
    pub rotation: f64, pub image: Option<String>, pub placeholder: bool, pub slots: Vec<OcstateSceneSlot> }

#[derive(Clone, Debug, PartialEq)]
pub struct OcstateScene { pub root: Option<OcstateSceneNode>, pub issues: Vec<OcstateIssue> }

fn finite(value: f64) -> f64 { if value.is_finite() { value } else { 0.0 } }

fn arrange_slot(slot: &mut OcstateSceneSlot) {
    if slot.arrange == OcstateArrange::Row {
        let total: f64 = slot.children.iter().map(|item| item.w).sum();
        let gap = if slot.children.len() > 1 {
            ROW_GAP_MM.min((slot.w - total) / (slot.children.len() - 1) as f64)
        } else { 0.0 };
        let mut x = ((slot.w - total - gap * slot.children.len().saturating_sub(1) as f64) / 2.0).max(0.0);
        for item in &mut slot.children { item.x = x; item.y = (slot.h - item.h) / 2.0; x += item.w + gap; }
    } else {
        for (index, item) in slot.children.iter_mut().enumerate() {
            let offset = index.min(STACK_OFFSET_LIMIT) as f64 * STACK_OFFSET_MM;
            item.x = (slot.w - item.w) / 2.0 + offset;
            item.y = (slot.h - item.h) / 2.0 - offset;
        }
    }
}

fn derive_root(document: &OcstateDocument) -> Option<String> {
    let contained: HashSet<_> = document.entities.values().flat_map(|entity| entity.slots.values())
        .flat_map(|ids| ids.iter().cloned()).collect();
    fn count(id: &str, document: &OcstateDocument, seen: &mut HashSet<String>) -> usize {
        if !seen.insert(id.to_owned()) { return 0; }
        1 + document.entities.get(id).into_iter().flat_map(|entity| entity.slots.values())
            .flatten().map(|child| count(child, document, seen)).sum::<usize>()
    }
    document.entities.keys().filter(|id| !contained.contains(*id))
        .map(|id| (id.clone(), count(id, document, &mut HashSet::new())))
        .max_by_key(|(_, size)| *size).map(|(id, _)| id)
}

pub fn build_ocstate_scene(document: &OcstateDocument) -> OcstateScene {
    let mut issues = Vec::new();
    let mut placed = HashSet::new();
    fn visit(id: &str, ancestors: &HashSet<String>, document: &OcstateDocument,
        issues: &mut Vec<OcstateIssue>, placed: &mut HashSet<String>) -> Option<OcstateSceneNode> {
        if ancestors.contains(id) {
            issues.push(OcstateIssue { code: OcstateIssueCode::Cycle, entity: Some(id.into()), name: None });
            return None;
        }
        if !placed.insert(id.to_owned()) {
            issues.push(OcstateIssue { code: OcstateIssueCode::EntityRepeated, entity: Some(id.into()), name: None });
            return None;
        }
        let Some(entity) = document.entities.get(id) else { return None; };
        let object = entity.object.as_ref().and_then(|name| document.objects.get(name));
        if object.is_none() {
            issues.push(OcstateIssue { code: OcstateIssueCode::ObjectMissing, entity: Some(id.into()),
                name: entity.object.clone().or_else(|| Some(String::new())) });
        }
        let face = object.and_then(|object| entity.face.as_ref().and_then(|name| object.faces.get(name))
            .or_else(|| if object.faces.len() == 1 { object.faces.values().next() } else { None }));
        if object.is_some() && face.is_none() {
            issues.push(OcstateIssue { code: OcstateIssueCode::FaceMissing, entity: Some(id.into()),
                name: entity.face.clone() });
        }
        let mut node = OcstateSceneNode { id: id.into(), x: 0.0, y: 0.0,
            w: face.map_or(PLACEHOLDER_SIZE_MM, |value| finite(value.w)),
            h: face.map_or(PLACEHOLDER_SIZE_MM, |value| finite(value.h)),
            rotation: entity.rotation.map_or(0.0, finite), image: face.and_then(|value| value.image.clone()),
            placeholder: face.is_none(), slots: Vec::new() };
        let (Some(object), Some(face)) = (object, face) else { return Some(node); };
        for name in entity.slots.keys() {
            if !object.slots.contains_key(name) {
                issues.push(OcstateIssue { code: OcstateIssueCode::EntitySlotUnknown,
                    entity: Some(id.into()), name: Some(name.clone()) });
            }
        }
        let mut inside = ancestors.clone();
        inside.insert(id.into());
        for (name, rect) in &face.layout {
            if !object.slots.contains_key(name) {
                issues.push(OcstateIssue { code: OcstateIssueCode::LayoutSlotUnknown,
                    entity: Some(id.into()), name: Some(name.clone()) });
                continue;
            }
            let mut slot = OcstateSceneSlot { name: name.clone(), x: finite(rect.x), y: finite(rect.y),
                w: finite(rect.w), h: finite(rect.h), arrange: rect.arrange.unwrap_or(OcstateArrange::Stack),
                children: Vec::new() };
            if let Some(children) = entity.slots.get(name) {
                for child_id in children {
                    if !document.entities.contains_key(child_id) {
                        issues.push(OcstateIssueCode::EntityMissing.into_issue(id, child_id));
                        continue;
                    }
                    if let Some(child) = visit(child_id, &inside, document, issues, placed) {
                        slot.children.push(child);
                    }
                }
            }
            arrange_slot(&mut slot);
            node.slots.push(slot);
        }
        Some(node)
    }
    let root_id = match document.root.as_ref().filter(|id| document.entities.contains_key(*id)) {
        Some(id) => Some(id.clone()),
        None => {
            issues.push(OcstateIssue { code: OcstateIssueCode::RootMissing, entity: None, name: document.root.clone() });
            derive_root(document)
        }
    };
    let root = root_id.and_then(|id| visit(&id, &HashSet::new(), document, &mut issues, &mut placed));
    OcstateScene { root, issues }
}

impl OcstateIssueCode {
    fn into_issue(self, entity: &str, name: &str) -> OcstateIssue {
        OcstateIssue { code: self, entity: Some(entity.into()), name: Some(name.into()) }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct OcObjectFace { pub w: f64, pub h: f64, pub image: String, pub layout: BTreeMap<String, OcstateLayoutSlot> }

#[derive(Clone, Debug, Default, PartialEq)]
pub struct OcObject { pub slots: Vec<String>, pub faces: BTreeMap<String, OcObjectFace> }

pub fn round_mm(value: f64) -> f64 { (value * 1000.0).round() / 1000.0 }

pub fn create_ocobject_json(object: &OcObject) -> Result<String, String> {
    for slot in &object.slots {
        if !is_ocstate_name(slot) { return Err(slot.clone()); }
    }
    let mut output = String::from("{\n  \"format\": \"ocobject\",\n  \"version\": 1,\n  \"slots\": {");
    if !object.slots.is_empty() { output.push('\n'); }
    for (index, slot) in object.slots.iter().enumerate() {
        output.push_str("    "); output.push_str(&super::source::escape_json_string(slot));
        output.push_str(": {}");
        if index + 1 != object.slots.len() { output.push(','); }
        output.push('\n');
    }
    if !object.slots.is_empty() { output.push_str("  "); }
    output.push_str("},\n  \"faces\": {");
    if !object.faces.is_empty() { output.push('\n'); }
    for (index, (name, face)) in object.faces.iter().enumerate() {
        output.push_str("    "); output.push_str(&super::source::escape_json_string(name));
        output.push_str(": {\n      \"w\": ");
        output.push_str(&super::source::format_number_js(round_mm(face.w)).map_err(|e| e.to_string())?);
        output.push_str(",\n      \"h\": ");
        output.push_str(&super::source::format_number_js(round_mm(face.h)).map_err(|e| e.to_string())?);
        output.push_str(",\n      \"image\": "); output.push_str(&super::source::escape_json_string(&face.image));
        if !face.layout.is_empty() {
            output.push_str(",\n      \"layout\": {");
            let entries: Vec<_> = face.layout.iter().collect();
            for (layout_index, (slot, rect)) in entries.iter().enumerate() {
                output.push_str(if layout_index == 0 { "\n        " } else { ",\n        " });
                output.push_str(&super::source::escape_json_string(slot));
                output.push_str(": {\"x\": ");
                for (field_index, (field, value)) in [("x", rect.x), ("y", rect.y), ("w", rect.w), ("h", rect.h)]
                    .into_iter().enumerate() {
                    if field_index > 0 { output.push_str(", \""); output.push_str(field); output.push_str("\": "); }
                    output.push_str(&super::source::format_number_js(round_mm(value)).map_err(|e| e.to_string())?);
                }
                if rect.arrange == Some(OcstateArrange::Row) { output.push_str(", \"arrange\": \"row\""); }
                output.push('}');
            }
            output.push_str("\n      }");
        }
        output.push_str("\n    }");
        if index + 1 != object.faces.len() { output.push(','); }
        output.push('\n');
    }
    if !object.faces.is_empty() { output.push_str("  "); }
    output.push_str("}\n}\n");
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> OcstateDocument {
        let mut object = OcstateObject::default();
        object.slots.insert("hand".into(), BTreeMap::new());
        object.faces.insert("front".into(), OcstateFace { w: 60.0, h: 90.0, image: None,
            layout: [("hand".into(), OcstateLayoutSlot { x: 0.0, y: 0.0, w: 30.0, h: 30.0,
                arrange: Some(OcstateArrange::Stack) })].into() });
        OcstateDocument { root: Some("table".into()), objects: [("obj".into(), object)].into(),
            entities: [("table".into(), OcstateEntity { object: Some("obj".into()), face: Some("front".into()),
                rotation: None, slots: [("hand".into(), vec!["a".into()])].into() }),
                ("a".into(), OcstateEntity { object: Some("obj".into()), face: Some("front".into()),
                    rotation: None, slots: BTreeMap::new() })].into() }
    }
    #[test]
    fn names_are_strict_and_default_has_one_lf() {
        assert!(is_ocstate_name("name_2-A"));
        assert!(!is_ocstate_name("bad.name"));
        assert!(create_default_ocstate_content().ends_with("}\n"));
        assert!(!create_default_ocstate_content().ends_with("}\n\n"));
    }
    #[test]
    fn slot_moves_strip_old_owner_and_reject_cycles() {
        let mut document = sample();
        set_slot_contents(&mut document, "table", "hand", &[]).unwrap();
        document.entities.insert("b".into(), OcstateEntity { object: Some("obj".into()), face: None,
            rotation: None, slots: BTreeMap::new() });
        set_slot_contents(&mut document, "a", "hand", &["b".into()]).unwrap();
        assert_eq!(set_slot_contents(&mut document, "b", "hand", &["a".into()]),
            Err(OcstateOpError::Cycle("a".into())));
    }
    #[test]
    fn rotation_zero_deletes_and_scene_arranges_stack() {
        let mut document = sample();
        set_rotation(&mut document, "a", 45.0).unwrap();
        set_rotation(&mut document, "a", 0.0).unwrap();
        assert_eq!(document.entities["a"].rotation, None);
        let scene = build_ocstate_scene(&document);
        let node = scene.root.unwrap();
        assert_eq!(node.slots[0].children[0].x, -15.0);
    }
    #[test]
    fn ocobject_rounds_and_emits_hidden_slots_without_layout() {
        let object = OcObject { slots: vec!["x".into(), "hidden".into()], faces: [("front".into(),
            OcObjectFace { w: 63.0004, h: 88.0, image: "front.png".into(),
                layout: [("x".into(), OcstateLayoutSlot { x: 0.0004, y: 2.0, w: 3.0, h: 4.0,
                    arrange: Some(OcstateArrange::Row) })].into() })].into() };
        let json = create_ocobject_json(&object).unwrap();
        assert!(json.contains("63"));
        assert!(json.contains("\"hidden\": {}"));
        assert!(json.contains("\"arrange\": \"row\""));
        assert!(json.ends_with("}\n"));
        assert!(crate::source::Source::from_str(&json).is_ok());
    }
}

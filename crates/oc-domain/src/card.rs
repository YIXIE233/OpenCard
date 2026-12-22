//! Card document schema, typed block defaults, inheritance provenance, and tree helpers.
use std::collections::{BTreeMap, HashSet};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CardStoredValue {
    String(String),
    Array(Vec<CardStoredValue>),
    Object(BTreeMap<String, CardStoredValue>),
}

impl From<&str> for CardStoredValue {
    fn from(value: &str) -> Self { Self::String(value.to_owned()) }
}

impl From<String> for CardStoredValue {
    fn from(value: String) -> Self { Self::String(value) }
}

pub type FieldOverrides = BTreeMap<String, super::TriField<CardStoredValue>>;
pub type BlockOverrides = BTreeMap<String, FieldOverrides>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum CardFaceKey { Front, Back }

impl CardFaceKey {
    pub fn as_str(self) -> &'static str {
        match self { Self::Front => "front", Self::Back => "back" }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum BlockKind {
    Text, Image, QrCode, Shape, Slot, SimpleContainer, FlowContainer, Custom,
}

impl BlockKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text-block", Self::Image => "image-block", Self::QrCode => "qrcode-block",
            Self::Shape => "shape-block", Self::Slot => "slot-block",
            Self::SimpleContainer => "simple-container-block", Self::FlowContainer => "flow-container-block",
            Self::Custom => "custom-block",
        }
    }
    pub fn is_container(self) -> bool { matches!(self, Self::SimpleContainer | Self::FlowContainer) }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ChildLocation {
    Simple { id: String, anchor: String, x: String, y: String },
    Flow { id: String, index: String, align: String },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LocatedBlock { pub block: CardBlock, pub location: ChildLocation }

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CardBlock {
    pub kind: BlockKind,
    pub fields: BTreeMap<String, CardStoredValue>,
    pub additional_field_definition: BTreeMap<String, AdditionalFieldDefinition>,
    pub children: Vec<LocatedBlock>,
}

impl CardBlock {
    pub fn defaults(kind: BlockKind) -> Self {
        let mut fields = base_block_defaults();
        fields.insert("type".into(), kind.as_str().into());
        let extra: &[(&str, &str)] = match kind {
            BlockKind::Text => &[("content", ""), ("fontSize", "3.5mm"), ("fontFamily", ""),
                ("fontWeight", "normal"), ("color", "#000000"), ("textAlign", "start"),
                ("verticalAlign", "top"), ("lineHeight", "150%"), ("writingMode", "horizontal-tb")],
            BlockKind::Image => &[("source", ""), ("maskSource", ""), ("maskFit", "contain"),
                ("fit", "cover"), ("outlineColor", "#000000"), ("outlineWidth", "0mm"),
                ("shadowColor", ""), ("shadowBlur", "1mm"), ("shadowOffsetX", "0.5mm"),
                ("shadowOffsetY", "0.5mm")],
            BlockKind::QrCode => &[("content", ""), ("errorCorrection", "M"), ("foreground", "#000000"),
                ("backgroundColor", "#FFFFFF"), ("quietZone", "4")],
            BlockKind::Shape => &[("shape", "rectangle"), ("fill", "#7C6CFF"), ("stroke", "#000000"),
                ("strokeWidth", "0"), ("strokeStyle", "solid"), ("strokeAlignment", "center"),
                ("strokeJoin", "miter"), ("strokeCap", "butt"), ("strokeMiterLimit", "4")],
            BlockKind::Slot => &[("slot", ""), ("arrange", "stack")],
            BlockKind::SimpleContainer => &[("packaged", "false"), ("clip", "false")],
            BlockKind::FlowContainer => &[("packaged", "false"), ("clip", "false"),
                ("direction", "lr"), ("gap", "2mm")],
            BlockKind::Custom => &[("source", "")],
        };
        for (key, value) in extra { fields.insert((*key).into(), (*value).into()); }
        Self { kind, fields, additional_field_definition: BTreeMap::new(), children: Vec::new() }
    }

    pub fn id(&self) -> &str { string_field(&self.fields, "id").unwrap_or("") }
    pub fn is_visible(&self) -> bool { string_field(&self.fields, "visible") != Some("false") }
    pub fn packaged(&self) -> bool { self.kind.is_container() && string_field(&self.fields, "packaged") == Some("true") }
}

fn base_block_defaults() -> BTreeMap<String, CardStoredValue> {
    [
        ("id", ""), ("name", ""), ("notes", ""), ("visible", "true"), ("width", "32%"),
        ("height", "18%"), ("translateX", "0mm"), ("translateY", "0mm"), ("scaleX", "1"),
        ("scaleY", "1"), ("transformAnchor", "cc"), ("zIndex", "0"), ("rotation", "0"),
        ("opacity", "1"), ("borderColor", "#000000"), ("borderWidth", "0"),
        ("borderStyle", "solid"), ("borderRadius", ""), ("background", ""),
    ].into_iter().map(|(key, value)| (key.into(), value.into())).collect()
}

fn string_field<'a>(fields: &'a BTreeMap<String, CardStoredValue>, key: &str) -> Option<&'a str> {
    match fields.get(key) { Some(CardStoredValue::String(value)) => Some(value), _ => None }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CardFace {
    pub id: String,
    pub background: String,
    pub children: Vec<LocatedBlock>,
}

impl Default for CardFace {
    fn default() -> Self { Self { id: String::new(), background: "#FFFFFF".into(), children: Vec::new() } }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CardDataTableConfiguration {
    pub blocks: BTreeMap<String, Vec<String>>,
    pub export_instance_ids: Option<Vec<String>>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct CardDocument {
    pub name: Option<String>,
    pub description: Option<String>,
    pub notes: Option<String>,
    pub id: String,
    pub version: String,
    pub width: String,
    pub height: String,
    pub bleed: Option<String>,
    pub dpi: Option<f64>,
    pub faces: BTreeMap<CardFaceKey, CardFace>,
    pub instances: Vec<CardInstanceRecord>,
    pub data_table: Option<CardDataTableConfiguration>,
}

impl Default for CardDocument {
    fn default() -> Self {
        let mut faces = BTreeMap::new();
        faces.insert(CardFaceKey::Front, CardFace::default());
        faces.insert(CardFaceKey::Back, CardFace::default());
        Self { name: None, description: None, notes: None, id: String::new(), version: "1.0.0".into(),
            width: "63".into(), height: "88".into(), bleed: None, dpi: None, faces,
            instances: Vec::new(), data_table: None }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CardInstanceRecord {
    pub id: String,
    pub name: String,
    pub amount: String,
    pub extends: Vec<String>,
    pub exclude_from_export: Option<String>,
    pub data: BlockOverrides,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FieldCategory {
    General, Size, Container, Transform, Layer, TextStyle, TextLayout, Surface,
    GraphicStyle, Data, Content, Position, CustomFields, Advanced, Uncategorized,
}

impl FieldCategory {
    pub const ALL: [Self; 15] = [Self::General, Self::Size, Self::Container, Self::Transform,
        Self::Layer, Self::TextStyle, Self::TextLayout, Self::Surface, Self::GraphicStyle,
        Self::Data, Self::Content, Self::Position, Self::CustomFields, Self::Advanced, Self::Uncategorized];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::General => "general", Self::Size => "size", Self::Container => "container",
            Self::Transform => "transform", Self::Layer => "layer", Self::TextStyle => "textStyle",
            Self::TextLayout => "textLayout", Self::Surface => "surface", Self::GraphicStyle => "graphicStyle",
            Self::Data => "data", Self::Content => "content", Self::Position => "position",
            Self::CustomFields => "customFields", Self::Advanced => "advanced", Self::Uncategorized => "uncategorized",
        }
    }

    pub fn from_str(value: &str) -> Option<Self> { Self::ALL.into_iter().find(|item| item.as_str() == value) }
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum PropertyFieldType {
    String, RichText, FilePath, ImageSource, FontFamily, CustomBlockSource, AnchorPosition,
    AlignPosition, VerticalAlignPosition, FlowDirection, Number, Boolean, Color, Object,
    Array(Box<PropertyFieldType>),
}

impl PropertyFieldType {
    pub fn additional_types() -> &'static [Self] {
        &[Self::String, Self::RichText, Self::FilePath, Self::ImageSource, Self::FontFamily,
            Self::CustomBlockSource, Self::AnchorPosition, Self::AlignPosition, Self::VerticalAlignPosition,
            Self::FlowDirection, Self::Number, Self::Boolean, Self::Color]
    }

    pub fn from_str(value: &str) -> Option<Self> {
        if let Some(base) = value.strip_suffix("[]") {
            return Some(Self::Array(Box::new(Self::from_str(base)?)));
        }
        Some(match value {
            "string" => Self::String, "richText" => Self::RichText, "filePath" => Self::FilePath,
            "imageSource" => Self::ImageSource, "fontFamily" => Self::FontFamily,
            "customBlockSource" => Self::CustomBlockSource, "anchorPosition" => Self::AnchorPosition,
            "alignPosition" => Self::AlignPosition, "verticalAlignPosition" => Self::VerticalAlignPosition,
            "flowDirection" => Self::FlowDirection, "number" => Self::Number, "boolean" => Self::Boolean,
            "color" => Self::Color, "object" => Self::Object, _ => return None,
        })
    }

    pub fn as_str(&self) -> String {
        match self {
            Self::String => "string".into(), Self::RichText => "richText".into(), Self::FilePath => "filePath".into(),
            Self::ImageSource => "imageSource".into(), Self::FontFamily => "fontFamily".into(),
            Self::CustomBlockSource => "customBlockSource".into(), Self::AnchorPosition => "anchorPosition".into(),
            Self::AlignPosition => "alignPosition".into(), Self::VerticalAlignPosition => "verticalAlignPosition".into(),
            Self::FlowDirection => "flowDirection".into(), Self::Number => "number".into(),
            Self::Boolean => "boolean".into(), Self::Color => "color".into(), Self::Object => "object".into(),
            Self::Array(item) => format!("{}[]", item.as_str()),
        }
    }

    pub fn is_object_like(&self) -> bool { matches!(self, Self::Object | Self::Array(_)) }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdditionalFieldDefinition {
    pub field_type: PropertyFieldType,
    pub title: Option<String>,
    pub category: Option<FieldCategory>,
    pub default: Option<CardStoredValue>,
    pub non_overridable: bool,
    pub editor_options: BTreeMap<String, super::json_value::JsonValue>,
}

pub fn is_valid_additional_field_key(key: &str) -> bool {
    let mut chars = key.chars();
    match chars.next() {
        Some(first) if first.is_ascii_alphabetic() || first == '_' => {},
        _ => return false,
    }
    chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
}

pub fn is_non_overridable_field(key: &str) -> bool {
    ["name", "type", "id", "additionalFieldDefinition", "children", "faces", "instances", "data", "packageId"]
        .iter().any(|reserved| reserved.eq_ignore_ascii_case(key))
}

pub fn validate_additional_field_key(
    fields: &BTreeMap<String, CardStoredValue>,
    definitions: &BTreeMap<String, AdditionalFieldDefinition>,
    reserved: &[&str],
    candidate: &str,
) -> Result<String, AdditionalFieldKeyError> {
    let key = candidate.trim();
    if key.is_empty() { return Err(AdditionalFieldKeyError::Required); }
    if !is_valid_additional_field_key(key) { return Err(AdditionalFieldKeyError::Invalid); }
    let needle = key.to_ascii_lowercase();
    if reserved.iter().any(|item| item.to_ascii_lowercase() == needle)
        || fields.keys().any(|item| item.to_ascii_lowercase() == needle)
        || definitions.keys().any(|item| item.to_ascii_lowercase() == needle)
    { return Err(AdditionalFieldKeyError::Duplicate); }
    Ok(key.to_owned())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AdditionalFieldKeyError { Required, Invalid, Duplicate, UnsupportedFieldType }

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ReadOrigin { Default, Blueprint, Instance(String) }

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WriteTarget { Blueprint, Instance(String) }

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReadAt {
    pub read_origin: ReadOrigin,
    pub write_target: WriteTarget,
    pub scope: String,
    pub span_id: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResolvedField<T> { pub value: T, pub at: ReadAt }

pub fn resolve_instance_layers<'a>(instances: &'a [CardInstanceRecord], root: &'a CardInstanceRecord)
    -> Vec<&'a CardInstanceRecord>
{
    fn visit<'a>(items: &'a [CardInstanceRecord], current: &'a CardInstanceRecord,
        visited: &mut HashSet<String>, output: &mut Vec<&'a CardInstanceRecord>) {
        if !visited.insert(current.id.clone()) { return; }
        for parent_id in &current.extends {
            if !visited.contains(parent_id) {
                if let Some(parent) = items.iter().find(|item| item.id == *parent_id) {
                    visit(items, parent, visited, output);
                }
            }
        }
        output.push(current);
    }
    let mut output = Vec::new();
    visit(instances, root, &mut HashSet::new(), &mut output);
    output
}

pub fn resolve_field(
    default: CardStoredValue,
    blueprint: Option<CardStoredValue>,
    block_id: &str,
    field_key: &str,
    layers: &[&CardInstanceRecord],
    scope: impl Into<String>,
) -> ResolvedField<CardStoredValue> {
    let default_value = default;
    let (mut value, mut origin) = blueprint.map_or((default_value.clone(), ReadOrigin::Default),
        |value| (value, ReadOrigin::Blueprint));
    if is_non_overridable_field(field_key) {
        return ResolvedField { value, at: ReadAt { read_origin: origin, write_target: WriteTarget::Blueprint,
            scope: scope.into(), span_id: None } };
    }
    for layer in layers {
        match layer.data.get(block_id).and_then(|fields| fields.get(field_key)) {
            Some(super::TriField::Present(next)) => {
                value = next.clone();
                origin = ReadOrigin::Instance(layer.id.clone());
            }
            Some(super::TriField::ExplicitNull) => {
                value = default_value.clone();
                origin = ReadOrigin::Default;
            }
            Some(super::TriField::Absent) | None => {},
        }
    }
    let write_target = layers.last().map_or(WriteTarget::Blueprint,
        |last| WriteTarget::Instance(last.id.clone()));
    ResolvedField { value, at: ReadAt { read_origin: origin, write_target, scope: scope.into(), span_id: None } }
}

pub fn visit_block_tree<F>(root: &CardBlock, depth: usize, location: Option<&ChildLocation>, visit: &mut F)
where F: FnMut(&CardBlock, usize, Option<&ChildLocation>) {
    visit(root, depth, location);
    if root.kind.is_container() {
        for child in &root.children { visit_block_tree(&child.block, depth + 1, Some(&child.location), visit); }
    }
}

pub fn reindex_flow_children(block: &mut CardBlock) {
    if block.kind != BlockKind::FlowContainer { return; }
    for (index, child) in block.children.iter_mut().enumerate() {
        if let ChildLocation::Flow { index: location_index, .. } = &mut child.location {
            *location_index = index.to_string();
        }
    }
}

pub fn remove_child(container: &mut CardBlock, child_id: &str) -> Option<CardBlock> {
    let index = container.children.iter().position(|child| child.block.id() == child_id)?;
    let child = container.children.remove(index);
    reindex_flow_children(container);
    Some(child.block)
}

pub fn create_slot_namer(document: Option<&CardDocument>) -> impl FnMut() -> String {
    let mut used = HashSet::new();
    if let Some(document) = document {
        for face in document.faces.values() {
            for child in &face.children {
                visit_block_tree(&child.block, 0, Some(&child.location), &mut |block, _, _| {
                    if block.kind == BlockKind::Slot {
                        if let Some(slot) = string_field(&block.fields, "slot") { used.insert(slot.to_owned()); }
                    }
                });
            }
        }
    }
    move || {
        let mut index = 1;
        loop {
            let name = format!("slot-{index}");
            if used.insert(name.clone()) { return name; }
            index += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn instance(id: &str, extends: &[&str]) -> CardInstanceRecord {
        CardInstanceRecord { id: id.into(), name: id.into(), amount: "1".into(),
            extends: extends.iter().map(|value| (*value).into()).collect(),
            exclude_from_export: None, data: BTreeMap::new() }
    }
    #[test]
    fn all_block_kinds_have_exact_base_and_specific_defaults() {
        let text = CardBlock::defaults(BlockKind::Text);
        assert_eq!(string_field(&text.fields, "width"), Some("32%"));
        assert_eq!(string_field(&text.fields, "fontSize"), Some("3.5mm"));
        let image = CardBlock::defaults(BlockKind::Image);
        assert_eq!(string_field(&image.fields, "shadowOffsetY"), Some("0.5mm"));
        let qr = CardBlock::defaults(BlockKind::QrCode);
        assert_eq!(string_field(&qr.fields, "backgroundColor"), Some("#FFFFFF"));
        assert_eq!(string_field(&CardBlock::defaults(BlockKind::Shape).fields, "fill"), Some("#7C6CFF"));
        assert_eq!(string_field(&CardBlock::defaults(BlockKind::Slot).fields, "arrange"), Some("stack"));
        assert_eq!(string_field(&CardBlock::defaults(BlockKind::FlowContainer).fields, "gap"), Some("2mm"));
        assert_eq!(string_field(&CardBlock::defaults(BlockKind::Custom).fields, "source"), Some(""));
    }
    #[test]
    fn inheritance_is_postorder_and_null_resets_to_default() {
        let mut root = instance("root", &[]);
        let mut child = instance("child", &["root"]);
        let mut grand = instance("grand", &["child"]);
        root.data.entry("b".into()).or_default().insert("color".into(),
            super::super::TriField::Present("red".into()));
        child.data.entry("b".into()).or_default().insert("color".into(),
            super::super::TriField::ExplicitNull);
        grand.data.entry("b".into()).or_default().insert("name".into(),
            super::super::TriField::Present("not allowed".into()));
        let items = vec![root.clone(), child.clone(), grand.clone()];
        let layers = resolve_instance_layers(&items, &grand);
        assert_eq!(layers.iter().map(|item| item.id.as_str()).collect::<Vec<_>>(), ["root", "child", "grand"]);
        let color = resolve_field("black".into(), None, "b", "color", &layers, "card");
        assert_eq!(color.value, "black".into());
        assert_eq!(color.at.read_origin, ReadOrigin::Default);
    }
    #[test]
    fn name_is_not_overridable_and_field_keys_are_case_insensitive() {
        let root = instance("a", &[]);
        let mut child = instance("b", &["a"]);
        child.data.entry("x".into()).or_default().insert("name".into(),
            super::super::TriField::Present("changed".into()));
        let layers = [&root, &child];
        assert_eq!(resolve_field("title".into(), None, "x", "name", &layers, "card").value,
            "title".into());
        let fields = BTreeMap::new();
        let defs = BTreeMap::new();
        assert_eq!(validate_additional_field_key(&fields, &defs, &["Name"], "name"),
            Err(AdditionalFieldKeyError::Duplicate));
        assert_eq!(validate_additional_field_key(&fields, &defs, &[], "field_2").unwrap(), "field_2");
    }
    #[test]
    fn flow_remove_reindexes_and_slot_names_use_smallest_free_id() {
        let mut flow = CardBlock::defaults(BlockKind::FlowContainer);
        for n in 0..3 {
            let mut child = CardBlock::defaults(BlockKind::Text);
            child.fields.insert("id".into(), format!("b{n}").into());
            flow.children.push(LocatedBlock { block: child,
                location: ChildLocation::Flow { id: format!("l{n}"), index: n.to_string(), align: "start".into() } });
        }
        remove_child(&mut flow, "b1");
        assert!(matches!(&flow.children[1].location, ChildLocation::Flow { index, .. } if index == "1"));
        let mut doc = CardDocument::default();
        let mut slot = CardBlock::defaults(BlockKind::Slot);
        slot.fields.insert("slot".into(), "slot-2".into());
        doc.faces.get_mut(&CardFaceKey::Front).unwrap().children.push(LocatedBlock { block: slot,
            location: ChildLocation::Simple { id: "l".into(), anchor: "lt".into(), x: "0".into(), y: "0".into() } });
        let mut allocate = create_slot_namer(Some(&doc));
        assert_eq!(allocate(), "slot-1");
        assert_eq!(allocate(), "slot-3");
    }
}

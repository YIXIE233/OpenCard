//! Card property schema, dynamic additional fields, and schema defaults.
use std::collections::BTreeMap;

use crate::card::{FieldCategory, PropertyFieldType};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PropertyDefinition {
    pub field_type: PropertyFieldType,
    pub category: FieldCategory,
    pub non_overridable: bool,
}

pub const PROPERTY_EDITOR_CATEGORIES: [FieldCategory; 15] = FieldCategory::ALL;

fn add(
    schema: &mut BTreeMap<String, PropertyDefinition>,
    keys: &[&str],
    field_type: &str,
    category: FieldCategory,
    non_overridable: bool,
) {
    let field_type = PropertyFieldType::from_str(field_type).expect("built-in field type");
    for key in keys {
        schema.insert(
            (*key).into(),
            PropertyDefinition {
                field_type: field_type.clone(),
                category,
                non_overridable,
            },
        );
    }
}

fn common_block_schema(schema: &mut BTreeMap<String, PropertyDefinition>) {
    add(
        schema,
        &["name", "notes"],
        "string",
        FieldCategory::General,
        false,
    );
    add(
        schema,
        &["width", "height"],
        "string",
        FieldCategory::Size,
        false,
    );
    add(
        schema,
        &["transformAnchor"],
        "anchorPosition",
        FieldCategory::Transform,
        false,
    );
    add(
        schema,
        &["translateX", "translateY"],
        "string",
        FieldCategory::Transform,
        false,
    );
    add(
        schema,
        &["rotation", "scaleX", "scaleY"],
        "number",
        FieldCategory::Transform,
        false,
    );
    add(schema, &["visible"], "boolean", FieldCategory::Layer, false);
    add(
        schema,
        &["zIndex", "opacity"],
        "number",
        FieldCategory::Layer,
        false,
    );
    add(
        schema,
        &["background", "borderColor"],
        "color",
        FieldCategory::Surface,
        false,
    );
    add(
        schema,
        &["borderWidth"],
        "number",
        FieldCategory::Surface,
        false,
    );
    add(
        schema,
        &["borderStyle", "borderRadius"],
        "string",
        FieldCategory::Surface,
        false,
    );
    add(
        schema,
        &["id", "type"],
        "string",
        FieldCategory::Advanced,
        true,
    );
    add(
        schema,
        &["additionalFieldDefinition"],
        "object",
        FieldCategory::Data,
        true,
    );
}

pub fn type_property_schema(type_name: &str) -> BTreeMap<String, PropertyDefinition> {
    let mut schema = BTreeMap::new();
    if type_name == "card-document" {
        add(
            &mut schema,
            &["name", "description", "notes", "version"],
            "string",
            FieldCategory::General,
            false,
        );
        add(
            &mut schema,
            &["width", "height", "bleed", "dpi"],
            "number",
            FieldCategory::Size,
            false,
        );
        add(
            &mut schema,
            &["id", "type"],
            "string",
            FieldCategory::Advanced,
            true,
        );
        add(&mut schema, &["faces"], "object", FieldCategory::Data, true);
        add(
            &mut schema,
            &["dataTable"],
            "object",
            FieldCategory::Data,
            false,
        );
        add(
            &mut schema,
            &["instances"],
            "object[]",
            FieldCategory::Data,
            true,
        );
        return schema;
    }
    if type_name == "card-face" {
        add(
            &mut schema,
            &["type", "id"],
            "string",
            FieldCategory::Advanced,
            true,
        );
        add(
            &mut schema,
            &["background"],
            "color",
            FieldCategory::Surface,
            false,
        );
        add(
            &mut schema,
            &["children"],
            "object[]",
            FieldCategory::Data,
            true,
        );
        return schema;
    }
    if type_name == "card-instance" {
        add(
            &mut schema,
            &["name", "amount", "excludeFromExport"],
            "string",
            FieldCategory::General,
            false,
        );
        add(
            &mut schema,
            &["id", "type"],
            "string",
            FieldCategory::Advanced,
            true,
        );
        add(
            &mut schema,
            &["extends"],
            "string[]",
            FieldCategory::Data,
            false,
        );
        add(&mut schema, &["data"], "object", FieldCategory::Data, true);
        return schema;
    }
    if type_name == "custom-block" {
        add(
            &mut schema,
            &["name"],
            "string",
            FieldCategory::General,
            false,
        );
        add(
            &mut schema,
            &["source"],
            "customBlockSource",
            FieldCategory::Data,
            false,
        );
        add(
            &mut schema,
            &["id", "type"],
            "string",
            FieldCategory::Advanced,
            true,
        );
        add(
            &mut schema,
            &["additionalFieldDefinition"],
            "object",
            FieldCategory::Data,
            false,
        );
        return schema;
    }
    if type_name == "simple-container-location" || type_name == "flow-container-location" {
        add(
            &mut schema,
            &["id", "type"],
            "string",
            FieldCategory::Advanced,
            true,
        );
        if type_name == "simple-container-location" {
            add(
                &mut schema,
                &["anchor"],
                "anchorPosition",
                FieldCategory::Position,
                true,
            );
            add(
                &mut schema,
                &["x", "y"],
                "string",
                FieldCategory::Position,
                false,
            );
        } else {
            add(
                &mut schema,
                &["index"],
                "number",
                FieldCategory::Position,
                true,
            );
            add(
                &mut schema,
                &["align"],
                "alignPosition",
                FieldCategory::Position,
                false,
            );
        }
        return schema;
    }
    common_block_schema(&mut schema);
    match type_name {
        "text-block" => {
            add(
                &mut schema,
                &["content"],
                "richText",
                FieldCategory::Content,
                false,
            );
            add(
                &mut schema,
                &["fontFamily"],
                "fontFamily",
                FieldCategory::TextStyle,
                false,
            );
            add(
                &mut schema,
                &["fontSize", "fontWeight"],
                "string",
                FieldCategory::TextStyle,
                false,
            );
            add(
                &mut schema,
                &["color"],
                "color",
                FieldCategory::TextStyle,
                false,
            );
            add(
                &mut schema,
                &["lineHeight"],
                "string",
                FieldCategory::TextLayout,
                false,
            );
            add(
                &mut schema,
                &["textAlign"],
                "alignPosition",
                FieldCategory::TextLayout,
                false,
            );
            add(
                &mut schema,
                &["verticalAlign"],
                "verticalAlignPosition",
                FieldCategory::TextLayout,
                false,
            );
            add(
                &mut schema,
                &["writingMode"],
                "string",
                FieldCategory::TextLayout,
                false,
            );
        }
        "image-block" => {
            add(
                &mut schema,
                &["source", "maskSource"],
                "imageSource",
                FieldCategory::Content,
                false,
            );
            add(
                &mut schema,
                &["fit", "maskFit"],
                "string",
                FieldCategory::Content,
                false,
            );
            add(
                &mut schema,
                &["outlineColor", "shadowColor"],
                "color",
                FieldCategory::GraphicStyle,
                false,
            );
            add(
                &mut schema,
                &[
                    "outlineWidth",
                    "shadowBlur",
                    "shadowOffsetX",
                    "shadowOffsetY",
                ],
                "string",
                FieldCategory::GraphicStyle,
                false,
            );
        }
        "qrcode-block" => {
            add(
                &mut schema,
                &["content", "errorCorrection"],
                "string",
                FieldCategory::Content,
                false,
            );
            add(
                &mut schema,
                &["quietZone"],
                "number",
                FieldCategory::Content,
                false,
            );
            add(
                &mut schema,
                &["foreground", "backgroundColor"],
                "color",
                FieldCategory::GraphicStyle,
                false,
            );
        }
        "shape-block" => {
            add(
                &mut schema,
                &["shape"],
                "string",
                FieldCategory::Content,
                false,
            );
            add(
                &mut schema,
                &["fill", "stroke"],
                "color",
                FieldCategory::GraphicStyle,
                false,
            );
            add(
                &mut schema,
                &["strokeWidth", "strokeMiterLimit"],
                "number",
                FieldCategory::GraphicStyle,
                false,
            );
            add(
                &mut schema,
                &["strokeStyle", "strokeAlignment", "strokeJoin", "strokeCap"],
                "string",
                FieldCategory::GraphicStyle,
                false,
            );
        }
        "slot-block" => {
            add(
                &mut schema,
                &["slot"],
                "string",
                FieldCategory::Content,
                false,
            );
            add(
                &mut schema,
                &["arrange"],
                "string",
                FieldCategory::Content,
                false,
            );
        }
        "simple-container-block" | "flow-container-block" => {
            add(
                &mut schema,
                &["packaged"],
                "boolean",
                FieldCategory::Data,
                false,
            );
            add(
                &mut schema,
                &["clip"],
                "boolean",
                FieldCategory::Container,
                false,
            );
            add(
                &mut schema,
                &["children"],
                "object[]",
                FieldCategory::Data,
                true,
            );
            if type_name == "flow-container-block" {
                add(
                    &mut schema,
                    &["direction"],
                    "flowDirection",
                    FieldCategory::Container,
                    false,
                );
                add(
                    &mut schema,
                    &["gap"],
                    "string",
                    FieldCategory::Container,
                    false,
                );
            }
        }
        _ => return BTreeMap::new(),
    }
    schema
}


use super::common::*;
use crate::json_value::JsonValue as J;
use crate::project::*;

fn parse_crop(value: &J) -> Option<IconCrop> {
    let component = |key| {
        number(field(value, key)?)
            .filter(|n| n.fract() == 0.0 && *n >= 0.0 && *n <= u32::MAX as f64)
            .map(|n| n as u32)
    };
    let crop = IconCrop {
        x: component("x")?,
        y: component("y")?,
        w: component("w")?,
        h: component("h")?,
    };
    (crop.w > 0 && crop.h > 0).then_some(crop)
}

pub fn parse_icon_set_manifest_json(key: &str, text_value: &str) -> Option<ProjectIconSeries> {
    let value = parse_json(text_value).ok()?;
    let name = text(&value, "name")?;
    if name.trim().is_empty() || !is_key_slug(key) {
        return None;
    }
    let icons = array(&value, "icons")
        .unwrap_or(&[])
        .iter()
        .filter_map(|entry| {
            let rel = text(entry, "source")?;
            if rel.contains('\\')
                || rel.split('/').any(|part| {
                    part.is_empty() || part == "." || part == ".." || part.contains('#')
                })
            {
                return None;
            }
            let icon_key = text(entry, "key")?.to_owned();
            let name = text(entry, "name")?.to_owned();
            let source = rel.to_owned();
            let tint = text(entry, "tint")
                .and_then(IconTint::from_str)
                .unwrap_or_default();
            let pixelated = match field(entry, "pixelated") {
                None => None,
                Some(value) => Some(boolean(value)?),
            };
            let crop = if is_vector_icon_source(rel) {
                None
            } else {
                match field(entry, "crop") {
                    Some(value) => Some(parse_crop(value)?),
                    None => None,
                }
            };
            normalize_project_icon(&ProjectIcon {
                icon_key,
                name,
                source,
                tint,
                pixelated,
                crop,
            })
        })
        .collect::<Vec<_>>();
    normalize_icon_set_manifest(key, name, &icons)
}

pub fn serialize_icon_set_manifest_json(series: &ProjectIconSeries) -> Result<String, String> {
    let prefix = format!("{}/", project_icon_set_directory(&series.key));
    let icons = series
        .icons
        .iter()
        .map(|icon| {
            let source = icon_source_within_set(&series.key, &icon.source)
                .ok_or_else(|| format!("Icon file is outside its set folder: {}", icon.source))?;
            let mut fields = vec![
                ("key", string_value(icon.icon_key.clone())),
                ("name", string_value(icon.name.clone())),
                ("source", string_value(source.clone())),
            ];
            if is_vector_icon_source(&source) {
                fields.push(("tint", string_value(icon.tint.as_str())));
            }
            if let Some(true) = icon.pixelated {
                fields.push(("pixelated", J::Bool(true)));
            }
            if let Some(crop) = icon.crop {
                fields.push((
                    "crop",
                    obj(vec![
                        ("x", number_value(crop.x)),
                        ("y", number_value(crop.y)),
                        ("w", number_value(crop.w)),
                        ("h", number_value(crop.h)),
                    ]),
                ));
            }
            Ok(obj(fields))
        })
        .collect::<Result<Vec<_>, String>>()?;
    let _ = prefix;
    Ok(pretty(&obj(vec![
        ("name", string_value(series.name.trim())),
        ("icons", J::Array(icons)),
    ])))
}


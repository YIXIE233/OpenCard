use super::common::*;
use crate::json_value::JsonValue as J;
use crate::project::*;

fn parse_font(value: &J) -> Option<ProjectFont> {
    let key = text(value, "key")?.to_owned();
    let name = text(value, "name")?.to_owned();
    let files = field(value, "files")?;
    if object(files).is_none() {
        return None;
    }
    let mut slots: [Option<FontSlotFiles>; 3] = Default::default();
    for weight in FontWeight::ALL {
        let key = weight.as_str();
        let Some(slot) = field(files, key).and_then(object) else {
            continue;
        };
        let upright = slot
            .iter()
            .find(|(k, _)| k == "upright")
            .and_then(|(_, v)| string(v))
            .map(str::to_owned);
        let italic = slot
            .iter()
            .find(|(k, _)| k == "italic")
            .and_then(|(_, v)| string(v))
            .map(str::to_owned);
        slots[weight as usize] = Some(FontSlotFiles { upright, italic });
    }
    normalize_project_font(&ProjectFont {
        key,
        name,
        files: slots,
    })
}

fn parse_range(value: &J) -> Option<(i64, i64)> {
    let start = number(field(value, "start")?)?;
    let end = number(field(value, "end")?)?;
    if start.fract() != 0.0 || end.fract() != 0.0 {
        return None;
    }
    Some((start as i64, end as i64))
}

fn parse_composition(value: &J) -> Option<ProjectFontComposition> {
    let key = text(value, "key")?.to_owned();
    let name = text(value, "name")?.to_owned();
    let members = match field(value, "members") {
        None => Vec::new(),
        Some(value) => array_from(value)?
            .iter()
            .filter_map(|member| {
                let font_key = text(member, "fontKey")?.to_owned();
                let ranges = match field(member, "ranges") {
                    None => None,
                    Some(value) => Some(normalize_unicode_ranges(
                        array_from(value)?
                            .iter()
                            .map(parse_range)
                            .collect::<Option<Vec<_>>>()?
                            .as_slice(),
                    )?),
                };
                Some(FontCompositionMember { font_key, ranges })
            })
            .collect(),
    };
    normalize_project_font_composition(&ProjectFontComposition { key, name, members })
}

fn array_from(value: &J) -> Option<&[J]> {
    value.array()
}

pub fn parse_font_registry_json(text_value: &str) -> Option<FontRegistryDocument> {
    let value = parse_json(text_value).ok()?;
    if object(&value).is_none() {
        return None;
    }
    let families = match field(&value, "families") {
        None => Vec::new(),
        Some(items) => array_from(items)?.iter().filter_map(parse_font).collect(),
    };
    let compositions = match field(&value, "compositions") {
        None => Vec::new(),
        Some(items) => array_from(items)?
            .iter()
            .filter_map(parse_composition)
            .collect(),
    };
    Some(normalize_font_registry(&families, &compositions))
}

fn font_json(font: &ProjectFont) -> J {
    let weights = FontWeight::ALL
        .into_iter()
        .filter_map(|weight| {
            font.slot(weight).map(|slot| {
                let mut entries = Vec::new();
                if let Some(value) = slot.upright.as_ref() {
                    entries.push(("upright", string_value(value.clone())));
                }
                if let Some(value) = slot.italic.as_ref() {
                    entries.push(("italic", string_value(value.clone())));
                }
                (weight.as_str(), obj(entries))
            })
        })
        .collect::<Vec<_>>();
    obj(vec![
        ("key", string_value(font.key.clone())),
        ("name", string_value(font.name.clone())),
        ("files", obj(weights)),
    ])
}

fn composition_json(comp: &ProjectFontComposition) -> J {
    let members = comp.members.iter().map(|member| {
        let mut fields = vec![("fontKey", string_value(member.font_key.clone()))];
        if let Some(ranges) = &member.ranges {
            fields.push((
                "ranges",
                arr(ranges.iter().map(|range| {
                    obj(vec![
                        ("start", number_value(range.start)),
                        ("end", number_value(range.end)),
                    ])
                })),
            ));
        }
        obj(fields)
    });
    obj(vec![
        ("key", string_value(comp.key.clone())),
        ("name", string_value(comp.name.clone())),
        ("members", arr(members)),
    ])
}

pub fn serialize_font_registry_json(
    registry: &FontRegistryDocument,
) -> Result<String, &'static str> {
    let normalized = normalize_font_registry(&registry.families, &registry.compositions);
    let mut fields = Vec::new();
    if !normalized.families.is_empty() {
        fields.push(("families", arr(normalized.families.iter().map(font_json))));
    }
    if !normalized.compositions.is_empty() {
        fields.push((
            "compositions",
            arr(normalized.compositions.iter().map(composition_json)),
        ));
    }
    Ok(pretty(&obj(fields)))
}


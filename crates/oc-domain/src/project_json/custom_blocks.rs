use super::common::*;
use crate::json_value::JsonValue as J;
use crate::project::*;

fn parse_custom_entry(value: &J) -> Option<CustomBlockEntry> {
    normalize_custom_block_entry(&CustomBlockEntry {
        key: text(value, "key")?.to_owned(),
        source: text(value, "source")?.to_owned(),
    })
}

fn parse_collection(value: &J) -> Option<CustomBlockCollection> {
    let blocks = array(value, "blocks")?
        .iter()
        .filter_map(parse_custom_entry)
        .collect();
    normalize_custom_block_collection(&CustomBlockCollection {
        key: text(value, "key")?.to_owned(),
        name: text(value, "name")?.to_owned(),
        blocks,
    })
}

pub fn parse_custom_block_registry_json(text_value: &str) -> Option<Vec<CustomBlockCollection>> {
    let value = parse_json(text_value).ok()?;
    if object(&value).is_none() {
        return None;
    }
    let Some(collections) = field(&value, "collections").and_then(J::array) else {
        return Some(Vec::new());
    };
    let collections = collections
        .iter()
        .filter_map(parse_collection)
        .collect::<Vec<_>>();
    Some(normalize_custom_block_registry(&collections))
}

pub fn serialize_custom_block_registry_json(collections: &[CustomBlockCollection]) -> String {
    let normalized = normalize_custom_block_registry(collections);
    let entries = normalized.iter().map(|collection| {
        obj(vec![
            ("key", string_value(collection.key.clone())),
            ("name", string_value(collection.name.clone())),
            (
                "blocks",
                arr(collection.blocks.iter().map(|block| {
                    obj(vec![
                        ("key", string_value(block.key.clone())),
                        ("source", string_value(block.source.clone())),
                    ])
                })),
            ),
        ])
    });
    pretty(&obj(if normalized.is_empty() {
        Vec::new()
    } else {
        vec![("collections", arr(entries))]
    }))
}


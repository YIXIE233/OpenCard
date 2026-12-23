use super::*;
use crate::{ReadTicket, Session};
use card_workbook::*;
use oc_domain::card::{
    BlockKind, CardBlock, CardStoredValue as Stored, ReadOrigin, WriteTarget,
    is_non_overridable_field,
};
use oc_domain::source::{NodeId, Source};
use serde_json::Value;
use std::collections::HashSet;

pub(super) fn err(message: impl std::fmt::Display) -> OcError {
    OcError {
        code: "oc-workspace/grid",
        message: message.to_string(),
    }
}

#[derive(Clone)]
pub(super) struct Block {
    pub node: NodeId,
    pub face: String,
    pub defaults: BTreeMap<String, Stored>,
}

/// Borrowed index for one committed source. No second writable document.
pub struct CardIndex<'a> {
    pub(super) src: &'a Source,
    pub(super) scope: &'a str,
    pub(super) blocks: BTreeMap<String, Block>,
    order: Vec<String>,
    pub(super) cards: BTreeMap<String, NodeId>,
    pub(super) ids: Vec<String>,
}

pub(super) fn child(s: &Source, n: NodeId, k: &str) -> Option<NodeId> {
    s.child(n, k).ok().flatten()
}
pub(super) fn text<'a>(s: &'a Source, n: NodeId, k: &str) -> Option<&'a str> {
    s.string_value(child(s, n, k)?)
}
fn array<'a>(s: &'a Source, n: NodeId, k: &str) -> &'a [NodeId] {
    child(s, n, k)
        .and_then(|id| s.node(id).ok()?.as_array())
        .unwrap_or_default()
}
pub(super) fn value(s: &Source, n: NodeId) -> Option<Value> {
    serde_json::from_slice(s.text_of(n).ok()?).ok()
}
pub(super) fn dependency(card: &str, b: &str, k: &str) -> String {
    format!("{card:?}/{b:?}/{k:?}")
}

impl<'a> CardIndex<'a> {
    pub fn new(session: &'a Session) -> Result<Self, OcError> {
        Self::build(session.source(), &session.target.path)
    }
    pub(super) fn build(src: &'a Source, scope: &'a str) -> Result<Self, OcError> {
        let mut index = Self {
            src,
            scope,
            blocks: BTreeMap::new(),
            order: vec![],
            cards: BTreeMap::new(),
            ids: vec![],
        };
        for &n in array(src, src.root(), "instances") {
            let id = text(src, n, "id").ok_or_else(|| err("instance id missing"))?;
            if id == BLUEPRINT_CARD_ID || index.cards.insert(id.into(), n).is_some() {
                return Err(err("duplicate instance id"));
            }
            index.ids.push(id.into());
        }
        if let Some(faces) = child(src, src.root(), "faces") {
            for face in ["front", "back"] {
                if let Some(n) = child(src, faces, face) {
                    index.visit(n, face)?
                }
            }
        }
        Ok(index)
    }
    fn visit(&mut self, n: NodeId, face: &str) -> Result<(), OcError> {
        let s = self.src;
        for &item in array(s, n, "children") {
            let Some(node) = child(s, item, "block") else {
                continue;
            };
            let id = text(s, node, "id")
                .ok_or_else(|| err("block id missing"))?
                .to_owned();
            let kind = [
                BlockKind::Text,
                BlockKind::Image,
                BlockKind::QrCode,
                BlockKind::Shape,
                BlockKind::Slot,
                BlockKind::SimpleContainer,
                BlockKind::FlowContainer,
                BlockKind::Custom,
            ]
            .into_iter()
            .find(|k| Some(k.as_str()) == text(s, node, "type"))
            .unwrap_or(BlockKind::Custom);
            let block = Block {
                node,
                face: face.into(),
                defaults: CardBlock::defaults(kind).fields,
            };
            if self.blocks.insert(id.clone(), block).is_some() {
                return Err(err("duplicate block id"));
            }
            self.order.push(id);
            if text(s, node, "packaged") != Some("true") {
                self.visit(node, face)?
            }
        }
        Ok(())
    }

    pub(super) fn layers(&self, id: &str) -> Vec<String> {
        let mut seen = HashSet::new();
        let mut stack = vec![(id.to_owned(), false)];
        let mut layers = vec![];
        while let Some((key, done)) = stack.pop() {
            if done {
                layers.push(key);
                continue;
            }
            if !seen.insert(key.clone()) {
                continue;
            }
            stack.push((key.clone(), true));
            if let Some(&n) = self.cards.get(&key) {
                for &parent in array(self.src, n, "extends").iter().rev() {
                    if let Some(name) = self.src.string_value(parent) {
                        stack.push((name.into(), false))
                    }
                }
            }
        }
        layers
    }

    pub(super) fn readonly(&self, block: &str, k: &str) -> bool {
        let extra = child(
            self.src,
            self.blocks[block].node,
            "additionalFieldDefinition",
        )
        .and_then(|id| child(self.src, id, k))
        .and_then(|id| child(self.src, id, "nonOverridable"));
        is_non_overridable_field(k)
            || extra.and_then(|n| value(self.src, n)) == Some(Value::Bool(true))
    }

    pub fn cell_metadata(&self, block: &str, field: &str) -> Result<CellMetadata, OcError> {
        let node = self
            .blocks
            .get(block)
            .ok_or_else(|| err("unknown block"))?
            .node;
        let extra = child(self.src, node, "additionalFieldDefinition")
            .and_then(|fields| child(self.src, fields, field))
            .and_then(|id| value(self.src, id))
            .unwrap_or_default();
        let schema = oc_domain::card_schema::type_property_schema(
            text(self.src, node, "type").unwrap_or_default(),
        );
        let field_type = extra["fieldType"]
            .as_str()
            .and_then(oc_domain::card::PropertyFieldType::from_str)
            .or_else(|| schema.get(field).map(|f| f.field_type.clone()))
            .unwrap_or(oc_domain::card::PropertyFieldType::String)
            .as_str();
        let options = extra["options"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect();
        let definition = CardFieldDefinition {
            field_type: field_type.clone(),
            options,
        };
        let enum_options = validation_values(&definition);
        let control_type = match field_type.as_str() {
            "boolean" => "boolean",
            _ if !enum_options.is_empty() => "select",
            "string" if extra["multiline"] == true => "multiline",
            name => name,
        }
        .to_owned();
        let nullable = extra["nullable"]
            .as_bool()
            .unwrap_or_else(|| extra.get("defaultValue").is_some_and(Value::is_null));
        Ok(CellMetadata {
            control_type,
            field_type,
            enum_options,
            nullable,
        })
    }

    pub fn project(
        &self,
        card: &str,
        b: &str,
        k: &str,
        ticket: &mut ReadTicket,
    ) -> Result<CellProjection, OcError> {
        let block = self.blocks.get(b).ok_or_else(|| err("unknown block"))?;
        let instance = card != BLUEPRINT_CARD_ID;
        if instance && !self.cards.contains_key(card) {
            return Err(err("unknown instance"));
        }
        let readonly = instance && self.readonly(b, k);
        let s = self.src;
        let mut node = child(s, block.node, k);
        let mut origin = if node.is_some() {
            ReadOrigin::Blueprint
        } else {
            ReadOrigin::Default
        };
        let mut inherited_from = None;
        let mut own = !instance;
        let mut reads = vec![dependency(BLUEPRINT_CARD_ID, b, k)];
        if instance && !readonly {
            for layer in self.layers(card) {
                reads.push(dependency(&layer, "", "extends"));
                reads.push(dependency(&layer, b, k));
                let Some(&n) = self.cards.get(&layer) else {
                    continue;
                };
                let Some(v) = child(s, n, "data")
                    .and_then(|data| child(s, data, b))
                    .and_then(|obj| child(s, obj, k))
                else {
                    continue;
                };
                node = Some(v);
                origin = ReadOrigin::Instance(layer.clone());
                if layer == card {
                    own = true;
                    inherited_from = None
                } else {
                    inherited_from = Some(layer)
                }
            }
        }
        let val = value_or_default(s, node, block, k, &mut origin);
        let at = ReadAt {
            read_origin: origin,
            write_target: if !instance || readonly {
                WriteTarget::Blueprint
            } else {
                WriteTarget::Instance(card.into())
            },
            scope: self.scope.into(),
            span_id: node.map(|id| id.0),
        };
        for key in reads {
            ticket.field(key, at.clone())
        }
        let state = if readonly {
            CellProjectionState::Readonly
        } else if own {
            CellProjectionState::Overridden
        } else {
            CellProjectionState::Inherited
        };
        Ok(CellProjection {
            value: val,
            at,
            state,
            inherited_from,
        })
    }

    pub fn grid(
        &self,
        selection: &BTreeMap<String, Vec<String>>,
        width: f64,
    ) -> TransposedGridModel {
        let mut rows = vec![];
        for face in ["front", "back"] {
            rows.push(GridRow {
                kind: GridRowKind::FaceHeader {
                    face_id: face.into(),
                },
                height: FACE_HEADER_HEIGHT,
            });
            for b in &self.order {
                if self.blocks[b].face != face {
                    continue;
                }
                let Some(keys) = selection.get(b) else {
                    continue;
                };
                rows.push(GridRow {
                    kind: GridRowKind::BlockHeader {
                        face_id: face.into(),
                        block_id: b.clone(),
                    },
                    height: BLOCK_HEADER_HEIGHT,
                });
                for k in keys {
                    rows.push(GridRow {
                        kind: GridRowKind::Field {
                            face_id: face.into(),
                            block_id: b.clone(),
                            field_key: k.clone(),
                            multiline: matches!(k.as_str(), "content" | "notes")
                                || self
                                    .cell_metadata(b, k)
                                    .is_ok_and(|meta| meta.control_type == "multiline"),
                        },
                        height: FIELD_ROW_HEIGHT,
                    });
                }
            }
        }
        let columns = std::iter::once(BLUEPRINT_CARD_ID.to_owned())
            .chain(self.ids.iter().cloned())
            .map(|card_id| GridColumn { card_id, width })
            .collect();
        TransposedGridModel::new(rows, columns)
    }

    pub fn workbook(
        &self,
        grid: &TransposedGridModel,
    ) -> Result<CardDataWorkbookExportInput, OcError> {
        let selected = child(self.src, self.src.root(), "dataTable")
            .and_then(|table| child(self.src, table, "exportInstanceIds"))
            .and_then(|ids| value(self.src, ids))
            .and_then(|ids| serde_json::from_value::<HashSet<String>>(ids).ok());
        let mut input = CardDataWorkbookExportInput {
            document_id: text(self.src, self.src.root(), "id")
                .ok_or_else(|| err("missing document id"))?
                .into(),
            export_instance_ids: self
                .ids
                .iter()
                .filter(|id| selected.as_ref().is_none_or(|ids| ids.contains(*id)))
                .cloned()
                .collect(),
            ..Default::default()
        };
        for c in grid.columns() {
            let mut col = CardDataColumn {
                key: c.card_id.clone(),
                title: "Blueprint".into(),
                ..Default::default()
            };
            if let Some(&n) = self.cards.get(&c.card_id) {
                col.kind = CardColumnKind::Instance;
                col.title = text(self.src, n, "name").unwrap_or(&c.card_id).into();
            }
            input.columns.push(col);
        }
        for row in grid.rows() {
            match &row.kind {
                GridRowKind::FaceHeader { face_id } => input.face_groups.push(CardDataFaceGroup {
                    key: face_id.clone(),
                    title: face_id.clone(),
                    ..Default::default()
                }),
                GridRowKind::BlockHeader { block_id, .. } => {
                    let node = self
                        .blocks
                        .get(block_id)
                        .ok_or_else(|| err("stale block"))?
                        .node;
                    input
                        .face_groups
                        .last_mut()
                        .ok_or_else(|| err("missing face header"))?
                        .blocks
                        .push(CardDataBlock {
                            key: block_id.clone(),
                            title: text(self.src, node, "name").unwrap_or(block_id).into(),
                            fields: vec![],
                        });
                }
                GridRowKind::Field {
                    block_id,
                    field_key,
                    ..
                } => {
                    let mut field = CardDataField {
                        key: field_key.clone(),
                        title: field_key.clone(),
                        ..Default::default()
                    };
                    let metadata = self.cell_metadata(block_id, field_key)?;
                    field.definition.field_type = metadata.field_type;
                    field.definition.options = metadata.enum_options;
                    for col in &input.columns {
                        let c = self.project(
                            &col.key,
                            block_id,
                            field_key,
                            &mut ReadTicket::default(),
                        )?;
                        field.cells.push(CardDataCell {
                            card_id: col.key.clone(),
                            value: c.value,
                            inherited: c.state == CellProjectionState::Inherited,
                            overridden: col.kind == CardColumnKind::Instance
                                && c.state == CellProjectionState::Overridden,
                            inherited_from: c.inherited_from,
                        });
                    }
                    input
                        .face_groups
                        .last_mut()
                        .and_then(|f| f.blocks.last_mut())
                        .ok_or_else(|| err("missing block header"))?
                        .fields
                        .push(field);
                }
            }
        }
        Ok(input)
    }
}

fn value_or_default(
    s: &Source,
    node: Option<NodeId>,
    block: &Block,
    key: &str,
    origin: &mut ReadOrigin,
) -> Value {
    if let Some(val) = node.and_then(|n| value(s, n)).filter(|v| !v.is_null()) {
        return val;
    }
    *origin = ReadOrigin::Default;
    let extra = child(s, block.node, "additionalFieldDefinition")
        .and_then(|n| child(s, n, key))
        .and_then(|n| child(s, n, "defaultValue").or_else(|| child(s, n, "default")))
        .and_then(|n| value(s, n));
    extra.unwrap_or_else(|| match block.defaults.get(key) {
        Some(Stored::String(v)) => Value::String(v.clone()),
        _ => Value::String(String::new()),
    })
}

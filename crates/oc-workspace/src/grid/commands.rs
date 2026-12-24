use super::{data::*, *};
use crate::{ReadDependency, Session};
use oc_domain::{
    DocRev,
    source::{Source, SourceError, Splice},
};
use serde_json::{Value, json};

impl CardIndex<'_> {
    fn splice(&self, cmd: &GridCommand) -> Result<(Option<Splice>, ReadDependency), OcError> {
        let s = self.src;
        let card = |id: &String| {
            self.cards
                .get(id)
                .copied()
                .ok_or_else(|| err("unknown instance"))
        };
        let block = |id: &String| {
            self.blocks
                .get(id)
                .map(|b| b.node)
                .ok_or_else(|| err("unknown block"))
        };
        let field = |c: &str, b: &str, k: &str| ReadDependency::Field(dependency(c, b, k));
        match cmd {
            GridCommand::SetWorkbookInstances(ids) => {
                let edit = match child(s, s.root(), "dataTable") {
                    Some(table) => s.set_member(
                        table,
                        "exportInstanceIds",
                        json!(ids).to_string().as_bytes(),
                    ),
                    None => s.set_member(
                        s.root(),
                        "dataTable",
                        json!({"blocks":{}, "exportInstanceIds":ids})
                            .to_string()
                            .as_bytes(),
                    ),
                };
                Ok((
                    Some(edit.map_err(err)?),
                    ReadDependency::Source(self.scope.into()),
                ))
            }
            GridCommand::SetAdditionalFieldDefinition {
                block_id,
                field_key,
                definition_json,
            } => {
                let node = block(block_id)?;
                let patch = definition_patch(s, node, field_key, definition_json)?;
                Ok((Some(patch), field(BLUEPRINT_CARD_ID, block_id, field_key)))
            }
            GridCommand::AddInstance { name } | GridCommand::AddWithId { name, .. } => {
                let mut n = self.cards.len() + 1;
                while self.cards.contains_key(&format!("instance-{n}")) {
                    n += 1
                }
                let id = if let GridCommand::AddWithId { card_id, .. } = cmd {
                    card_id.clone()
                } else {
                    format!("instance-{n}")
                };
                if id.is_empty() || self.cards.contains_key(&id) || id == BLUEPRINT_CARD_ID {
                    return Err(err("invalid new instance id"));
                }
                let instance =
                    json!({"type":"card-instance","id":id,"amount":"1","name":name,"data":{}});
                Ok((
                    Some(self.append_instances(&[instance])?),
                    field(&id, "", "extends"),
                ))
            }
            GridCommand::RenameInstance { card_id, name } => Ok((
                Some(
                    s.set_member(card(card_id)?, "name", json!(name).to_string().as_bytes())
                        .map_err(err)?,
                ),
                field(card_id, "", "name"),
            )),
            GridCommand::ToggleVisibility { block_id } => {
                let node = block(block_id)?;
                let hidden = text(s, node, "visible") == Some("false");
                let patch = set(s, node, "visible", Some(json!(if hidden { "true" } else { "false" })));
                Ok((patch.map_err(err)?, field(BLUEPRINT_CARD_ID, block_id, "visible")))
            }
            GridCommand::TogglePackage { block_id } => {
                let node = block(block_id)?;
                if !matches!(text(s, node, "type"), Some("simple-container-block" | "flow-container-block")) {
                    return Err(err("not a container"));
                }
                let packed = child(s, node, "packaged").and_then(|n| value(s, n));
                let remove = matches!(packed.as_ref(), Some(v) if v == "true" || v == true);
                let patch = set(s, node, "packaged", (!remove).then(|| json!("true")));
                Ok((patch.map_err(err)?, field(BLUEPRINT_CARD_ID, block_id, "packaged")))
            }
            GridCommand::RenameBlock { block_id, name } => Ok((
                Some(
                    s.set_member(block(block_id)?, "name", json!(name).to_string().as_bytes())
                        .map_err(err)?,
                ),
                field(BLUEPRINT_CARD_ID, block_id, "name"),
            )),
            GridCommand::SetCombination {
                card_id,
                parent_ids,
            } => {
                let node = card(card_id)?;
                if parent_ids.is_empty() {
                    let patch = child(s, node, "extends")
                        .map(|_| s.delete_member(node, "extends").map_err(err))
                        .transpose()?;
                    return Ok((patch, field(card_id, "", "extends")));
                }
                let mut unique = std::collections::HashSet::new();
                for p in parent_ids {
                    card(p)?;
                    if !unique.insert(p) || self.layers(p).contains(card_id) {
                        return Err(err("inheritance cycle"));
                    }
                }
                let patch = s
                    .set_member(
                        node,
                        "extends",
                        json!(parent_ids).to_string().as_bytes(),
                    )
                    .map_err(err)?;
                Ok((Some(patch), field(card_id, "", "extends")))
            }
            GridCommand::Edit {
                card_id,
                block_id,
                field_key,
                ..
            }
            | GridCommand::Reset {
                card_id,
                block_id,
                field_key,
            } => {
                let node = block(block_id)?;
                if field_key.is_empty() || matches!(field_key.as_str(), "id" | "children" | "type")
                {
                    return Err(err("structural field"));
                }
                let token = if let GridCommand::Edit { json_value, .. } = cmd {
                    let val: Value = serde_json::from_str(json_value).map_err(err)?;
                    if !stored(&val) && !val.is_null() {
                        return Err(err("not a card stored value"));
                    }
                    Some(val)
                } else {
                    None
                };
                let patch = if card_id == BLUEPRINT_CARD_ID {
                    set(s, node, field_key, token)
                } else {
                    if self.readonly(block_id, field_key) {
                        return Err(err("readonly instance field"));
                    }
                    let instance = card(card_id)?;
                    if let Some(data) = child(s, instance, "data") {
                        if let Some(record) = child(s, data, block_id) {
                            set(s, record, field_key, token)
                        } else {
                            set(s, data, block_id, token.map(|v| json!({(field_key):v})))
                        }
                    } else {
                        set(
                            s,
                            instance,
                            "data",
                            token.map(|v| json!({(block_id):{(field_key):v}})),
                        )
                    }
                };
                Ok((patch.map_err(err)?, field(card_id, block_id, field_key)))
            }
        }
    }
}
fn definition_patch(
    s: &Source,
    node: oc_domain::source::NodeId,
    key: &str,
    patch: &str,
) -> Result<Splice, OcError> {
    use oc_domain::{
        card::is_non_overridable_field, card_schema::parse_additional_field_definitions,
        json_value::JsonValue,
    };
    if is_non_overridable_field(key) || matches!(key, "__proto__" | "prototype" | "constructor") {
        return Err(err("reserved field"));
    }
    let definitions = child(s, node, "additionalFieldDefinition");
    let mut definition = definitions
        .and_then(|fields| child(s, fields, key))
        .and_then(|id| value(s, id))
        .unwrap_or_else(|| json!({}));
    let patch: Value = serde_json::from_str(patch).map_err(err)?;
    let delta = patch
        .as_object()
        .ok_or_else(|| err("expected field definition"))?;
    let object = definition
        .as_object_mut()
        .ok_or_else(|| err("invalid existing field definition"))?;
    for (k, v) in delta {
        match k.as_str() {
            "title" if !v.is_string() && !v.is_null() => return Err(err("invalid field title")),
            "defaultValue" if !v.is_null() && !stored(v) => {
                return Err(err("invalid defaultValue"));
            }
            "options"
                if !v
                    .as_array()
                    .is_some_and(|options| options.iter().all(Value::is_string)) =>
            {
                return Err(err("invalid options"));
            }
            "nullable" | "multiline" if !v.is_boolean() => return Err(err("invalid field flag")),
            _ => (),
        }
        object.insert(
            if k == "type" {
                "fieldType".to_owned()
            } else {
                k.clone()
            },
            v.clone(),
        );
    }
    let wrapper = json!({(key):definition}).to_string();
    let parsed = JsonValue::parse(&wrapper).map_err(err)?;
    let schema = parse_additional_field_definitions(&parsed, &[], text(s, node, "type"));
    let field = schema
        .get(key)
        .ok_or_else(|| err("unsupported field definition"))?;
    if definition
        .get("fieldType")
        .is_some_and(|v| v != &field.field_type.as_str())
    {
        return Err(err("invalid field type"));
    }
    match definitions {
        Some(fields) => s.set_member(fields, key, definition.to_string().as_bytes()),
        None => s.set_member(node, "additionalFieldDefinition", wrapper.as_bytes()),
    }
    .map_err(err)
}

fn stored(v: &Value) -> bool {
    match v {
        Value::String(_) => true,
        Value::Array(a) => a.iter().all(stored),
        Value::Object(o) => o.values().all(stored),
        _ => false,
    }
}
fn set(
    src: &Source,
    node: oc_domain::source::NodeId,
    k: &str,
    v: Option<Value>,
) -> Result<Option<Splice>, SourceError> {
    match v {
        Some(v) => src.set_member(node, k, v.to_string().as_bytes()).map(Some),
        None if src.member(node, k)?.is_some() => src.delete_member(node, k).map(Some),
        None => Ok(None),
    }
}

impl Session {
    /// Stage all splices first. A bad formula, stale revision or invalid final
    /// command must not leak the preceding cells into Source or history.
    pub fn grid_batch(
        &mut self,
        base: DocRev,
        commands: &[GridCommand],
    ) -> Result<Vec<ReadDependency>, OcError> {
        if self.revision() != base {
            return Err(err("stale grid revision"));
        }
        let mut next = self.source().clone();
        let mut changes = vec![];
        let mut patches = vec![];
        let mut reindexed = false;
        for cmd in commands {
            let (patch, key) = CardIndex::build(&next, &self.target.path)?.splice(cmd)?;
            if let Some(edit) = patch.filter(|edit| edit.removed != edit.replacement) {
                let updated = next.apply_splice(&edit).map_err(err)?;
                reindexed |= updated.index().len() != next.index().len();
                next = updated;
                patches.push(edit);
                changes.push(key);
            }
        }
        if reindexed {
            // Spans are node indexes, so an insertion/removal can renumber
            // later nodes without changing their values.
            changes.push(ReadDependency::Source(self.target.path.clone()))
        }
        self.apply_transaction(next, patches, "grid".into(), false);
        if base != self.revision() {
            self.record_changes(changes.clone())
        }
        Ok(changes)
    }
    pub fn import_card_data(
        &mut self,
        base: DocRev,
        grid: &TransposedGridModel,
        bytes: &[u8],
    ) -> Result<Vec<ReadDependency>, OcError> {
        self.import_card_data_report(base, grid, bytes)
            .map(|(changes, _)| changes)
    }
    pub fn import_card_data_report(
        &mut self,
        base: DocRev,
        grid: &TransposedGridModel,
        bytes: &[u8],
    ) -> Result<(Vec<ReadDependency>, WorkbookReport), OcError> {
        let index = CardIndex::new(self)?;
        let input = index.workbook(grid)?;
        let result =
            import_card_workbook(bytes, &input.document_id, &index.ids, &input.face_groups)?;
        let report = WorkbookReport {
            new_instances: result
                .new_instances
                .iter()
                .map(|i| (i.id.clone(), i.name.clone()))
                .collect(),
            block_renames: result.block_renames,
            updated_cells: result.updates.len(),
            warnings: result.warnings,
        };
        let mut commands = vec![];
        for instance in result.new_instances {
            commands.push(GridCommand::AddWithId {
                card_id: instance.id,
                name: instance.name,
            })
        }
        if !report.new_instances.is_empty() {
            let mut ids = input.export_instance_ids;
            ids.extend(report.new_instances.iter().map(|(id, _)| id.clone()));
            commands.push(GridCommand::SetWorkbookInstances(ids));
        }
        for rename in &report.block_renames {
            commands.push(GridCommand::RenameBlock {
                block_id: rename.block_id.clone(),
                name: rename.next_name.clone(),
            })
        }
        for update in result.updates {
            let (card_id, block_id, field_key) =
                (update.card_id, update.block_id, update.field_key);
            commands.push(if update.reset {
                GridCommand::Reset {
                    card_id,
                    block_id,
                    field_key,
                }
            } else {
                GridCommand::Edit {
                    card_id,
                    block_id,
                    field_key,
                    json_value: update.value.ok_or_else(|| err("missing cell"))?.to_string(),
                }
            })
        }
        self.grid_batch(base, &commands)
            .map(|changes| (changes, report))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Evaluation, ReadTicket, ReadTicketCache, TextAddress};
    use oc_domain::SessionId;
    fn sample() -> Session {
        let raw = concat!(
            r#"{"id":"test","faces":{"front":{"children":[{"block":{"id":"b","type":"text-block","content":"7"}}]}},"#,
            r#""instances":[{"id":"a","name":"A","data":{}},{"id":"c","name":"C","extends":["a"],"data":{}}]}"#
        );
        Session::new(
            SessionId("s".into()),
            0,
            TextAddress::parse("x.ocdocument").unwrap(),
            Source::from_str(raw).unwrap(),
        )
    }
    fn read(session: &Session, id: &str) -> Evaluation<Value> {
        let mut ticket = ReadTicket::default();
        let c = CardIndex::new(session)
            .unwrap()
            .project(id, "b", "content", &mut ticket)
            .unwrap();
        Evaluation {
            value: c.value,
            ticket,
        }
    }

    #[test]
    fn definition_patch_projects_typed_defaults_and_preserves_siblings() {
        let mut session = sample();
        let update = |key: &str, value: Value| GridCommand::SetAdditionalFieldDefinition {
            block_id: "b".into(),
            field_key: key.into(),
            definition_json: value.to_string(),
        };
        session.grid_batch(session.revision(), &[
            update("team", json!({"title":"Team","type":"string","defaultValue":"A","options":["A","B"],"nullable":true})),
            update("flag", json!({"fieldType":"boolean","defaultValue":"true"})),
            update("team", json!({"title":"Group","defaultValue":"B"})),
        ]).unwrap();
        let index = CardIndex::new(&session).unwrap();
        let meta = index.cell_metadata("b", "team").unwrap();
        assert_eq!(meta.control_type, "select");
        assert_eq!(meta.enum_options, ["A", "B"]);
        assert!(meta.nullable);
        assert_eq!(
            index.cell_metadata("b", "flag").unwrap().control_type,
            "boolean"
        );
        let cell = index
            .project("a", "b", "team", &mut ReadTicket::default())
            .unwrap();
        assert_eq!(cell.value, "B");
        assert_eq!(cell.state, CellProjectionState::Inherited);
        let base = session.revision();
        assert!(
            session
                .grid_batch(
                    base,
                    &[
                        update("team", json!({"defaultValue":"A"})),
                        update("id", json!({"fieldType":"string"}))
                    ]
                )
                .is_err()
        );
        assert_eq!(session.revision(), base);
    }
    fn edit(id: &str, v: &str) -> GridCommand {
        GridCommand::Edit {
            card_id: id.into(),
            block_id: "b".into(),
            field_key: "content".into(),
            json_value: json!(v).to_string(),
        }
    }
    #[test]
    fn workbook_selection_limits_export_not_visible_columns_or_import() {
        let mut session = sample();
        let grid = CardIndex::new(&session)
            .unwrap()
            .grid(&[("b".into(), vec!["content".into()])].into(), 120.);
        let mut source = sample();
        source
            .grid_batch(source.revision(), &[edit("a", "12")])
            .unwrap();
        let bytes =
            export_card_workbook(&CardIndex::new(&source).unwrap().workbook(&grid).unwrap())
                .unwrap();
        let select = GridCommand::SetWorkbookInstances(vec!["c".into(), "gone".into()]);
        session.grid_batch(session.revision(), &[select]).unwrap();
        let workbook = CardIndex::new(&session).unwrap().workbook(&grid).unwrap();
        assert_eq!(workbook.columns.len(), 3);
        assert_eq!(workbook.export_instance_ids, ["c"]);
        let (_, report) = session
            .import_card_data_report(session.revision(), &grid, &bytes)
            .unwrap();
        assert!(report.new_instances.is_empty());
        assert_eq!(read(&session, "a").value, "12");
        assert!(session.undo().unwrap());
        assert!(session.undo().unwrap());
        assert_eq!(session.source().as_bytes(), sample().source().as_bytes());
    }

    #[test]
    fn real_projection_cutoff_workbook_and_atomic_batch() {
        let mut s = sample();
        let mut cache = ReadTicketCache::<String, Value>::default();
        cache.evaluate("c".into(), |id| read(&s, id));
        let changed = s.grid_batch(s.revision(), &[edit("c", "7")]).unwrap();
        assert!(!cache.invalidate(changed, |id| read(&s, id))[0].value_changed);
        let index = CardIndex::new(&s).unwrap();
        let cell = index
            .project("c", "b", "content", &mut ReadTicket::default())
            .unwrap();
        assert_eq!(cell.state, CellProjectionState::Overridden);
        let grid = index.grid(&[("b".into(), vec!["content".into()])].into(), 120.);
        let bytes = export_card_workbook(&index.workbook(&grid).unwrap()).unwrap();
        let mut dest = sample();
        dest.import_card_data(dest.revision(), &grid, &bytes)
            .unwrap();
        assert_eq!(read(&dest, "c").value, "7");
        assert_eq!(dest.history.undo_len(), 1);
        assert!(dest.undo().unwrap());
        assert!(!dest.is_dirty());
        assert!(
            dest.grid_batch(dest.revision(), &[edit("a", "3"), edit("unknown", "4")])
                .is_err()
        );
        assert!(!dest.is_dirty());
    }
    #[test]
    fn commands_follow_inheritance_and_undo_as_one() {
        let mut s = sample();
        s.grid_batch(
            s.revision(),
            &[
                GridCommand::AddWithId {
                    card_id: "z".into(),
                    name: "Z".into(),
                },
                GridCommand::RenameInstance {
                    card_id: "a".into(),
                    name: "A1".into(),
                },
                GridCommand::SetCombination {
                    card_id: "z".into(),
                    parent_ids: vec!["c".into()],
                },
                edit("a", "4"),
            ],
        )
        .unwrap();
        assert_eq!(read(&s, "z").value, "4");
        assert!(s.undo().unwrap());
        assert!(!s.is_dirty());
    }

    #[test]
    fn thousand_real_splice_edits_match_fresh_index_and_tickets() {
        let mut s = sample();
        let mut seed = 0xf00d_u32;
        let mut cache = ReadTicketCache::<String, Value>::default();
        let ids = [BLUEPRINT_CARD_ID, "a", "c"];
        for id in ids {
            cache.evaluate(id.into(), |id| read(&s, id));
        }
        for step in 0..1000 {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let id = ids[(seed >> 8) as usize % 3];
            let cmd = match seed % 6 {
                0 => GridCommand::Reset {
                    card_id: id.into(),
                    block_id: "b".into(),
                    field_key: "content".into(),
                },
                1 => GridCommand::SetCombination {
                    card_id: "c".into(),
                    parent_ids: if seed & 256 == 0 {
                        vec![]
                    } else {
                        vec!["a".into()]
                    },
                },
                2 => GridCommand::Edit {
                    card_id: id.into(),
                    block_id: "b".into(),
                    field_key: "content".into(),
                    json_value: "null".into(),
                },
                _ => edit(id, &((seed >> 16) % 8).to_string()),
            };
            let changed = s.grid_batch(s.revision(), &[cmd]).unwrap();
            cache.invalidate(changed, |id| read(&s, id));
            for key in ids {
                assert_eq!(
                    cache.get(&key.to_string()).unwrap(),
                    &read(&s, key),
                    "step={step} key={key}"
                );
            }
        }
    }
}

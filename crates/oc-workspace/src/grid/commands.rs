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
                for p in parent_ids {
                    card(p)?;
                    if self.layers(p).contains(card_id) {
                        return Err(err("inheritance cycle"));
                    }
                }
                let patch = s
                    .set_member(
                        card(card_id)?,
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
        let input = CardIndex::new(self)?.workbook(grid)?;
        let result = import_card_workbook(
            bytes,
            &input.document_id,
            &input.export_instance_ids,
            &input.face_groups,
        )?;
        let mut commands = vec![];
        for instance in result.new_instances {
            commands.push(GridCommand::AddWithId {
                card_id: instance.id,
                name: instance.name,
            })
        }
        for rename in result.block_renames {
            commands.push(GridCommand::RenameBlock {
                block_id: rename.block_id,
                name: rename.next_name,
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
    fn edit(id: &str, v: &str) -> GridCommand {
        GridCommand::Edit {
            card_id: id.into(),
            block_id: "b".into(),
            field_key: "content".into(),
            json_value: json!(v).to_string(),
        }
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

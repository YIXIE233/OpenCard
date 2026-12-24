use super::{
    BLUEPRINT_CARD_ID, CardIndex,
    data::{child, err, text},
};
use crate::{ReadDependency, Session};
use oc_domain::{
    DocRev, OcError,
    source::{NodeId, Source, Splice},
};
use serde_json::json;
use std::collections::HashSet;

/// One card-tree gesture. Source order and selection order are different:
/// dragging preserves document order, duplication preserves selection order.
pub enum InstanceEdit {
    Create {
        id: String,
        parents: Vec<String>,
    },
    Duplicate {
        ids: Vec<String>,
        copies: Vec<String>,
    },
    Delete(Vec<String>),
    Move {
        ids: Vec<String>,
        before: Option<String>,
    },
    Exclude {
        ids: Vec<String>,
        exclude: bool,
    },
    Amount {
        id: String,
        amount: u64,
    },
}

impl Session {
    pub fn edit_instances(&mut self, base: DocRev, edit: InstanceEdit) -> Result<(), OcError> {
        if self.revision() != base {
            return Err(err("stale instance revision"));
        }
        let index = CardIndex::new(self)?;
        let mut patches = index.instance_patches(edit)?;
        patches.retain(|p| p.removed != p.replacement);
        if patches.is_empty() {
            return Ok(());
        }
        patches.sort_by_key(|p| std::cmp::Reverse(p.span.start));
        let mut bytes = index.src.as_bytes().to_vec();
        for patch in &patches {
            bytes.splice(
                patch.span.start..patch.span.end,
                patch.replacement.iter().copied(),
            );
        }
        let next = Source::from_bytes(bytes).map_err(err)?;
        self.apply_transaction(next, patches, "instances".into(), false);
        self.record_changes(vec![ReadDependency::Source(self.target.path.clone())]);
        Ok(())
    }
}

fn distinct(ids: &[String]) -> bool {
    ids.iter().collect::<HashSet<_>>().len() == ids.len()
}

impl CardIndex<'_> {
    fn instance_patches(&self, edit: InstanceEdit) -> Result<Vec<Splice>, OcError> {
        let s = self.src;
        let valid =
            |ids: &[String]| distinct(ids) && ids.iter().all(|id| self.cards.contains_key(id));
        let fresh =
            |id: &String| !id.is_empty() && id != BLUEPRINT_CARD_ID && !self.cards.contains_key(id);
        let mut patches = vec![];
        let mut added = vec![];
        let mut removed = HashSet::new();
        match edit {
            InstanceEdit::Exclude { ids, exclude } if valid(&ids) => {
                for id in ids {
                    let card = self.cards[&id];
                    let key = "excludeFromExport";
                    if exclude {
                        patches.push(s.set_member(card, key, br#""true""#).map_err(err)?);
                    } else if child(s, card, key).is_some() {
                        patches.push(s.delete_member(card, key).map_err(err)?);
                    }
                }
            }
            InstanceEdit::Amount { id, amount } if amount > 0 && self.cards.contains_key(&id) => {
                let raw = json!(amount.to_string()).to_string();
                patches.push(
                    s.set_member(self.cards[&id], "amount", raw.as_bytes())
                        .map_err(err)?,
                );
            }
            InstanceEdit::Create { id, parents } if fresh(&id) && valid(&parents) => {
                let name = if parents.len() > 1 {
                    parents
                        .iter()
                        .map(|p| text(s, self.cards[p], "name").unwrap_or(p))
                        .collect::<Vec<_>>()
                        .join(" ")
                } else {
                    format!("新卡牌 {}", self.ids.len() + 1)
                };
                let mut card = json!({"type":"card-instance","id":id,"amount":"1","name":name});
                if !parents.is_empty() {
                    card["extends"] = json!(parents);
                }
                card["data"] = json!({});
                patches.push(self.append_instances(&[card])?);
                added.push(id);
            }
            InstanceEdit::Duplicate { ids, copies }
                if !ids.is_empty()
                    && valid(&ids)
                    && copies.len() == ids.len()
                    && distinct(&copies)
                    && copies.iter().all(fresh) =>
            {
                let mut bytes = vec![];
                let mut at = 0;
                for (id, copy) in ids.iter().zip(&copies) {
                    let node = self.cards[id];
                    at = at.max(s.span(node).map_err(err)?.end);
                    let name = format!("{} 副本", text(s, node, "name").unwrap_or(id));
                    // Clone the original tokens, not a reserialized serde_json object.
                    let mut draft =
                        Source::from_bytes(s.text_of(node).map_err(err)?.to_vec()).map_err(err)?;
                    for (key, val) in [("type", "card-instance"), ("id", copy), ("name", &name)] {
                        let p = draft
                            .set_member(draft.root(), key, json!(val).to_string().as_bytes())
                            .map_err(err)?;
                        draft = draft.apply_splice(&p).map_err(err)?;
                    }
                    bytes.push(b',');
                    bytes.extend_from_slice(draft.as_bytes());
                }
                patches.push(Splice::capture(s.as_bytes(), at, at, bytes).map_err(err)?);
                added = copies;
            }
            InstanceEdit::Delete(ids) if !ids.is_empty() && valid(&ids) => {
                removed.extend(ids);
                let list = self.ids.iter().map(|id| self.cards[id]).collect::<Vec<_>>();
                let deleting = self
                    .ids
                    .iter()
                    .map(|id| removed.contains(id))
                    .collect::<Vec<_>>();
                remove_ranges(s, &list, &deleting, &mut patches)?;
                for (i, &node) in list.iter().enumerate() {
                    if deleting[i] {
                        continue;
                    }
                    let Some(parents) = child(s, node, "extends") else {
                        continue;
                    };
                    let entries = s
                        .node(parents)
                        .map_err(err)?
                        .as_array()
                        .ok_or_else(|| err("invalid extends"))?;
                    let drop = entries
                        .iter()
                        .map(|&n| s.string_value(n).is_some_and(|id| removed.contains(id)))
                        .collect::<Vec<_>>();
                    if drop.iter().all(|d| *d) {
                        patches.push(s.delete_member(node, "extends").map_err(err)?);
                    } else {
                        remove_ranges(s, entries, &drop, &mut patches)?;
                    }
                }
            }
            InstanceEdit::Move { ids, before } if !ids.is_empty() && valid(&ids) => {
                let moving: HashSet<_> = ids.iter().collect();
                let (moved, mut rest): (Vec<_>, Vec<_>) =
                    self.ids.iter().partition(|id| moving.contains(id));
                let at = match before {
                    Some(key) => rest
                        .iter()
                        .position(|id| **id == key)
                        .ok_or_else(|| err("invalid insertion point"))?,
                    None => rest.len(),
                };
                rest.splice(at..at, moved);
                for (old, new) in self.ids.iter().zip(rest) {
                    if old != new {
                        let raw = s.text_of(self.cards[new]).map_err(err)?;
                        patches.push(s.replace_value(self.cards[old], raw).map_err(err)?);
                    }
                }
            }
            _ => return Err(err("invalid instance edit")),
        }
        if !added.is_empty() || !removed.is_empty() {
            let configured =
                child(s, s.root(), "dataTable").and_then(|n| child(s, n, "exportInstanceIds"));
            if let Some(node) = configured {
                let entries = s
                    .node(node)
                    .map_err(err)?
                    .as_array()
                    .ok_or_else(|| err("invalid workbook selection"))?;
                let drop = entries
                    .iter()
                    .map(|&n| s.string_value(n).is_some_and(|id| removed.contains(id)))
                    .collect::<Vec<_>>();
                remove_ranges(s, entries, &drop, &mut patches)?;
                added.retain(|id| {
                    !entries
                        .iter()
                        .any(|&n| s.string_value(n) == Some(id.as_str()))
                });
                if !added.is_empty() {
                    let end = match entries.last() {
                        Some(&last) => s.span(last).map_err(err)?.end,
                        None => s.span(node).map_err(err)?.start + 1,
                    };
                    let payload = json!(added).to_string();
                    let sep = if entries.is_empty() { "" } else { "," };
                    let raw = format!("{sep}{}", &payload[1..payload.len() - 1]);
                    patches.push(
                        Splice::capture(s.as_bytes(), end, end, raw.into_bytes()).map_err(err)?,
                    );
                }
            }
        }
        Ok(patches)
    }
}

// Delete adjacent runs together so commas are never shared by two edits.
fn remove_ranges(
    s: &Source,
    entries: &[NodeId],
    drop: &[bool],
    out: &mut Vec<Splice>,
) -> Result<(), OcError> {
    let mut i = 0;
    while i < entries.len() {
        if !drop[i] {
            i += 1;
            continue;
        }
        let first = i;
        while i < entries.len() && drop[i] {
            i += 1;
        }
        let (start, end) = if i < entries.len() {
            (
                s.span(entries[first]).map_err(err)?.start,
                s.span(entries[i]).map_err(err)?.start,
            )
        } else {
            let start = if first == 0 {
                s.span(entries[0]).map_err(err)?.start
            } else {
                s.span(entries[first - 1]).map_err(err)?.end
            };
            (start, s.span(entries[i - 1]).map_err(err)?.end)
        };
        out.push(Splice::capture(s.as_bytes(), start, end, vec![]).map_err(err)?);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::data::value;
    use super::*;
    use crate::TextAddress;
    use oc_domain::SessionId;

    const BASE: &str = r#"{"instances":[{"id":"a","name":"A","extra":1e+02}, {"id":"b","extends":["a","c"]},
{"id":"c","name":"\u0043","extends":["a"]}],"dataTable":{"exportInstanceIds":["a", "c"]},"x":42}"#;

    fn session() -> Session {
        Session::new(
            SessionId("test".into()),
            1,
            TextAddress::parse("cards.ocdocument").unwrap(),
            Source::from_str(BASE).unwrap(),
        )
    }

    #[test]
    fn export_flag_is_text_and_one_undo_preserves_unrelated_tokens() {
        let mut doc = session();
        let toggle = |exclude| InstanceEdit::Exclude {
            ids: vec!["a".into(), "b".into()],
            exclude,
        };
        let rev = doc.revision();
        doc.edit_instances(rev, toggle(true)).unwrap();
        let raw = std::str::from_utf8(doc.source().as_bytes()).unwrap();
        assert_eq!(raw.matches(r#""excludeFromExport":"true""#).count(), 2);
        assert!(raw.contains(r#""extra":1e+02"#));
        assert!(doc.edit_instances(rev, toggle(false)).is_err());
        doc.edit_instances(doc.revision(), toggle(false)).unwrap();
        assert_eq!(doc.source().as_bytes(), BASE.as_bytes());
        assert!(doc.undo().unwrap() && doc.undo().unwrap());
        assert_eq!(doc.source().as_bytes(), BASE.as_bytes());
    }

    #[test]
    fn delete_cleans_inheritance_and_workbook_in_one_transaction() {
        let mut doc = session();
        doc.edit_instances(
            doc.revision(),
            InstanceEdit::Delete(vec!["a".into(), "c".into()]),
        )
        .unwrap();
        let after = value(doc.source(), doc.source().root()).unwrap();
        assert_eq!(after["instances"], json!([{"id":"b"}]));
        assert_eq!(after["dataTable"]["exportInstanceIds"], json!([]));
        doc.undo().unwrap();
        assert_eq!(doc.source().as_bytes(), BASE.as_bytes());
        doc.redo().unwrap();
        assert_eq!(value(doc.source(), doc.source().root()).unwrap(), after);
    }

    #[test]
    fn block_flags_are_string_properties_and_unpack_removes_only_its_member() {
        use super::super::GridCommand;
        let raw = r#"{"faces":{"front":{"children":[{"block":{"id":"g","type":"simple-container-block","n":1e2}}]}}}"#;
        let mut doc = Session::new(
            SessionId("blocks".into()),
            1,
            TextAddress::parse("a.ocdocument").unwrap(),
            Source::from_str(raw).unwrap(),
        );
        let edits = [
            GridCommand::ToggleVisibility {
                block_id: "g".into(),
            },
            GridCommand::TogglePackage {
                block_id: "g".into(),
            },
        ];
        doc.grid_batch(doc.revision(), &edits).unwrap();
        let after = value(doc.source(), doc.source().root()).unwrap();
        let block = &after["faces"]["front"]["children"][0]["block"];
        assert_eq!(block["visible"], "false");
        assert_eq!(block["packaged"], "true");
        doc.grid_batch(doc.revision(), &edits).unwrap();
        assert_eq!(
            doc.source().as_bytes(),
            raw.replace("1e2", r#"1e2,"visible":"true""#).as_bytes()
        );
        doc.undo().unwrap();
        doc.undo().unwrap();
        assert_eq!(doc.source().as_bytes(), raw.as_bytes());
    }

    #[test]
    fn insert_order_and_invalid_edits() {
        let mut doc = session();
        let rev = doc.revision();
        let duplicate = |copies| InstanceEdit::Duplicate {
            ids: vec!["c".into(), "a".into()],
            copies,
        };
        assert!(
            doc.edit_instances(rev, duplicate(vec!["e".into(), "e".into()]))
                .is_err()
        );
        doc.edit_instances(rev, duplicate(vec!["e".into(), "f".into()]))
            .unwrap();
        let after = value(doc.source(), doc.source().root()).unwrap();
        assert_eq!(after["instances"][3]["name"], "C 副本");
        assert_eq!(
            after["dataTable"]["exportInstanceIds"],
            json!(["a", "c", "e", "f"])
        );
        assert_eq!(
            std::str::from_utf8(doc.source().as_bytes())
                .unwrap()
                .matches("1e+02")
                .count(),
            2
        );
        doc.edit_instances(
            doc.revision(),
            InstanceEdit::Move {
                ids: vec!["f".into(), "e".into()],
                before: Some("a".into()),
            },
        )
        .unwrap();
        assert_eq!(CardIndex::new(&doc).unwrap().ids, ["e", "f", "a", "b", "c"]);
        doc.undo().unwrap();
        doc.undo().unwrap();
        assert_eq!(doc.source().as_bytes(), BASE.as_bytes());
        doc.edit_instances(
            doc.revision(),
            InstanceEdit::Create {
                id: "n".into(),
                parents: vec!["a".into(), "c".into()],
            },
        )
        .unwrap();
        let after = value(doc.source(), doc.source().root()).unwrap();
        assert_eq!(after["instances"][3]["name"], "A C");
        assert_eq!(
            after["dataTable"]["exportInstanceIds"],
            json!(["a", "c", "n"])
        );
    }
}

use super::{
    BLUEPRINT_CARD_ID, CardIndex,
    data::{child, err, value},
};
use crate::Session;
use oc_domain::{DocRev, OcError, source::Splice};
use serde_json::{Value, json};
use std::collections::HashSet;

pub const MAX_COMBINATIONS: usize = 1000;

#[derive(Clone, Debug)]
pub struct CombinationCard {
    pub id: String,
    pub name: String,
}
impl CardIndex<'_> {
    pub(super) fn append_instances(&self, cards: &[Value]) -> Result<Splice, OcError> {
        let s = self.src;
        let raw = serde_json::to_string(cards).map_err(err)?;
        let Some(node) = child(s, s.root(), "instances") else {
            return s
                .insert_member(s.root(), "instances", raw.as_bytes())
                .map_err(err);
        };
        let array = s
            .node(node)
            .map_err(err)?
            .as_array()
            .ok_or_else(|| err("expected instances array"))?;
        let (pos, sep) = if let Some(last) = array.last() {
            (s.span(*last).map_err(err)?.end, ",")
        } else {
            (s.span(node).map_err(err)?.start + 1, "")
        };
        Splice::capture(
            s.as_bytes(),
            pos,
            pos,
            format!("{sep}{}", &raw[1..raw.len() - 1]).into_bytes(),
        )
        .map_err(err)
    }
}

impl Session {
    /// Generate the Cartesian product in column order. Identity is the unordered
    /// parent set; renamed or reordered existing combinations are not duplicated.
    pub fn create_combinations(
        &mut self,
        base: DocRev,
        columns: &[Vec<CombinationCard>],
        exclude_parts: bool,
    ) -> Result<Vec<String>, OcError> {
        if base != self.revision() {
            return Err(err("stale combination"));
        }
        let columns: Vec<_> = columns.iter().filter(|c| !c.is_empty()).collect();
        if columns.len() < 2 {
            return Ok(vec![]);
        }
        let count = columns
            .iter()
            .fold(1usize, |n, c| n.saturating_mul(c.len()));
        if count > MAX_COMBINATIONS {
            return Err(err("combination limit exceeded"));
        }
        let idx = CardIndex::new(self)?;
        let s = idx.src;
        let mut existing = HashSet::new();
        for &node in idx.cards.values() {
            if let Some(Value::Array(parents)) = child(s, node, "extends").and_then(|n| value(s, n))
            {
                let mut key: Vec<_> = parents
                    .iter()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .collect();
                key.sort();
                existing.insert(key);
            }
        }
        let mut additions = vec![];
        let mut patches = vec![];
        let mut ids: HashSet<_> = idx.cards.keys().cloned().collect();
        let mut used = HashSet::new();
        for part in columns.iter().flat_map(|col| col.iter()) {
            let id = &part.id;
            if id.is_empty() || id == BLUEPRINT_CARD_ID || !used.insert(id) {
                return Err(err("invalid combination part"));
            }
            if let Some(&node) = idx.cards.get(id) {
                if exclude_parts {
                    let edit = s
                        .set_member(node, "excludeFromExport", br#""true""#)
                        .map_err(err)?;
                    if edit.removed != edit.replacement {
                        patches.push(edit)
                    }
                }
            } else {
                ids.insert(id.clone());
                let mut card =
                    json!({"type":"card-instance","id":id,"name":part.name,"amount":"1","data":{}});
                if exclude_parts {
                    card["excludeFromExport"] = "true".into()
                }
                additions.push(card);
            }
        }
        let mut sequence = ids.len();
        let mut generated = vec![];
        for row in 0..count {
            let mut stride = count;
            let parts: Vec<_> = columns
                .iter()
                .map(|col| {
                    stride /= col.len();
                    &col[(row / stride) % col.len()]
                })
                .collect();
            let parents: Vec<_> = parts.iter().map(|p| p.id.clone()).collect();
            let mut key = parents.clone();
            key.sort();
            if !existing.insert(key) {
                continue;
            }
            let id = loop {
                sequence += 1;
                let id = format!("instance-{sequence}");
                if ids.insert(id.clone()) {
                    break id;
                }
            };
            let name = parts
                .iter()
                .map(|p| p.name.as_str())
                .collect::<Vec<_>>()
                .join(" ");
            additions.push(json!({"type":"card-instance","id":id,"name":name,"amount":"1","extends":parents,"data":{}}));
            generated.push(id);
        }
        if !additions.is_empty() {
            patches.push(idx.append_instances(&additions)?)
        }
        patches.sort_by_key(|p| std::cmp::Reverse(p.span.start));
        let mut next = s.clone();
        for patch in &patches {
            next = next.apply_splice(patch).map_err(err)?;
        }
        self.apply_transaction(next, patches, "combinations".into(), false);
        Ok(generated)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::TextAddress;
    use oc_domain::{SessionId, source::Source};
    #[test]
    fn product_is_ordered_bounded_and_undoable() {
        let s = Source::from_str(
            r#"{"instances":[{"id":"existing","extends":["1","red"]},{"id":"red"}]}"#,
        )
        .unwrap();
        let mut session = Session::new(
            SessionId("s".into()),
            1,
            TextAddress::parse("card.ocdocument").unwrap(),
            s,
        );
        let part = |s: &str| CombinationCard {
            id: s.into(),
            name: s.into(),
        };
        let cols = vec![
            vec![part("red"), part("blue")],
            vec![],
            vec![part("1"), part("2")],
        ];
        let created = session
            .create_combinations(session.revision(), &cols, true)
            .unwrap();
        assert_eq!(created.len(), 3);
        let doc = value(session.source(), session.source().root()).unwrap();
        let cards = doc["instances"].as_array().unwrap();
        assert_eq!(cards.len(), 8);
        assert_eq!(cards[1]["excludeFromExport"], "true");
        assert_eq!(cards[5]["name"], "red 2");
        assert_eq!(cards[7]["extends"], json!(["blue", "2"]));
        assert!(
            session
                .create_combinations(session.revision(), &cols, true)
                .unwrap()
                .is_empty()
        );
        assert_eq!(session.history.undo_len(), 1);
        assert!(session.undo().unwrap());
        assert!(!session.is_dirty());
        assert!(
            session
                .create_combinations(
                    session.revision(),
                    &[vec![part("x"); 1001], vec![part("y")]],
                    false
                )
                .is_err()
        );
    }
}

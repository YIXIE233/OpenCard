use oc_domain::card::{
    CardBlock, CardDocument, CardFace, CardFaceKey, CardInstanceRecord, CardStoredValue,
};
use std::collections::BTreeMap;

type Fields = BTreeMap<String, String>;

/// Project and dictionary fields supplied by the workspace snapshot, never read from disk.
#[derive(Clone, Debug, Default)]
pub struct BindingContext {
    pub project: Fields,
    pub dictionary: Fields,
    pub document: Fields,
    pub card: Fields,
    pub face: Fields,
    pub opposite: Fields,
}

impl BindingContext {
    pub(super) fn document(
        &mut self,
        doc: &CardDocument,
        key: CardFaceKey,
        instance: Option<&CardInstanceRecord>,
    ) {
        for (k, v) in [
            ("name", doc.name.as_deref()),
            ("description", doc.description.as_deref()),
            ("notes", doc.notes.as_deref()),
            ("id", Some(doc.id.as_str())),
            ("version", Some(&doc.version)),
            ("width", Some(&doc.width)),
            ("height", Some(&doc.height)),
            ("bleed", doc.bleed.as_deref()),
        ] {
            if let Some(v) = v {
                self.document.insert(k.into(), v.into());
            }
        }
        if let Some(dpi) = doc.dpi {
            self.document.insert("dpi".into(), dpi.to_string());
        }
        let other = match key {
            CardFaceKey::Front => CardFaceKey::Back,
            CardFaceKey::Back => CardFaceKey::Front,
        };
        if let Some(face) = doc.faces.get(&other) {
            face_fields(&mut self.opposite, face);
        }
        if let Some(face) = doc.faces.get(&key) {
            self.face(face, instance);
        }
    }

    pub(super) fn face(&mut self, face: &CardFace, instance: Option<&CardInstanceRecord>) {
        face_fields(&mut self.face, face);
        if let Some(i) = instance {
            for (k, v) in [("id", &i.id), ("name", &i.name), ("amount", &i.amount)] {
                self.card.insert(k.into(), v.clone());
            }
        } else {
            self.card = self.document.clone();
        }
    }

    pub(super) fn expand(&self, s: &str, owners: &[CardBlock]) -> String {
        // Leave unresolved tokens intact for diagnostics and late resource-port bindings.
        self.template(s, owners, &mut Vec::new(), &mut 4096)
            .unwrap_or_else(|| s.to_owned())
    }

    fn template(
        &self,
        s: &str,
        owners: &[CardBlock],
        stack: &mut Vec<(usize, String)>,
        budget: &mut usize,
    ) -> Option<String> {
        if !s.contains("{{") {
            return Some(s.to_owned());
        }
        let mut out = String::new();
        let mut tail = s;
        while let Some(pos) = tail.find("{{") {
            let (head, token) = tail.split_at(pos);
            out.push_str(head);
            if head.bytes().rev().take_while(|&c| c == b'\\').count() % 2 == 1 {
                out.push_str("{{");
                tail = &token[2..];
                continue;
            }
            let Some(end) = token.find("}}") else {
                out.push_str(token);
                tail = "";
                break;
            };
            let expr = token[2..end].trim();
            let id = (owners.len(), expr.to_owned());
            *budget = budget.checked_sub(1)?;
            if stack.len() >= 32 || stack.contains(&id) {
                return None;
            }
            stack.push(id);
            let value = self
                .lookup(expr, owners)
                .and_then(|(s, at)| self.template(s, &owners[..at], stack, budget));
            stack.pop();
            out.push_str(value.as_deref().unwrap_or(&token[..end + 2]));
            if out.len() > 1_048_576 {
                return None;
            }
            tail = &token[end + 2..];
        }
        out.push_str(tail);
        Some(out)
    }

    fn lookup<'a>(&'a self, expr: &str, owners: &'a [CardBlock]) -> Option<(&'a str, usize)> {
        let (scope, key) = expr.split_once(':').unwrap_or(("self", expr));
        let key = key.trim();
        let scope = scope.trim().to_ascii_lowercase();
        let mut depth = owners.len();
        let map = match scope.as_str() {
            "document" => &self.document,
            "card" => &self.card,
            "face" => &self.face,
            "opposite" => &self.opposite,
            "project" => &self.project,
            "dictionary" => &self.dictionary,
            _ => {
                if scope != "self" {
                    for segment in scope.split('.') {
                        if segment != "parent" {
                            return None;
                        }
                        depth = depth.checked_sub(1)?;
                    }
                }
                if depth == 0 {
                    return Some((self.face.get(key)?, 0));
                }
                let CardStoredValue::String(s) = owners[depth - 1].fields.get(key)? else {
                    return None;
                };
                return Some((s, depth));
            }
        };
        Some((map.get(key)?, depth))
    }
}

fn face_fields(map: &mut Fields, face: &CardFace) {
    map.insert("id".into(), face.id.clone());
    map.insert("background".into(), face.background.clone());
}

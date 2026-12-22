use super::{data::err, *};
use crate::{ResourceFamily, Session};
use oc_domain::{DocRev, project_json::parse_locale_registry_json};
use serde_json::json;

impl Session {
    fn dictionary(&self) -> Result<ProjectDictionary, OcError> {
        if self.target.family != ResourceFamily::Locale {
            return Err(err("expected locale registry"));
        }
        let text = std::str::from_utf8(self.source().as_bytes()).map_err(err)?;
        let d = parse_locale_registry_json(text).ok_or_else(|| err("invalid dictionary"))?;
        Ok(ProjectDictionary {
            active: d.active,
            base: d.base.into_iter().collect(),
            languages: d
                .languages
                .into_iter()
                .map(|(k, v)| (k, v.into_iter().collect()))
                .collect(),
        })
    }
    pub fn export_dictionary(
        &self,
        labels: &ProjectDictionaryWorkbookLabels,
    ) -> Result<Vec<u8>, OcError> {
        export_dictionary_workbook(&self.dictionary()?, labels)
    }
    pub fn import_dictionary(
        &mut self,
        base: DocRev,
        bytes: &[u8],
    ) -> Result<ProjectDictionaryWorkbookImportResult, OcError> {
        if self.revision() != base {
            return Err(err("stale dictionary revision"));
        }
        let old = self.dictionary()?;
        let imported = import_dictionary_workbook(bytes, &old)?;
        let mut next = self.source().clone();
        let mut patches = vec![];
        let dict = &imported.dictionary;
        for (key, changed, values) in [
            ("base", old.base != dict.base, json!(&dict.base)),
            (
                "languages",
                old.languages != dict.languages,
                json!(&dict.languages),
            ),
        ] {
            if changed {
                let patch = next
                    .set_member(next.root(), key, values.to_string().as_bytes())
                    .map_err(err)?;
                next = next.apply_splice(&patch).map_err(err)?;
                patches.push(patch)
            }
        }
        let text = std::str::from_utf8(next.as_bytes()).map_err(err)?;
        parse_locale_registry_json(text).ok_or_else(|| err("invalid dictionary import"))?;
        self.apply_transaction(next, patches, "dictionary".into(), false);
        Ok(imported)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::TextAddress;
    use oc_domain::{SessionId, source::Source};
    #[test]
    fn workbook_changes_are_a_single_undoable_locale_edit() {
        let mut s = Session::new(
            SessionId("loc".into()),
            0,
            TextAddress::parse(".opencard/locale.json").unwrap(),
            Source::from_str(r#"{"active":"en","base":{"a":"A"},"languages":{"en":{"a":"Abc"}}}"#)
                .unwrap(),
        );
        let labels = ProjectDictionaryWorkbookLabels {
            key: "Key".into(),
            base: "Base".into(),
        };
        let mut other = s.dictionary().unwrap();
        other.base.insert("a".into(), "字".into());
        other
            .languages
            .get_mut("en")
            .unwrap()
            .insert("a".into(), "ABC".into());
        let bytes = export_dictionary_workbook(&other, &labels).unwrap();
        s.import_dictionary(s.revision(), &bytes).unwrap();
        assert_eq!(s.dictionary().unwrap(), other);
        assert_eq!(s.history.undo_len(), 1);
        assert!(s.undo().unwrap());
        assert!(!s.is_dirty());
        let bytes = s.export_dictionary(&labels).unwrap();
        s.import_dictionary(s.revision(), &bytes).unwrap();
        assert!(!s.is_dirty());
    }
}

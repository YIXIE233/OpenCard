use read_fonts::{FontRef, TableProvider, tables::cmap::CmapIterLimits};
use std::collections::{BTreeSet, HashMap};
use std::num::NonZeroUsize;
use std::sync::Arc;

struct PrivateSystemFallback {
    collection: fontique::Collection,
    sources: fontique::SourceCache,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct ScopeId(pub String);

#[derive(Clone, Debug, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct VariationAxes(pub Vec<(u32, i16)>);

impl VariationAxes {
    pub fn new(mut values: Vec<(u32, i16)>) -> Self {
        values.sort_unstable_by_key(|axis| axis.0);
        values.dedup_by_key(|axis| axis.0);
        Self(values)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct FontKey {
    pub scope: ScopeId,
    pub digest: [u8; 32],
    pub face_index: u32,
    pub axes: VariationAxes,
}

pub struct FontVault {
    fonts: lru::LruCache<FontKey, Arc<[u8]>>,
    system: Option<PrivateSystemFallback>,
}

impl FontVault {
    pub fn new(capacity: usize) -> Self {
        let capacity = NonZeroUsize::new(capacity.max(1)).expect("capacity is non-zero");
        Self {
            fonts: lru::LruCache::new(capacity),
            system: None,
        }
    }

    pub fn enable_private_system_fallback(&mut self) {
        self.system = Some(PrivateSystemFallback {
            collection: fontique::Collection::new(fontique::CollectionOptions {
                shared: false,
                system_fonts: true,
            }),
            sources: fontique::SourceCache::default(),
        });
    }

    pub fn insert(
        &mut self,
        scope: ScopeId,
        bytes: Arc<[u8]>,
        face_index: u32,
        axes: VariationAxes,
    ) -> FontKey {
        let key = FontKey {
            scope,
            digest: *blake3::hash(&bytes).as_bytes(),
            face_index,
            axes,
        };
        self.fonts.put(key.clone(), bytes);
        key
    }

    pub fn get(&mut self, key: &FontKey) -> Option<Arc<[u8]>> {
        self.fonts.get(key).cloned()
    }

    pub fn remove(&mut self, key: &FontKey) -> Option<Arc<[u8]>> {
        self.fonts.pop(key)
    }

    pub fn len(&self) -> usize {
        self.fonts.len()
    }

    pub fn is_empty(&self) -> bool {
        self.fonts.is_empty()
    }

    pub fn resolve_cluster(
        &mut self,
        grapheme: &str,
        members: &[ResolvedMember],
        expected: Option<&FontKey>,
    ) -> FallbackDiagnostic {
        let mut diagnostic = resolve_grapheme(grapheme, members, expected);
        if diagnostic.matched.is_some() {
            return diagnostic;
        }
        let Some((bytes, face_index)) = self.system_candidate(grapheme) else {
            diagnostic.system_fallback = false;
            return diagnostic;
        };
        let key = self.insert(
            ScopeId("private-system-fallback".into()),
            bytes,
            face_index,
            VariationAxes::default(),
        );
        diagnostic.matched = Some(key);
        diagnostic.system_fallback = true;
        diagnostic
    }

    fn system_candidate(&mut self, grapheme: &str) -> Option<(Arc<[u8]>, u32)> {
        let system = self.system.as_mut()?;
        let tag = if grapheme.chars().any(|ch| (ch as u32) >= 0x2e80) {
            *b"Hani"
        } else {
            *b"Latn"
        };
        let mut query = system.collection.query(&mut system.sources);
        query.set_fallbacks(fontique::FallbackKey::new(
            fontique::Script::from_bytes(tag),
            None,
        ));
        let mut matched = None;
        query.matches_with(|candidate| {
            let Some(charmap) = candidate.charmap() else {
                return fontique::QueryStatus::Continue;
            };
            let covered = grapheme.chars().all(|character| {
                !requires_glyph(character) || charmap.map(character).is_some_and(|glyph| glyph != 0)
            });
            if covered {
                matched = Some((Arc::<[u8]>::from(candidate.blob.as_ref()), candidate.index));
                fontique::QueryStatus::Stop
            } else {
                fontique::QueryStatus::Continue
            }
        });
        matched
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum FontWeight {
    Light,
    Normal,
    Bold,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum FontSlant {
    Upright,
    Italic,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FontFamilySlots {
    pub light_upright: Option<FontKey>,
    pub normal_upright: Option<FontKey>,
    pub bold_upright: Option<FontKey>,
    pub light_italic: Option<FontKey>,
    pub normal_italic: Option<FontKey>,
    pub bold_italic: Option<FontKey>,
}

impl FontFamilySlots {
    pub fn set(&mut self, weight: FontWeight, slant: FontSlant, key: FontKey) {
        *self.slot_mut(weight, slant) = Some(key);
    }

    pub fn get(&self, weight: FontWeight, slant: FontSlant) -> Option<&FontKey> {
        match (weight, slant) {
            (FontWeight::Light, FontSlant::Upright) => self.light_upright.as_ref(),
            (FontWeight::Normal, FontSlant::Upright) => self.normal_upright.as_ref(),
            (FontWeight::Bold, FontSlant::Upright) => self.bold_upright.as_ref(),
            (FontWeight::Light, FontSlant::Italic) => self.light_italic.as_ref(),
            (FontWeight::Normal, FontSlant::Italic) => self.normal_italic.as_ref(),
            (FontWeight::Bold, FontSlant::Italic) => self.bold_italic.as_ref(),
        }
    }

    fn slot_mut(&mut self, weight: FontWeight, slant: FontSlant) -> &mut Option<FontKey> {
        match (weight, slant) {
            (FontWeight::Light, FontSlant::Upright) => &mut self.light_upright,
            (FontWeight::Normal, FontSlant::Upright) => &mut self.normal_upright,
            (FontWeight::Bold, FontSlant::Upright) => &mut self.bold_upright,
            (FontWeight::Light, FontSlant::Italic) => &mut self.light_italic,
            (FontWeight::Normal, FontSlant::Italic) => &mut self.normal_italic,
            (FontWeight::Bold, FontSlant::Italic) => &mut self.bold_italic,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CodepointGlyph {
    pub codepoint: u32,
    pub glyph_id: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CodepointRange {
    pub start: u32,
    pub end: u32,
}

impl CodepointRange {
    fn contains(&self, codepoint: u32) -> bool {
        self.start <= codepoint && codepoint <= self.end
    }
}

#[derive(Clone, Debug)]
pub struct CompositeMember {
    pub key: FontKey,
    pub font_cmap: Vec<CodepointGlyph>,
    pub declared_ranges: Vec<CodepointRange>,
}

#[derive(Clone, Debug)]
pub struct ResolvedMember {
    pub key: FontKey,
    pub mappings: HashMap<u32, u32>,
}

pub fn resolve_composite_members(members: &[CompositeMember]) -> Vec<ResolvedMember> {
    let mut claimed = BTreeSet::new();
    members
        .iter()
        .map(|member| {
            let mut mappings = HashMap::new();
            for entry in &member.font_cmap {
                if !claimed.contains(&entry.codepoint)
                    && member
                        .declared_ranges
                        .iter()
                        .any(|range| range.contains(entry.codepoint))
                {
                    claimed.insert(entry.codepoint);
                    mappings.insert(entry.codepoint, entry.glyph_id);
                }
            }
            ResolvedMember {
                key: member.key.clone(),
                mappings,
            }
        })
        .collect()
}

pub fn cmap_mappings(bytes: &[u8], face_index: u32) -> Result<Vec<CodepointGlyph>, String> {
    let font = FontRef::from_index(bytes, face_index).map_err(|error| error.to_string())?;
    let cmap = font.cmap().map_err(|error| error.to_string())?;
    let Some((_, _, subtable)) = cmap.best_subtable() else {
        return Ok(Vec::new());
    };
    Ok(subtable
        .iter_with_limits(CmapIterLimits::default_for_font(&font))
        .map(|(codepoint, glyph)| CodepointGlyph {
            codepoint,
            glyph_id: glyph.to_u32(),
        })
        .collect())
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FallbackDiagnostic {
    pub grapheme: String,
    pub expected: Option<FontKey>,
    pub matched: Option<FontKey>,
    pub system_fallback: bool,
}

pub fn resolve_grapheme(
    grapheme: &str,
    members: &[ResolvedMember],
    expected: Option<&FontKey>,
) -> FallbackDiagnostic {
    let matched = members.iter().find(|member| {
        grapheme.chars().all(|character| {
            !requires_glyph(character) || member.mappings.contains_key(&(character as u32))
        })
    });
    FallbackDiagnostic {
        grapheme: grapheme.to_owned(),
        expected: expected.cloned(),
        matched: matched.map(|member| member.key.clone()),
        system_fallback: false,
    }
}

fn requires_glyph(character: char) -> bool {
    !character.is_control()
        && character != '\u{200d}'
        && !matches!(character as u32, 0xfe00..=0xfe0f | 0xe0100..=0xe01ef)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Weak;

    fn key(scope: &str, seed: u8) -> FontKey {
        FontKey {
            scope: ScopeId(scope.into()),
            digest: [seed; 32],
            face_index: 0,
            axes: VariationAxes::default(),
        }
    }

    #[test]
    fn same_name_or_bytes_do_not_cross_scope() {
        let mut vault = FontVault::new(8);
        let bytes: Arc<[u8]> = Arc::from(&b"font-data"[..]);
        let a = vault.insert(
            ScopeId("left".into()),
            bytes.clone(),
            0,
            VariationAxes::default(),
        );
        let b = vault.insert(ScopeId("right".into()), bytes, 0, VariationAxes::default());
        assert_ne!(a, b);
        assert_eq!(vault.len(), 2);
    }

    #[test]
    fn lru_eviction_releases_unleased_bytes() {
        let mut vault = FontVault::new(1);
        let bytes: Arc<[u8]> = Arc::from(&b"font-data"[..]);
        let weak: Weak<[u8]> = Arc::downgrade(&bytes);
        vault.insert(
            ScopeId("p".into()),
            bytes.clone(),
            0,
            VariationAxes::default(),
        );
        drop(bytes);
        vault.insert(
            ScopeId("p".into()),
            Arc::from(&b"second"[..]),
            0,
            VariationAxes::default(),
        );
        assert!(weak.upgrade().is_none());
    }

    #[test]
    fn composite_coverage_subtracts_earlier_members() {
        let members = vec![
            CompositeMember {
                key: key("a", 1),
                font_cmap: vec![CodepointGlyph {
                    codepoint: 65,
                    glyph_id: 1,
                }],
                declared_ranges: vec![CodepointRange { start: 0, end: 127 }],
            },
            CompositeMember {
                key: key("b", 2),
                font_cmap: vec![
                    CodepointGlyph {
                        codepoint: 65,
                        glyph_id: 2,
                    },
                    CodepointGlyph {
                        codepoint: 66,
                        glyph_id: 3,
                    },
                ],
                declared_ranges: vec![CodepointRange { start: 0, end: 127 }],
            },
        ];
        let resolved = resolve_composite_members(&members);
        assert_eq!(resolved[0].mappings.get(&65), Some(&1));
        assert!(!resolved[1].mappings.contains_key(&65));
        assert_eq!(resolved[1].mappings.get(&66), Some(&3));
    }

    #[test]
    fn grapheme_fallback_requires_complete_cluster_coverage() {
        let member = ResolvedMember {
            key: key("p", 1),
            mappings: HashMap::from([(0x1f469, 1), (0x1f4bb, 2)]),
        };
        let resolved = resolve_grapheme("👩\u{200d}💻", &[member], None);
        assert_eq!(resolved.matched.unwrap().scope.0, "p");
    }

    #[test]
    fn optional_private_system_collection_reports_expected_and_matched_face() {
        let mut vault = FontVault::new(4);
        vault.enable_private_system_fallback();
        let expected = key("project", 9);
        let diagnostic = vault.resolve_cluster("A", &[], Some(&expected));
        assert_eq!(diagnostic.expected, Some(expected));
        assert!(diagnostic.system_fallback);
        let matched = diagnostic.matched.unwrap();
        assert_eq!(matched.scope.0, "private-system-fallback");
        assert!(vault.get(&matched).is_some());
    }
}

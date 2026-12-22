//! Project management models: profile, fonts, custom blocks, icons, locale, export profiles.
//! Pure typed port of opencard-app/src/features/workspace/model/ projectMetadata.ts,
//! projectFontRegistry.ts, projectFonts.ts, customBlockRegistry.ts, projectIcons.ts,
//! projectDictionary.ts, projectExportProfile.ts (+ projectStructure/projectCover/
//! packageCoordinate/scopedResourcePath; range math from services/projectFontCoverage.ts;
//! host matching from editor-runtime/services/editorResource.ts). The requested
//! projectProfile/projectLocale/CustomBlocks files do not exist in that tree.
//! Unavailable baselines, not fabricated: no JSON parse/serialize (oc-domain has no
//! serde dep; manifest out of scope - callers map JSON onto these types); pinyin-pro
//! slug transliteration (only the ASCII fixed point of normalizeKeySlug is kept);
//! NFC segment check in reference paths (no unicode-normalization dep). Flagged delta:
//! TS parseProjectMetadata drops defaultDpi although the field exists; this port
//! keeps a validated value rather than silently losing authored data.
use std::collections::{HashMap, HashSet};
pub const PROJECT_PROFILE_PATH: &str = ".opencard/project.json"; pub const PROJECT_FONT_REGISTRY_PATH: &str = ".opencard/fonts/fonts.json";
pub const PROJECT_CUSTOM_BLOCK_REGISTRY_PATH: &str = ".opencard/blocks/blocks.json";
pub const PROJECT_DICTIONARY_PATH: &str = ".opencard/locale.json";
pub const PROJECT_ICON_DIRECTORY_PATH: &str = ".opencard/icons"; pub const PROJECT_ICON_SET_FILE_NAME: &str = "icon-set.json";
pub const PROJECT_EXPORT_DIRECTORY: &str = "exports"; pub const DEFAULT_PROJECT_DPI: f64 = 300.0;
fn ci(s: &str) -> String { s.to_lowercase() }
fn has_ci_duplicate<'a>(keys: impl Iterator<Item = &'a str>) -> bool {
    let mut seen = HashSet::new(); keys.into_iter().any(|k| !seen.insert(ci(k)))
}
/// ^[a-z0-9][a-z0-9._-]*$ (fonts/icons key pattern).
pub fn is_key_slug(s: &str) -> bool {
    let mut c = s.chars(); match c.next() { Some(c) if c.is_ascii_lowercase() || c.is_ascii_digit() => {}
        _ => return false }
    c.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '_' || c == '-')
}
/// ASCII fixed point of shared keySlug.normalizeKeySlug (trim+lower, slug-stable).
pub fn normalize_key_slug(s: &str) -> Option<String> {
    let lowered = s.trim().to_lowercase();
    if lowered.is_empty() || !lowered.is_ascii() || lowered.contains("--") { return None; }
    let b = lowered.as_bytes(); let alnum = |x: u8| x.is_ascii_lowercase() || x.is_ascii_digit();
    if !alnum(b[0]) || !alnum(b[b.len() - 1]) { return None; }
    lowered.bytes().all(|x| alnum(x) || x == b'.' || x == b'_' || x == b'-').then_some(lowered)
}
fn is_windows_reserved(segment: &str) -> bool {
    let stem = segment.split('.').next().unwrap_or(segment).to_lowercase();
    matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        || stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt"))
            && ('1'..='9').contains(&stem.chars().nth(3).unwrap_or('0'))
}
fn normalize_reference_path(value: &str) -> bool {
    if value.is_empty() || value.starts_with("//") || value.contains('\\') { return false; }
    let path = value.strip_prefix('/').unwrap_or(value);
    if path.is_empty() { return false; }
    let segments: Vec<&str> = path.split('/').collect();
    if segments.iter().any(|seg| seg.is_empty() || *seg == "." || *seg == ".."
        || seg.chars().any(|c| c < ' ' || c == '\u{7f}' || "<>:\"|?*#".contains(c))
        || seg.ends_with('.') || seg.ends_with(' ') || is_windows_reserved(seg)) { return false; }
    !(segments[0].eq_ignore_ascii_case(".opencard")
        && segments.get(1).is_some_and(|s| s.eq_ignore_ascii_case("packages")))
}
fn normalize_segment(text: &str) -> Option<String> {
    let n = text.trim().to_lowercase(); normalize_key_slug(&n).filter(|slug| slug == &n)
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PackageQualifier { pub author: String, pub name: String, pub version: Option<String> }
pub fn parse_package_qualifier(value: &str) -> Option<PackageQualifier> {
    let text = value.trim(); if text.is_empty() { return None; }
    let (identity, version) = match text.rfind('@') {
        Some(i) => (&text[..i], Some(normalize_package_version(&text[i + 1..])?)), None => (text, None) };
    let segments: Vec<&str> = identity.split('/').collect();
    if segments.len() != 2 { return None; }
    Some(PackageQualifier { author: normalize_segment(segments[0])?, name: normalize_segment(segments[1])?, version })
}
/// scopedResourcePath.referenceSyntaxIsValid (minus the NFC segment check).
pub fn reference_syntax_is_valid(reference: &str) -> bool {
    let r = reference.trim();
    match r.find('#') { None => normalize_reference_path(r), Some(0) => normalize_reference_path(&r[1..]),
        Some(i) => parse_package_qualifier(&r[..i]).is_some() && normalize_reference_path(&r[i + 1..]) }
}
/// packageCoordinate.normalizePackageVersion: strip one leading v/V, strict semver.
pub fn normalize_package_version(value: &str) -> Option<String> {
    let t = value.trim();
    let trimmed = t.strip_prefix('v').or_else(|| t.strip_prefix('V')).unwrap_or(t);
    let num = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) && (s == "0" || !s.starts_with('0'));
    let ident = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    let (core_pre, build) = match trimmed.split_once('+') { Some((h, t)) => (h, Some(t)), None => (trimmed, None) };
    if build.is_some_and(|b| b.split('.').any(|p| !ident(p))) { return None; }
    let (core, pre) = match core_pre.split_once('-') { Some((h, t)) => (h, Some(t)), None => (core_pre, None) };
    if pre.is_some_and(|p| p.split('.').any(|x| !ident(x))) { return None; }
    let parts: Vec<&str> = core.split('.').collect();
    (parts.len() == 3 && parts.iter().all(|p| num(p))).then(|| trimmed.to_string())
}
fn has_ext_ci(path: &str, exts: &[&str]) -> bool {
    let lower = path.to_lowercase(); exts.iter().any(|e| lower.ends_with(&format!(".{e}")))
}
/// projectCover.normalizeProjectRelativeCoverPath.
pub fn normalize_project_relative_cover_path(value: &str) -> Option<String> {
    let normalized = value.trim().replace('\\', "/");
    let b = normalized.as_bytes();
    if normalized.is_empty() || normalized.starts_with('/') || (b.len() > 1 && b[1] == b':' && b[0].is_ascii_alphabetic()) { return None; }
    let segments: Vec<&str> = normalized.split('/').collect();
    if segments.iter().any(|s| s.is_empty() || *s == "." || *s == ".." || s.chars().any(|c| c < ' ' || c == '\u{7f}')) { return None; }
    Some(segments.join("/"))
}
pub const COVER_IMAGE_EXTENSIONS: [&str; 7] = ["png", "jpg", "jpeg", "webp", "avif", "gif", "svg"];
pub fn cover_image_extension(path: &str) -> Option<&'static str> {
    let file = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let (_, ext) = file.rsplit_once('.')?;
    if file.starts_with('.') || ext.is_empty() { return None; }
    COVER_IMAGE_EXTENSIONS.iter().find(|e| e.eq_ignore_ascii_case(ext)).copied()
}
pub fn is_project_cover_path(value: &str) -> bool {
    normalize_project_relative_cover_path(value).is_some_and(|p| cover_image_extension(&p).is_some())
}
#[derive(Clone, Debug, PartialEq, Eq)] pub enum RemoteResources { Deny, AllowAll, Allowlist(Vec<String>) }
/// projectMetadata.normalizeProjectAllowedHost.
pub fn normalize_allowed_host(value: &str) -> Option<String> {
    let host = value.trim().to_lowercase(); let host = host.strip_suffix('.').unwrap_or(&host);
    let (wild, base) = match host.strip_prefix("*.") { Some(r) => (true, r), None => (false, host) };
    let valid = !base.is_empty() && base.split('.').all(|l| (1..=63).contains(&l.len())
        && l.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') && !l.starts_with('-') && !l.ends_with('-'));
    if !valid { return None; }
    Some(if wild { format!("*.{base}") } else { base.to_string() })
}
/// parseRemoteResourcePolicy over the typed enum (the TS "deny/allow-all must
/// not carry allowedHosts" rule is unrepresentable here).
pub fn normalize_remote_resources(policy: &RemoteResources) -> Option<RemoteResources> {
    match policy { RemoteResources::Allowlist(hosts) => {
        let mut out: Vec<String> = Vec::new();
        for c in hosts { let h = normalize_allowed_host(c)?; if !out.contains(&h) { out.push(h); } }
        Some(RemoteResources::Allowlist(out)) }
        other => Some(other.clone()) }
}
/// editorResource.isRemoteResourceAllowed, host part only; callers must still
/// require an https: URL (that gating lives outside this module).
pub fn host_allowed(policy: Option<&RemoteResources>, hostname: &str) -> bool {
    match policy { None | Some(RemoteResources::Deny) => false, Some(RemoteResources::AllowAll) => true,
        Some(RemoteResources::Allowlist(hosts)) => {
            let host = ci(hostname); let host = host.strip_suffix('.').unwrap_or(&host);
            hosts.iter().any(|cand| { let a = ci(cand); let a = a.strip_suffix('.').unwrap_or(&a);
                match a.strip_prefix('*') { Some(suffix) => host.len() > suffix.len() && host.ends_with(suffix), None => host == a } }) } }
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ProjectProfile { pub name: Option<String>, pub description: Option<String>,
    pub version: Option<String>, pub author: Option<String>, pub cover: Option<String>,
    pub remote_resources: Option<RemoteResources>, pub default_dpi: Option<f64>, pub open_card_version: Option<String> }
impl ProjectProfile { pub fn effective_default_dpi(&self) -> f64 { self.default_dpi.unwrap_or(DEFAULT_PROJECT_DPI) } }
fn non_empty_field(v: &Option<String>) -> Option<String> { v.as_ref().filter(|s| !s.is_empty()).cloned() }
/// parseProjectMetadata over typed input: empty strings drop, bad cover/version
/// drop (not reject), bad remote policy rejects the whole profile.
pub fn normalize_project_profile(p: &ProjectProfile) -> Option<ProjectProfile> {
    let remote = match &p.remote_resources { Some(pol) => Some(normalize_remote_resources(pol)?), None => None };
    Some(ProjectProfile { name: non_empty_field(&p.name), description: non_empty_field(&p.description),
        version: non_empty_field(&p.version), author: non_empty_field(&p.author),
        cover: p.cover.as_deref().and_then(normalize_project_relative_cover_path), remote_resources: remote,
        default_dpi: p.default_dpi.filter(|d| d.is_finite() && *d > 0.0),
        open_card_version: p.open_card_version.as_deref().and_then(normalize_package_version) })
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectInformation { pub name: String, pub description: String, pub version: String }
pub fn to_project_information(p: &ProjectProfile) -> ProjectInformation {
    ProjectInformation { name: p.name.clone().unwrap_or_default(), description: p.description.clone().unwrap_or_default(),
        version: p.version.clone().unwrap_or_default() }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)] pub enum FontWeight { Light, Normal, Bold }
impl FontWeight { pub const ALL: [FontWeight; 3] = [Self::Light, Self::Normal, Self::Bold];
    pub fn as_str(self) -> &'static str { match self { Self::Light => "light", Self::Normal => "normal", Self::Bold => "bold" } }
    pub fn css_value(self) -> u16 { match self { Self::Light => 300, Self::Normal => 400, Self::Bold => 700 } }
    fn idx(self) -> usize { self as usize } }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)] pub enum FontStyle { Upright, Italic }
impl FontStyle { pub const ALL: [FontStyle; 2] = [Self::Upright, Self::Italic];
    pub fn as_str(self) -> &'static str { match self { Self::Upright => "upright", Self::Italic => "italic" } } }
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FontSlotFiles { pub upright: Option<String>, pub italic: Option<String> }
impl FontSlotFiles { pub fn get(&self, s: FontStyle) -> Option<&str> {
    match s { FontStyle::Upright => self.upright.as_deref(), FontStyle::Italic => self.italic.as_deref() } } }
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectFont { pub key: String, pub name: String, pub files: [Option<FontSlotFiles>; 3] }
impl ProjectFont {
    pub fn slot(&self, w: FontWeight) -> Option<&FontSlotFiles> { self.files[w.idx()].as_ref() }
    pub fn file_entries(&self) -> Vec<(FontWeight, FontStyle, String)> {
        FontWeight::ALL.iter().flat_map(|w| FontStyle::ALL.iter().filter_map(move |s|
            self.slot(*w).and_then(|slot| slot.get(*s)).map(|src| (*w, *s, src.to_string())))).collect() }
    pub fn sources(&self) -> Vec<String> { self.file_entries().into_iter().map(|e| e.2).collect() }
    pub fn is_empty(&self) -> bool { self.sources().is_empty() }
}
fn normalize_font_source(v: &str) -> Option<String> {
    let s = v.trim(); (reference_syntax_is_valid(s) && has_ext_ci(s, &["woff", "woff2", "ttf", "otf"])).then(|| s.to_string())
}
pub fn normalize_project_font(f: &ProjectFont) -> Option<ProjectFont> {
    if !is_key_slug(&f.key) || f.name.trim().is_empty() { return None; }
    let mut files: [Option<FontSlotFiles>; 3] = Default::default();
    for w in FontWeight::ALL { let Some(slot) = f.slot(w) else { continue };
        let cleaned = FontSlotFiles { upright: slot.upright.as_deref().and_then(normalize_font_source),
            italic: slot.italic.as_deref().and_then(normalize_font_source) };
        if cleaned.upright.is_some() || cleaned.italic.is_some() { files[w.idx()] = Some(cleaned); } }
    let out = ProjectFont { key: f.key.clone(), name: f.name.trim().to_string(), files };
    (!out.is_empty()).then_some(out)
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct UnicodeRange { pub start: u32, pub end: u32 }
pub const MAX_UNICODE_CODE_POINT: u32 = 0x10_FFFF;
const SURROGATE_START: u32 = 0xD800; const SURROGATE_END: u32 = 0xDFFF;
/// normalizeUnicodeRanges: any invalid item rejects all; surrogate spans split
/// out, then sort + merge adjacent (start <= prev.end + 1).
pub fn normalize_unicode_ranges(value: &[(i64, i64)]) -> Option<Vec<UnicodeRange>> {
    if value.is_empty() { return None; }
    let mut ranges = Vec::new();
    for &(start, end) in value {
        if start < 0 || end > i64::from(MAX_UNICODE_CODE_POINT) || start > end { return None; }
        let (start, end) = (start as u32, end as u32);
        if start < SURROGATE_START { ranges.push(UnicodeRange { start, end: end.min(SURROGATE_START - 1) }); }
        if end > SURROGATE_END { ranges.push(UnicodeRange { start: start.max(SURROGATE_END + 1), end }); } }
    let merged = merge_unicode_ranges(&ranges); (!merged.is_empty()).then_some(merged)
}
pub fn merge_unicode_ranges(ranges: &[UnicodeRange]) -> Vec<UnicodeRange> {
    let mut sorted = ranges.to_vec(); sorted.sort(); let mut merged: Vec<UnicodeRange> = Vec::new();
    for r in sorted { match merged.last_mut() { Some(prev) if r.start <= prev.end.saturating_add(1) =>
        prev.end = prev.end.max(r.end), _ => merged.push(r) } }
    merged
}
/// projectFontCoverage.subtractUnicodeRanges.
pub fn subtract_unicode_ranges(source: &[UnicodeRange], excluded: &[UnicodeRange]) -> Vec<UnicodeRange> {
    let mut remaining = source.to_vec();
    for blocked in excluded { remaining = remaining.into_iter().flat_map(|range| {
        if blocked.end < range.start || blocked.start > range.end { return vec![range]; }
        let mut pieces = Vec::new();
        if blocked.start > range.start { pieces.push(UnicodeRange { start: range.start, end: blocked.start - 1 }); }
        if blocked.end < range.end { pieces.push(UnicodeRange { start: blocked.end + 1, end: range.end }); }
        pieces }).collect(); }
    remaining
}
pub fn unicode_range_contains(ranges: Option<&[UnicodeRange]>, cp: u32) -> bool {
    ranges.is_none_or(|rs| rs.iter().any(|r| cp >= r.start && cp <= r.end))
}
pub fn format_unicode_ranges(ranges: Option<&[UnicodeRange]>) -> String {
    ranges.map(|rs| rs.iter().map(|r| if r.start == r.end { format!("U+{:X}", r.start) }
        else { format!("U+{:X}-{:X}", r.start, r.end) }).collect::<Vec<_>>().join(", ")).unwrap_or_default()
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FontCompositionMember { pub font_key: String, pub ranges: Option<Vec<UnicodeRange>> }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectFontComposition { pub key: String, pub name: String, pub members: Vec<FontCompositionMember> }
fn normalize_composition_member(m: &FontCompositionMember) -> Option<FontCompositionMember> {
    if !is_key_slug(&m.font_key) { return None; }
    let ranges = match &m.ranges { None => None, Some(rs) => Some(normalize_unicode_ranges(
        &rs.iter().map(|r| (i64::from(r.start), i64::from(r.end))).collect::<Vec<_>>())?) };
    Some(FontCompositionMember { font_key: m.font_key.clone(), ranges })
}
pub fn normalize_project_font_composition(c: &ProjectFontComposition) -> Option<ProjectFontComposition> {
    if !is_key_slug(&c.key) || c.name.trim().is_empty() { return None; }
    Some(ProjectFontComposition { key: c.key.clone(), name: c.name.trim().to_string(),
        members: c.members.iter().filter_map(normalize_composition_member).collect() })
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FontRegistryDocument { pub families: Vec<ProjectFont>, pub compositions: Vec<ProjectFontComposition> }
/// parseProjectFontRegistry: invalid drop; keys dedupe case-insensitively
/// across families first, then compositions sharing the same key set.
pub fn normalize_font_registry(families: &[ProjectFont], comps: &[ProjectFontComposition]) -> FontRegistryDocument {
    let mut seen = HashSet::new();
    let families = families.iter().filter_map(normalize_project_font).filter(|f| seen.insert(ci(&f.key))).collect();
    let compositions = comps.iter().filter_map(normalize_project_font_composition).filter(|c| seen.insert(ci(&c.key))).collect();
    FontRegistryDocument { families, compositions }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CustomBlockEntry { pub key: String, pub source: String }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CustomBlockCollection { pub key: String, pub name: String, pub blocks: Vec<CustomBlockEntry> }
fn normalize_block_source(v: &str) -> Option<String> {
    let s = v.trim().replace('\\', "/");
    (s.to_lowercase().ends_with(".ocblock") && reference_syntax_is_valid(&s)).then_some(s)
}
pub fn normalize_custom_block_entry(e: &CustomBlockEntry) -> Option<CustomBlockEntry> {
    let key = normalize_key_slug(&e.key)?; if !is_key_slug(&key) { return None; }
    Some(CustomBlockEntry { key, source: normalize_block_source(&e.source)? })
}
pub fn normalize_custom_block_collection(c: &CustomBlockCollection) -> Option<CustomBlockCollection> {
    let key = normalize_key_slug(&c.key)?; let name = c.name.trim();
    if !is_key_slug(&key) || name.is_empty() { return None; }
    let mut seen = HashSet::new();
    let blocks = c.blocks.iter().filter_map(normalize_custom_block_entry).filter(|e| seen.insert(ci(&e.key))).collect();
    Some(CustomBlockCollection { key, name: name.to_string(), blocks })
}
pub fn normalize_custom_block_registry(cs: &[CustomBlockCollection]) -> Vec<CustomBlockCollection> {
    let mut seen = HashSet::new();
    cs.iter().filter_map(normalize_custom_block_collection).filter(|c| seen.insert(ci(&c.key))).collect()
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum IconTint { #[default] Context, Original }
impl IconTint { pub fn as_str(self) -> &'static str { match self { Self::Context => "context", Self::Original => "original" } }
    pub fn from_str(s: &str) -> Option<Self> { match s { "context" => Some(Self::Context),
        "original" => Some(Self::Original), _ => None } } }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct IconCrop { pub x: u32, pub y: u32, pub w: u32, pub h: u32 }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectIcon { pub icon_key: String, pub name: String, pub source: String, pub tint: IconTint,
    pub pixelated: Option<bool>, pub crop: Option<IconCrop> }
pub fn is_vector_icon_source(s: &str) -> bool { has_ext_ci(s, &["svg"]) }
pub fn is_raster_icon_source(s: &str) -> bool { !is_vector_icon_source(s) }
pub fn normalize_icon_source(v: &str) -> Option<String> {
    let s = v.trim();
    (reference_syntax_is_valid(s) && has_ext_ci(s, &["svg", "png", "jpg", "jpeg", "webp"])).then(|| s.to_string())
}
pub fn normalize_icon_directory(v: &str) -> Option<String> {
    let d = v.trim().replace('\\', "/"); let d = d.trim_matches('/').to_string(); let b = d.as_bytes();
    if d.is_empty() || d.starts_with("//") || (b.len() > 2 && b[1] == b':' && b[0].is_ascii_alphabetic() && b[2] == b'/') { return None; }
    if d.split('/').any(|s| s == "." || s == ".." || s.chars().any(|c| c < ' ' || c == '\u{7f}')) { return None; }
    Some(d)
}
/// parseProjectIcon: kind-inapplicable fields drop (vector: pixelated/crop,
/// tint defaults to context), raster forces original, bad crop rejects.
pub fn normalize_project_icon(icon: &ProjectIcon) -> Option<ProjectIcon> {
    if !is_key_slug(&icon.icon_key) { return None; }
    let source = normalize_icon_source(&icon.source)?;
    let base = ProjectIcon { icon_key: icon.icon_key.clone(), name: icon.name.clone(), source: source.clone(),
        tint: icon.tint, pixelated: None, crop: None };
    if is_vector_icon_source(&source) { return Some(base); }
    if icon.crop.is_some_and(|c| c.w == 0 || c.h == 0) { return None; }
    Some(ProjectIcon { tint: IconTint::Original, pixelated: icon.pixelated, crop: icon.crop, ..base })
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectIconSeries { pub name: String, pub key: String, pub icons: Vec<ProjectIcon> }
pub fn project_icon_set_directory(key: &str) -> String { format!("{PROJECT_ICON_DIRECTORY_PATH}/{key}") }
/// parseProjectIconSetManifest: folder name is the key, sources folder-relative;
/// unusable entries skip instead of failing the whole set.
pub fn normalize_icon_set_manifest(key: &str, name: &str, icons: &[ProjectIcon]) -> Option<ProjectIconSeries> {
    if !is_key_slug(key) || name.trim().is_empty() { return None; }
    let parsed = icons.iter().filter_map(|icon| { let rel = icon.source.trim();
        if rel.contains('\\') || rel.split('/').any(|s| s.is_empty() || s == "." || s == ".." || s.contains('#')) { return None; }
        let mut full = icon.clone(); full.source = format!("{}/{rel}", project_icon_set_directory(key));
        normalize_project_icon(&full) }).collect();
    Some(ProjectIconSeries { name: name.trim().to_string(), key: key.to_string(), icons: parsed })
}
pub fn icon_source_within_set(key: &str, source: &str) -> Option<String> {
    let prefix = format!("{}/", project_icon_set_directory(key));
    source.to_lowercase().starts_with(&prefix.to_lowercase()).then(|| source[prefix.len()..].to_string())
}
pub fn is_dictionary_record_key(s: &str) -> bool {
    !s.is_empty() && !s.as_bytes()[0].is_ascii_digit()
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.' || b == b'-')
}
pub fn is_dictionary_language_key(s: &str) -> bool {
    let mut seg = s.split(['-', '_']); let first = seg.next().unwrap_or("");
    if !(2..=8).contains(&first.len()) || !first.bytes().all(|b| b.is_ascii_alphabetic()) { return false; }
    seg.all(|x| (2..=8).contains(&x.len()) && x.bytes().all(|b| b.is_ascii_alphanumeric()))
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectDictionary { pub active: Option<String>, pub base: Vec<(String, String)>,
    pub languages: Vec<(String, Vec<(String, String)>)> }
fn validate_record(entries: &[(String, String)], ok: fn(&str) -> bool) -> Option<Vec<(String, String)>> {
    if has_ci_duplicate(entries.iter().map(|(k, _)| k.as_str())) || entries.iter().any(|(k, _)| !ok(k)) { return None; }
    Some(entries.to_vec())
}
/// parseProjectDictionary: bad keys/dups/orphan overrides reject all; override
/// keys are rewritten to the base key's casing.
pub fn normalize_project_dictionary(d: &ProjectDictionary) -> Option<ProjectDictionary> {
    let active = match &d.active { None => None, Some(a) if a.is_empty() => None,
        Some(a) if is_dictionary_language_key(a) => Some(a.clone()), Some(_) => return None };
    let base = validate_record(&d.base, is_dictionary_record_key)?;
    if has_ci_duplicate(d.languages.iter().map(|(k, _)| k.as_str())) { return None; }
    if d.languages.iter().any(|(k, _)| !is_dictionary_language_key(k)) { return None; }
    let base_by_ci: HashMap<String, String> = base.iter().map(|(k, _)| (ci(k), k.clone())).collect();
    let mut languages = Vec::new();
    for (key, overrides) in &d.languages {
        let mut canonical = Vec::new();
        for (k, v) in validate_record(overrides, is_dictionary_record_key)? {
            canonical.push((base_by_ci.get(&ci(&k))?.clone(), v)); }
        languages.push((key.clone(), canonical));
    }
    Some(ProjectDictionary { active, base, languages })
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)] pub enum DictionaryWarning { ActiveLanguageMissing }
impl DictionaryWarning { pub fn as_str(self) -> &'static str { "active-language-missing" } }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DictionaryResolution { pub values: Vec<(String, String)>, pub warning: Option<DictionaryWarning> }
fn primary_language(key: &str) -> String { ci(key.split(['-', '_']).next().unwrap_or(key)) }
fn apply_overrides(values: &mut Vec<(String, String)>, overrides: &[(String, String)]) {
    for (k, v) in overrides { match values.iter_mut().find(|(ek, _)| ek == k) {
        Some(slot) => slot.1 = v.clone(), None => values.push((k.clone(), v.clone())) } }
}
/// resolveProjectDictionary: active wins exactly (no primary fallback);
/// otherwise exact then primary-language match on the interface language.
pub fn resolve_project_dictionary(d: &ProjectDictionary, iface: Option<&str>) -> DictionaryResolution {
    let mut values = d.base.clone();
    let exact = |lang: &str| d.languages.iter().find(|(k, _)| k.eq_ignore_ascii_case(lang)).map(|(_, v)| v);
    if let Some(active) = &d.active { return match exact(active) {
        Some(o) => { apply_overrides(&mut values, o); DictionaryResolution { values, warning: None } }
        None => DictionaryResolution { values, warning: Some(DictionaryWarning::ActiveLanguageMissing) } }; }
    let chosen = iface.and_then(|lang| exact(lang).or_else(||
        d.languages.iter().find(|(k, _)| primary_language(k) == primary_language(lang)).map(|(_, v)| v)));
    if let Some(o) = chosen { apply_overrides(&mut values, o); }
    DictionaryResolution { values, warning: None }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ExportPaperSize { A3, A4, A5, B5, Letter, Legal, Tabloid, Custom }
impl ExportPaperSize { pub fn dimensions_mm(self) -> Option<(f64, f64)> { Some(match self {
    Self::A3 => (297.0, 420.0), Self::A4 => (210.0, 297.0), Self::A5 => (148.0, 210.0), Self::B5 => (176.0, 250.0),
    Self::Letter => (215.9, 279.4), Self::Legal => (215.9, 355.6), Self::Tabloid => (279.4, 431.8), Self::Custom => return None }) } }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum PageRegion { Lt, Ct, Rt, Lc, Cc, Rc, Lb, Cb, Rb }
impl PageRegion { pub const ALL: [PageRegion; 9] =
        [Self::Lt, Self::Ct, Self::Rt, Self::Lc, Self::Cc, Self::Rc, Self::Lb, Self::Cb, Self::Rb];
    pub fn as_str(self) -> &'static str { match self { Self::Lt => "lt", Self::Ct => "ct", Self::Rt => "rt", Self::Lc => "lc",
        Self::Cc => "cc", Self::Rc => "rc", Self::Lb => "lb", Self::Cb => "cb", Self::Rb => "rb" } }
    pub fn from_str(s: &str) -> Option<Self> { Self::ALL.into_iter().find(|r| r.as_str() == s) }
    fn idx(self) -> usize { Self::ALL.iter().position(|r| *r == self).unwrap_or(4) } }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum ExportTextAlign { Start, Center, End, #[default] Justify }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum ExportVerticalAlign { Top, #[default] Center, Bottom }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExportRegion { pub content: String, pub text_align: ExportTextAlign, pub vertical_align: ExportVerticalAlign }
pub fn create_export_region(region: PageRegion) -> ExportRegion {
    let text_align = match region.as_str().as_bytes()[0] { b'l' => ExportTextAlign::Start,
        b'r' => ExportTextAlign::End, _ => ExportTextAlign::Center };
    ExportRegion { content: String::new(), text_align, vertical_align: ExportVerticalAlign::Center }
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum PaperOrientation { #[default] Portrait, Landscape }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum PaperPlacement { #[default] Center, TopLeft, Distribute }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum PaperDuplex { #[default] None, LongEdge, ShortEdge }
#[derive(Clone, Debug, PartialEq)]
pub struct ExportPaper { pub size: ExportPaperSize, pub width: f64, pub height: f64, pub orientation: PaperOrientation,
    pub margin_top: f64, pub margin_right: f64, pub margin_bottom: f64, pub margin_left: f64,
    pub gap_x: f64, pub gap_y: f64, pub columns: u32, pub rows: u32, pub placement: PaperPlacement,
    pub crop_marks: bool, pub duplex: PaperDuplex, pub regions: [Option<ExportRegion>; 9] }
pub fn create_export_paper() -> ExportPaper {
    ExportPaper { size: ExportPaperSize::A4, width: 210.0, height: 297.0, orientation: PaperOrientation::Portrait,
        margin_top: 10.0, margin_right: 10.0, margin_bottom: 10.0, margin_left: 10.0, gap_x: 0.0, gap_y: 0.0,
        columns: 0, rows: 0, placement: PaperPlacement::Center, crop_marks: true, duplex: PaperDuplex::None, regions: Default::default() }
}
fn export_length(value: f64, fallback: f64, min: f64) -> f64 { if value.is_finite() && value >= min { value } else { fallback } }
pub fn normalize_export_paper(p: &ExportPaper) -> ExportPaper {
    ExportPaper { size: p.size, width: export_length(p.width, 210.0, 1.0), height: export_length(p.height, 297.0, 1.0),
        orientation: p.orientation, margin_top: export_length(p.margin_top, 10.0, 0.0),
        margin_right: export_length(p.margin_right, 10.0, 0.0), margin_bottom: export_length(p.margin_bottom, 10.0, 0.0),
        margin_left: export_length(p.margin_left, 10.0, 0.0), gap_x: export_length(p.gap_x, 0.0, 0.0),
        gap_y: export_length(p.gap_y, 0.0, 0.0),
        columns: export_length(p.columns as f64, 0.0, 0.0).floor() as u32,
        rows: export_length(p.rows as f64, 0.0, 0.0).floor() as u32,
        placement: p.placement, crop_marks: p.crop_marks, duplex: p.duplex, regions: p.regions.clone() }
}
impl ExportPaper { pub fn region(&self, r: PageRegion) -> Option<&ExportRegion> { self.regions[r.idx()].as_ref() } }
#[derive(Clone, Copy, Debug, PartialEq, Eq)] pub enum ExportFaces { Front, Back, Both }
#[derive(Clone, Copy, Debug, PartialEq, Eq)] pub enum ExportImageFormat { Png, Jpeg }
#[derive(Clone, Copy, Debug, PartialEq, Eq)] pub enum ExportImageRuleKind { Images, Objects }
#[derive(Clone, Debug, PartialEq)]
pub enum ExportRule { Images { kind: ExportImageRuleKind, file_name: String, format: ExportImageFormat,
        quality: f64, dpi: f64, faces: ExportFaces },
    Pdf { file_name: String, dpi: f64, faces: ExportFaces, use_amount: bool, paper: ExportPaper } }
pub const DEFAULT_EXPORT_OUTPUT_DIRECTORY: &str = "exports";
pub fn default_export_file_name(kind: ExportImageRuleKind) -> &'static str {
    match kind { ExportImageRuleKind::Images => "{{document:file}}_{{card:name}}_{{face:key}}",
        ExportImageRuleKind::Objects => "{{document:file}}_{{card:name}}" } }
pub fn create_default_export_rule(kind: ExportImageRuleKind) -> ExportRule {
    ExportRule::Images { kind, file_name: default_export_file_name(kind).to_string(), format: ExportImageFormat::Png,
        quality: 0.92, dpi: 300.0, faces: ExportFaces::Both } }
pub fn normalize_export_rule(rule: &ExportRule) -> ExportRule {
    match rule { ExportRule::Images { kind, file_name, format, quality, dpi, faces } => ExportRule::Images {
            kind: *kind, file_name: file_name.clone(), format: *format, quality: export_length(*quality, 0.92, 0.1).min(1.0),
            dpi: export_length(*dpi, 300.0, 72.0), faces: *faces },
        ExportRule::Pdf { file_name, dpi, faces, use_amount, paper } => ExportRule::Pdf { file_name: file_name.clone(),
            dpi: export_length(*dpi, 300.0, 72.0), faces: *faces, use_amount: *use_amount, paper: normalize_export_paper(paper) } }
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum ExportWatermarkDensity { Sparse, #[default] Normal, Dense }
#[derive(Clone, Debug, PartialEq)]
pub struct ExportWatermark { pub enabled: bool, pub text: String, pub angle: f64,
    pub density: ExportWatermarkDensity, pub opacity: f64, pub size: f64, pub color: String }
pub fn create_export_watermark() -> ExportWatermark {
    ExportWatermark { enabled: false, text: String::new(), angle: -30.0, density: ExportWatermarkDensity::Normal,
        opacity: 0.15, size: 6.0, color: "#808080".to_string() } }
pub fn normalize_export_watermark(w: &ExportWatermark) -> ExportWatermark {
    ExportWatermark { enabled: w.enabled, text: w.text.clone(), angle: if w.angle.is_finite() { w.angle } else { -30.0 },
        density: w.density, opacity: export_length(w.opacity, 0.15, 0.0).min(1.0),
        size: export_length(w.size, 6.0, 1.0), color: w.color.clone() } }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum ExportSelection { Instances, Blueprint, #[default] BlueprintAndInstances }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum ExportOutputConflict { #[default] Replace, Skip }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub enum ExportErrorPolicy { #[default] Continue, Stop }
#[derive(Clone, Debug, PartialEq)]
pub struct ExportOutput { pub directory: String, pub conflict: ExportOutputConflict, pub open_folder: bool }
#[derive(Clone, Debug, PartialEq)]
pub struct ExportProfile { pub id: String, pub name: String, pub documents: Vec<String>, pub selection: ExportSelection,
    pub rule: ExportRule, pub output: ExportOutput, pub error_policy: ExportErrorPolicy,
    pub watermark: ExportWatermark, pub advanced: bool }
/// parseExportProfiles per-profile rules. The TS id is a host-generated UUID
/// stem; here the caller supplies it.
pub fn normalize_export_profile(p: &ExportProfile) -> ExportProfile {
    let mut seen = HashSet::new();
    let documents = p.documents.iter().filter(|d| !d.trim().is_empty() && seen.insert((*d).clone())).cloned().collect();
    ExportProfile { id: p.id.clone(), name: p.name.clone(), documents, selection: p.selection,
        rule: normalize_export_rule(&p.rule), output: p.output.clone(), error_policy: p.error_policy,
        watermark: normalize_export_watermark(&p.watermark), advanced: p.advanced }
}
pub fn create_export_profile(id: String, name: String) -> ExportProfile {
    ExportProfile { id, name, documents: vec!["**/*.ocdocument".to_string()], selection: ExportSelection::BlueprintAndInstances,
        rule: create_default_export_rule(ExportImageRuleKind::Images),
        output: ExportOutput { directory: DEFAULT_EXPORT_OUTPUT_DIRECTORY.to_string(),
            conflict: ExportOutputConflict::Replace, open_folder: true },
        error_policy: ExportErrorPolicy::Continue, watermark: create_export_watermark(), advanced: false }
}
#[cfg(test)]
mod tests {
    use super::*; fn s(v: &str) -> String { v.to_string() }
    #[test] fn allowed_hosts() {
        assert_eq!(normalize_allowed_host(" Images.Example.com. ").as_deref(), Some("images.example.com"));
        assert_eq!(normalize_allowed_host("*.CDN.example.com").as_deref(), Some("*.cdn.example.com"));
        assert_eq!(normalize_allowed_host("-bad.com"), None); assert_eq!(normalize_allowed_host("https://example.com/x.png"), None);
        let pol = RemoteResources::Allowlist(vec![s("images.example.com"), s("*.cdn.example.com")]);
        assert!(host_allowed(Some(&pol), "images.example.com") && host_allowed(Some(&pol), "a.b.cdn.example.com"));
        assert!(!host_allowed(Some(&pol), "cdn.example.com") && !host_allowed(None, "images.example.com"));
        assert!(!host_allowed(Some(&RemoteResources::Deny), "x.example") && host_allowed(Some(&RemoteResources::AllowAll), "x.example"));
        let bad = RemoteResources::Allowlist(vec![s("ok.example"), s("bad host!")]);
        assert_eq!(normalize_remote_resources(&bad), None);
        let dup = RemoteResources::Allowlist(vec![s("OK.example."), s("ok.example")]);
        assert_eq!(normalize_remote_resources(&dup), Some(RemoteResources::Allowlist(vec![s("ok.example")])));
    }
    #[test] fn profile_and_cover() {
        let p = ProjectProfile { name: Some(s("")), description: Some(s("d")), cover: Some(s("covers\\main.png")),
            open_card_version: Some(s("v1.2.3")), remote_resources: Some(RemoteResources::AllowAll), ..Default::default() };
        let out = normalize_project_profile(&p).unwrap();
        assert_eq!(out.name, None); assert_eq!(out.cover.as_deref(), Some("covers/main.png"));
        assert_eq!(out.open_card_version.as_deref(), Some("1.2.3")); assert_eq!(out.effective_default_dpi(), 300.0);
        assert_eq!(normalize_package_version("1.02.3"), None);
        assert_eq!(normalize_package_version("1.2.3-beta.1+build"), Some(s("1.2.3-beta.1+build")));
        let bad = ProjectProfile { cover: Some(s("../secret.png")), ..Default::default() };
        assert_eq!(normalize_project_profile(&bad).unwrap().cover, None);
        assert!(is_project_cover_path("img/cover.PNG") && !is_project_cover_path("img/cover.txt"));
        assert_eq!(to_project_information(&out).description, "d");
    }
    #[test] fn font_slots() {
        let font = ProjectFont { key: s("brand"), name: s(" Brand "), files: [
            Some(FontSlotFiles { upright: Some(s("fonts/brand.woff2")), italic: None }), None,
            Some(FontSlotFiles { upright: Some(s("fonts/brand-bold.ttf")), italic: Some(s("fonts/brand-bold-italic.otf")) }) ] };
        let out = normalize_project_font(&font).unwrap();
        assert_eq!(out.name, "Brand");
        assert_eq!(out.sources(), vec!["fonts/brand.woff2", "fonts/brand-bold.ttf", "fonts/brand-bold-italic.otf"]);
        assert_eq!(out.file_entries()[1], (FontWeight::Bold, FontStyle::Upright, s("fonts/brand-bold.ttf")));
        assert_eq!(FontWeight::Bold.css_value(), 700);
        let bad = ProjectFont { key: s("Brand"), ..font.clone() }; assert_eq!(normalize_project_font(&bad), None);
        let wrong = ProjectFont { files: [Some(FontSlotFiles { upright: Some(s("a.exe")), italic: None }), None, None], ..font };
        assert_eq!(normalize_project_font(&wrong), None);
    }
    #[test] fn unicode_ranges() {
        assert_eq!(normalize_unicode_ranges(&[(10, 20), (21, 25), (0, 5)]).unwrap(),
            vec![UnicodeRange { start: 0, end: 5 }, UnicodeRange { start: 10, end: 25 }]);
        assert_eq!(normalize_unicode_ranges(&[(0xD000, 0xE010)]).unwrap(),
            vec![UnicodeRange { start: 0xD000, end: 0xD7FF }, UnicodeRange { start: 0xE000, end: 0xE010 }]);
        assert_eq!(normalize_unicode_ranges(&[(0xD800, 0xDFFF)]), None);
        assert_eq!(normalize_unicode_ranges(&[(5, 1)]), None); assert_eq!(normalize_unicode_ranges(&[(0, 0x110000)]), None);
        let cut = subtract_unicode_ranges(&[UnicodeRange { start: 1, end: 10 }],
            &[UnicodeRange { start: 3, end: 5 }, UnicodeRange { start: 8, end: 12 }]);
        assert_eq!(cut, vec![UnicodeRange { start: 1, end: 2 }, UnicodeRange { start: 6, end: 7 }]);
        assert!(unicode_range_contains(None, 65) && !unicode_range_contains(Some(&cut), 3));
        assert_eq!(format_unicode_ranges(Some(&[UnicodeRange { start: 0x41, end: 0x41 }, UnicodeRange { start: 0x4E00, end: 0x9FFF }])),
            "U+41, U+4E00-9FFF");
    }
    #[test] fn font_registry_dedupe() {
        let font = |k: &str| ProjectFont { key: s(k), name: s("N"), files: [
            Some(FontSlotFiles { upright: Some(s("f.ttf")), italic: None }), None, None] };
        let comp = ProjectFontComposition { key: s("brand"), name: s("C"), members: vec![] };
        let doc = normalize_font_registry(&[font("brand"), font("brand")], &[comp]);
        assert_eq!((doc.families.len(), doc.compositions.len()), (1, 0));
    }
    #[test] fn custom_blocks() {
        let input = vec![CustomBlockCollection { key: s("Hero"), name: s(" Heroes "), blocks: vec![
            CustomBlockEntry { key: s("Card"), source: s("blocks\\hero.ocblock") },
            CustomBlockEntry { key: s("card"), source: s("blocks/dup.ocblock") },
            CustomBlockEntry { key: s("bad"), source: s("blocks/bad.txt") } ] }];
        let out = normalize_custom_block_registry(&input);
        assert_eq!(out.len(), 1); assert_eq!(out[0].key, "hero"); assert_eq!(out[0].name, "Heroes");
        assert_eq!(out[0].blocks, vec![CustomBlockEntry { key: s("card"), source: s("blocks/hero.ocblock") }]);
    }
    #[test] fn icons() {
        let vector = ProjectIcon { icon_key: s("star"), name: s("Star"), source: s("icons/star.svg"),
            tint: IconTint::Original, pixelated: Some(true), crop: Some(IconCrop { x: 0, y: 0, w: 8, h: 8 }) };
        let out = normalize_project_icon(&vector).unwrap();
        assert_eq!((out.tint, out.pixelated, out.crop), (IconTint::Original, None, None));
        let raster = ProjectIcon { icon_key: s("px"), name: s("Px"), source: s("icons/px.png"),
            tint: IconTint::Context, pixelated: Some(true), crop: Some(IconCrop { x: 4, y: 4, w: 0, h: 8 }) };
        assert_eq!(normalize_project_icon(&raster), None);
        let ok = ProjectIcon { crop: Some(IconCrop { x: 4, y: 4, w: 16, h: 16 }), ..raster };
        let out = normalize_project_icon(&ok).unwrap();
        assert_eq!((out.tint, out.pixelated), (IconTint::Original, Some(true)));
        assert!(is_raster_icon_source("a/b.JPG") && IconTint::from_str("context") == Some(IconTint::Context));
        assert_eq!(normalize_icon_directory(" icons\\set1/ ").as_deref(), Some("icons/set1"));
        assert_eq!(normalize_icon_directory("../outside"), None);
    }
    #[test] fn icon_set_manifest() {
        let icons = vec![
            ProjectIcon { icon_key: s("a"), name: s("A"), source: s("star.svg"), tint: IconTint::Context, pixelated: None, crop: None },
            ProjectIcon { icon_key: s("b"), name: s("B"), source: s("../evil.svg"), tint: IconTint::Context,
                pixelated: None, crop: None } ];
        let set = normalize_icon_set_manifest("main", " Main ", &icons).unwrap();
        assert_eq!(set.icons.len(), 1); assert_eq!(set.icons[0].source, ".opencard/icons/main/star.svg");
        assert_eq!(icon_source_within_set("main", ".opencard/icons/main/star.svg").as_deref(), Some("star.svg"));
        assert_eq!(icon_source_within_set("main", ".opencard/icons/other/star.svg"), None);
    }
    #[test] fn dictionary() {
        assert!(is_dictionary_record_key("title_1") && !is_dictionary_record_key("1title"));
        assert!(is_dictionary_language_key("en-US") && !is_dictionary_language_key("e") && !is_dictionary_language_key("en-"));
        let dict = ProjectDictionary { active: None, base: vec![(s("Title"), s("Base")), (s("Body"), s("Text"))],
            languages: vec![(s("en"), vec![(s("title"), s("Hello"))])] };
        let normalized = normalize_project_dictionary(&dict).unwrap();
        assert_eq!(normalized.languages[0].1[0].0, "Title");
        let resolved = resolve_project_dictionary(&normalized, Some("en-US"));
        assert_eq!((resolved.values[0].1.as_str(), resolved.warning), ("Hello", None));
        let orphan = ProjectDictionary { base: dict.base.clone(),
            languages: vec![(s("fr"), vec![(s("Nope"), s("x"))])], ..Default::default() };
        assert_eq!(normalize_project_dictionary(&orphan), None);
        let dup = ProjectDictionary { base: vec![(s("A"), s("1")), (s("a"), s("2"))], ..Default::default() };
        assert_eq!(normalize_project_dictionary(&dup), None);
    }
    #[test] fn dictionary_active_missing() {
        let dict = ProjectDictionary { active: Some(s("fr-CA")), base: vec![(s("Title"), s("Base"))],
            languages: vec![(s("fr"), vec![(s("Title"), s("Bonjour"))])] };
        let resolved = resolve_project_dictionary(&dict, None);
        assert_eq!(resolved.values[0].1, "Base");
        assert_eq!(resolved.warning, Some(DictionaryWarning::ActiveLanguageMissing));
        assert_eq!(DictionaryWarning::ActiveLanguageMissing.as_str(), "active-language-missing");
    }
    #[test] fn export_profile() {
        assert_eq!(create_export_paper().size.dimensions_mm(), Some((210.0, 297.0)));
        assert_eq!(ExportPaperSize::Tabloid.dimensions_mm(), Some((279.4, 431.8)));
        assert_eq!(ExportPaperSize::Custom.dimensions_mm(), None);
        assert_eq!(create_export_region(PageRegion::Lt).text_align, ExportTextAlign::Start);
        assert_eq!(create_export_region(PageRegion::Rb).text_align, ExportTextAlign::End);
        assert_eq!(create_export_region(PageRegion::Cc).vertical_align, ExportVerticalAlign::Center);
        assert_eq!(PageRegion::from_str("rb"), Some(PageRegion::Rb));
        let low = ExportRule::Images { kind: ExportImageRuleKind::Images, file_name: s("x"),
            format: ExportImageFormat::Png, quality: 2.0, dpi: 10.0, faces: ExportFaces::Front };
        match normalize_export_rule(&low) { ExportRule::Images { quality, dpi, .. } =>
            assert_eq!((quality, dpi), (1.0, 300.0)), _ => panic!("images rule expected") }
        let mut profile = create_export_profile(s("profile-1"), s("Cards"));
        profile.documents = vec![s("a.ocdocument"), s("a.ocdocument"), s("  "), s("b.ocdocument")];
        let normalized = normalize_export_profile(&profile);
        assert_eq!(normalized.documents, vec!["a.ocdocument", "b.ocdocument"]);
        assert_eq!(normalized.output.directory, "exports");
        let wm = normalize_export_watermark(&ExportWatermark { opacity: 2.0, size: 0.0, angle: f64::NAN, ..create_export_watermark() });
        assert_eq!((wm.opacity, wm.size, wm.angle), (1.0, 6.0, -30.0));
        let bad_paper = normalize_export_paper(&ExportPaper { width: 0.0, ..create_export_paper() });
        assert_eq!((bad_paper.width, bad_paper.height), (210.0, 297.0));
    }
}

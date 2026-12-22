//! Lossless JSON CST over raw bytes (`Source + SpanIndex + Splice`, §3.4).
//! Strict JSON only: no comments, trailing commas, or BOM. Original bytes
//! live verbatim in `Arc<[u8]>`; parsing indexes every value/key span so
//! edits splice single ranges and leave all other bytes (unknown fields,
//! key order, LF/CRLF, trailing newline) untouched. The inverse of a splice
//! restores the original byte-for-byte.

use std::error::Error;
use std::fmt;
use std::sync::Arc;

pub const MAX_DEPTH: usize = 128;

/// Byte range `[start, end)` into [`Source::as_bytes`].
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct Span { pub start: usize, pub end: usize }
impl Span {
    pub const fn new(start: usize, end: usize) -> Self { Self { start, end } }
    pub const fn len(&self) -> usize { self.end - self.start }
}

/// On-disk family; drives trailing-LF policy for new files. New
/// `.ocdocument` has no trailing newline (plain `JSON.stringify(doc, null, 2)`,
/// storage.ts:17); new `.ocstate`/`.ocblock`/`.opencard/exports/*.json` end
/// with exactly one LF. Existing files always keep their original ending.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum FileKind { OcDocument, OcState, OcBlock, ExportJson, Other }
impl FileKind {
    pub fn from_path(path: &str) -> Self {
        let lower = path.replace('\\', "/").to_ascii_lowercase();
        if lower.ends_with(".ocdocument") { Self::OcDocument }
        else if lower.ends_with(".ocstate") { Self::OcState }
        else if lower.ends_with(".ocblock") { Self::OcBlock }
        else if lower.ends_with(".json") && (lower.contains("/exports/") || lower.starts_with("exports/")) { Self::ExportJson }
        else { Self::Other }
    }
    /// New-file target: `Some(true)` one trailing LF, `Some(false)` none,
    /// `None` preserve (used for `Other`). Existing files never change.
    pub const fn trailing_lf(self) -> Option<bool> {
        match self {
            Self::OcDocument => Some(false),
            Self::OcState | Self::OcBlock | Self::ExportJson => Some(true),
            Self::Other => None,
        }
    }
}

/// Applies the trailing-newline policy; `existed` files return unchanged.
pub fn apply_trailing_newline(bytes: &[u8], kind: FileKind, existed: bool) -> Vec<u8> {
    let Some(want_lf) = kind.trailing_lf() else { return bytes.to_vec() };
    if existed { return bytes.to_vec(); }
    let mut end = bytes.len();
    while end > 0 && (bytes[end - 1] == b'\n' || bytes[end - 1] == b'\r') { end -= 1; }
    let mut out = bytes[..end].to_vec();
    if want_lf { out.push(b'\n'); }
    out
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum LineEnding { Lf, Crlf }
impl LineEnding {
    pub const fn as_bytes(self) -> &'static [u8] {
        match self { Self::Lf => b"\n", Self::Crlf => b"\r\n" }
    }
}
/// Line ending of the first newline in `bytes` (`Lf` when there is none).
pub fn detect_line_ending(bytes: &[u8]) -> LineEnding {
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'\n' { return if i > 0 && bytes[i - 1] == b'\r' { LineEnding::Crlf } else { LineEnding::Lf }; }
    }
    LineEnding::Lf
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParseError { pub offset: usize, pub kind: ParseErrorKind }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ParseErrorKind { UnexpectedEof, UnexpectedByte, InvalidUtf8, InvalidNumber, InvalidLiteral,
    InvalidEscape, LoneSurrogate, ControlInString, TrailingInput, DepthExceeded }
impl ParseErrorKind {
    pub const fn code(self) -> &'static str {
        match self {
            Self::UnexpectedEof => "JSON_EOF", Self::UnexpectedByte => "JSON_UNEXPECTED",
            Self::InvalidUtf8 => "JSON_INVALID_UTF8", Self::InvalidNumber => "JSON_INVALID_NUMBER",
            Self::InvalidLiteral => "JSON_INVALID_LITERAL", Self::InvalidEscape => "JSON_INVALID_ESCAPE",
            Self::LoneSurrogate => "JSON_LONE_SURROGATE", Self::ControlInString => "JSON_CONTROL_IN_STRING",
            Self::TrailingInput => "JSON_TRAILING_INPUT", Self::DepthExceeded => "JSON_DEPTH_EXCEEDED",
        }
    }
}
impl fmt::Display for ParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { write!(f, "{} at byte {}", self.kind.code(), self.offset) }
}
impl Error for ParseError {}

#[derive(Clone, Debug)]
pub enum SourceError {
    Parse(ParseError), InvalidValue(ParseError), InvalidNode(u32), NotObject(u32),
    KeyNotFound(String), NonFiniteNumber, SpanOutOfBounds { start: usize, end: usize }, RemovedMismatch { start: usize, end: usize },
}
impl fmt::Display for SourceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Parse(e) => write!(f, "parse error: {e}"),
            Self::InvalidValue(e) => write!(f, "invalid replacement value: {e}"),
            Self::InvalidNode(id) => write!(f, "invalid node id {id}"),
            Self::NotObject(id) => write!(f, "node {id} is not an object"),
            Self::KeyNotFound(k) => write!(f, "object key not found: {k:?}"),
            Self::NonFiniteNumber => write!(f, "non-finite numbers have no JSON form"),
            Self::SpanOutOfBounds { start, end } => write!(f, "span {start}..{end} out of bounds"),
            Self::RemovedMismatch { start, end } => write!(f, "base bytes at {start}..{end} mismatch captured splice"),
        }
    }
}
impl Error for SourceError {}
impl From<ParseError> for SourceError { fn from(e: ParseError) -> Self { Self::Parse(e) } }

/// Arena id of a [`Node`]; the document root is always present at index 0
/// of a freshly parsed container/scalar only via `SpanIndex::root`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct NodeId(pub u32);
impl NodeId { pub const fn index(self) -> usize { self.0 as usize } }

#[derive(Clone, Debug, PartialEq)]
pub enum NodeKind { Null, Bool(bool), Number, String(String), Array(Vec<NodeId>), Object(Vec<Member>) }

/// One `"key": value` entry; `span` covers key start through value end.
#[derive(Clone, Debug, PartialEq)]
pub struct Member { pub key_span: Span, pub key: String, pub colon_pos: usize, pub value: NodeId,
    pub span: Span, pub comma_after: Option<usize> }
#[derive(Clone, Debug, PartialEq)]
pub struct Node { pub span: Span, pub kind: NodeKind }
impl Node {
    pub fn as_object(&self) -> Option<&[Member]> { match &self.kind { NodeKind::Object(m) => Some(m), _ => None } }
    pub fn as_array(&self) -> Option<&[NodeId]> { match &self.kind { NodeKind::Array(a) => Some(a), _ => None } }
    pub const fn kind_name(&self) -> &'static str {
        match &self.kind { NodeKind::Null => "null", NodeKind::Bool(_) => "bool", NodeKind::Number => "number",
            NodeKind::String(_) => "string", NodeKind::Array(_) => "array", NodeKind::Object(_) => "object" }
    }
}

/// Span index of one document; nodes are in preorder, children in order.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SpanIndex { nodes: Vec<Node>, root: NodeId }
impl SpanIndex {
    pub fn root(&self) -> NodeId { self.root }
    pub fn nodes(&self) -> &[Node] { &self.nodes }
    pub fn len(&self) -> usize { self.nodes.len() }
    pub fn node(&self, id: NodeId) -> Option<&Node> { self.nodes.get(id.index()) }
}

/// Reversible byte-range replacement. `capture` snapshots removed bytes from
/// its base; `apply_to` refuses a mismatched base, `inverse` undoes exactly.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Splice { pub span: Span, pub replacement: Arc<[u8]>, pub removed: Arc<[u8]> }
impl Splice {
    pub fn capture(base: &[u8], start: usize, end: usize, replacement: Vec<u8>) -> Result<Self, SourceError> {
        if start > end || end > base.len() { return Err(SourceError::SpanOutOfBounds { start, end }); }
        Ok(Self { span: Span::new(start, end), removed: Arc::from(base[start..end].to_vec()), replacement: Arc::from(replacement) })
    }
    pub fn apply_to(&self, base: &[u8]) -> Result<Vec<u8>, SourceError> {
        let Span { start, end } = self.span;
        if end > base.len() { return Err(SourceError::SpanOutOfBounds { start, end }); }
        if &base[start..end] != &self.removed[..] { return Err(SourceError::RemovedMismatch { start, end }); }
        let mut out = Vec::with_capacity(base.len() - self.removed.len() + self.replacement.len());
        out.extend_from_slice(&base[..start]); out.extend_from_slice(&self.replacement); out.extend_from_slice(&base[end..]);
        Ok(out)
    }
    pub fn inverse(&self) -> Self {
        Self { span: Span::new(self.span.start, self.span.start + self.replacement.len()),
            replacement: Arc::clone(&self.removed), removed: Arc::clone(&self.replacement) }
    }
    pub fn len_delta(&self) -> isize { self.replacement.len() as isize - self.removed.len() as isize }
}

/// Immutable strict-JSON document: raw bytes plus span index. Edits produce
/// new `Source`s via `apply_splice`; inputs are never mutated.
#[derive(Clone, Debug)]
pub struct Source { bytes: Arc<[u8]>, index: SpanIndex }
impl Source {
    pub fn parse(bytes: Arc<[u8]>) -> Result<Self, ParseError> { Ok(Self { index: Parser::parse_document(&bytes)?, bytes }) }
    pub fn from_bytes(bytes: Vec<u8>) -> Result<Self, ParseError> { Self::parse(Arc::from(bytes)) }
    pub fn from_str(text: &str) -> Result<Self, ParseError> { Self::from_bytes(text.as_bytes().to_vec()) }
    pub fn as_bytes(&self) -> &[u8] { &self.bytes }
    /// Resident baseline bytes; `as_bytes()` always equals the parsed input.
    pub fn raw_arc(&self) -> Arc<[u8]> { Arc::clone(&self.bytes) }
    pub fn byte_len(&self) -> usize { self.bytes.len() }
    pub fn index(&self) -> &SpanIndex { &self.index }
    pub fn root(&self) -> NodeId { self.index.root }
    pub fn node(&self, id: NodeId) -> Result<&Node, SourceError> { self.index.node(id).ok_or(SourceError::InvalidNode(id.0)) }
    pub fn span(&self, id: NodeId) -> Result<Span, SourceError> { Ok(self.node(id)?.span) }
    pub fn text_of(&self, id: NodeId) -> Result<&[u8], SourceError> { let s = self.span(id)?; Ok(&self.bytes[s.start..s.end]) }
    pub fn object_members(&self, id: NodeId) -> Result<&[Member], SourceError> {
        self.node(id)?.as_object().ok_or(SourceError::NotObject(id.0)) }
    /// First member with `key`; duplicate keys are all indexed, lookup and
    /// delete act on the first occurrence.
    pub fn member(&self, object: NodeId, key: &str) -> Result<Option<&Member>, SourceError> {
        Ok(self.object_members(object)?.iter().find(|m| m.key == key)) }
    pub fn child(&self, object: NodeId, key: &str) -> Result<Option<NodeId>, SourceError> { Ok(self.member(object, key)?.map(|m| m.value)) }
    pub fn item(&self, array: NodeId, index: usize) -> Result<Option<NodeId>, SourceError> {
        Ok(self.node(array)?.as_array().and_then(|a| a.get(index).copied())) }
    pub fn string_value(&self, id: NodeId) -> Option<&str> { match &self.node(id).ok()?.kind { NodeKind::String(s) => Some(s), _ => None } }
    pub fn number_f64(&self, id: NodeId) -> Option<f64> {
        if self.node(id).ok()?.kind != NodeKind::Number { return None; }
        std::str::from_utf8(self.text_of(id).ok()?).ok()?.parse().ok()
    }
    pub fn line_ending(&self) -> LineEnding { detect_line_ending(&self.bytes) }
    pub fn has_trailing_newline(&self) -> bool { self.bytes.last() == Some(&b'\n') }
    /// "Unmodified / undone to baseline" check that must skip writing disk.
    pub fn same_bytes(&self, other: &Source) -> bool { Arc::ptr_eq(&self.bytes, &other.bytes) || self.bytes == other.bytes }
    pub fn apply_splice(&self, splice: &Splice) -> Result<Source, SourceError> {
        Ok(Self::parse(Arc::from(splice.apply_to(&self.bytes)?))?) }
    /// Persisted bytes under the trailing-LF policy (existing = verbatim).
    pub fn persisted_bytes(&self, kind: FileKind, existed: bool) -> Vec<u8> { apply_trailing_newline(&self.bytes, kind, existed) }

    /// Replace one value's exact span; `replacement` must be exactly one
    /// strict JSON value (surrounding JSON whitespace is trimmed).
    pub fn replace_value(&self, node: NodeId, replacement: &[u8]) -> Result<Splice, SourceError> {
        let span = self.span(node)?; let value = validate_single_value(replacement)?;
        Splice::capture(&self.bytes, span.start, span.end, value.to_vec())
    }
    pub fn replace_value_text(&self, node: NodeId, text: &str) -> Result<Splice, SourceError> { self.replace_value(node, text.as_bytes()) }
    pub fn replace_value_number(&self, node: NodeId, v: f64) -> Result<Splice, SourceError> {
        let t = format_number_js(v)?; self.replace_value_text(node, &t) }
    pub fn replace_value_string(&self, node: NodeId, s: &str) -> Result<Splice, SourceError> {
        let t = escape_json_string(s); self.replace_value_text(node, &t) }
    pub fn replace_value_null(&self, node: NodeId) -> Result<Splice, SourceError> { self.replace_value_text(node, "null") }

    /// Replace first member `key`, else append it. Resetting a field to
    /// "absent" is `delete_member`, never writing `null`.
    pub fn set_member(&self, object: NodeId, key: &str, value: &[u8]) -> Result<Splice, SourceError> {
        match self.member(object, key)? { Some(m) => self.replace_value(m.value, value), None => self.insert_member(object, key, value) }
    }

    /// Append `"key": value` last, reusing sibling separator whitespace and
    /// colon spacing. Empty objects replace only the bytes between braces.
    pub fn insert_member(&self, object: NodeId, key: &str, value: &[u8]) -> Result<Splice, SourceError> {
        let node = self.node(object)?;
        let members = node.as_object().ok_or(SourceError::NotObject(object.0))?;
        let value = validate_single_value(value)?.to_vec();
        let key_token = escape_json_string(key);
        if let Some(last) = members.last() {
            let sep = self.colon_sep(last);
            let prev_end = match self.prev_comma_before(object, last) { Some(p) => p + 1, None => node.span.start + 1 };
            let ws = &self.bytes[prev_end..last.key_span.start];
            let sep_ws: &[u8] = if !ws.is_empty() { ws } else if sep.first() == Some(&b' ') { b" " } else { b"" };
            let mut text = Vec::new();
            text.push(b','); text.extend_from_slice(sep_ws);
            text.extend_from_slice(key_token.as_bytes()); text.push(b':'); text.extend_from_slice(&sep); text.extend_from_slice(&value);
            return Splice::capture(&self.bytes, last.span.end, last.span.end, text);
        }
        let inner_start = node.span.start + 1; let close = node.span.end - 1;
        let mut entry = Vec::new();
        entry.extend_from_slice(key_token.as_bytes()); entry.push(b':');
        entry.extend_from_slice(&self.default_colon_sep()); entry.extend_from_slice(&value);
        if self.bytes[inner_start..close].contains(&b'\n') {
            let le = self.line_ending().as_bytes(); let indent = self.line_indent(node.span.start);
            let mut text = Vec::new();
            text.extend_from_slice(le); text.extend_from_slice(&indent);
            text.extend_from_slice(&self.indent_unit()); text.extend_from_slice(&entry);
            text.extend_from_slice(le); text.extend_from_slice(&indent);
            Splice::capture(&self.bytes, inner_start, close, text)
        } else { Splice::capture(&self.bytes, close, close, entry) }
    }

    /// Delete first member `key`: its bytes plus the following comma and
    /// separator whitespace (or the preceding comma for the last member).
    pub fn delete_member(&self, object: NodeId, key: &str) -> Result<Splice, SourceError> {
        let members = self.object_members(object)?;
        let i = members.iter().position(|m| m.key == key).ok_or_else(|| SourceError::KeyNotFound(key.to_string()))?;
        let m = &members[i];
        let (start, end) = if members.len() == 1 { (m.key_span.start, m.span.end) }
            else if i + 1 < members.len() { (m.key_span.start, members[i + 1].key_span.start) }
            else { (members[i - 1].comma_after.expect("non-last member has comma"), m.span.end) };
        Splice::capture(&self.bytes, start, end, Vec::new())
    }

    fn colon_sep(&self, member: &Member) -> Vec<u8> {
        let vs = self.span(member.value).map(|s| s.start).unwrap_or(member.colon_pos + 1);
        self.bytes[member.colon_pos + 1..vs].to_vec()
    }
    fn prev_comma_before(&self, object: NodeId, member: &Member) -> Option<usize> {
        let members = self.node(object).ok()?.as_object()?;
        let idx = members.iter().position(|m| m.key_span.start == member.key_span.start)?;
        if idx == 0 { None } else { members[idx - 1].comma_after }
    }
    fn default_colon_sep(&self) -> Vec<u8> {
        for node in self.index.nodes() { if let Some(first) = node.as_object().and_then(|m| m.first()) { return self.colon_sep(first); } }
        Vec::new()
    }
    fn line_indent(&self, offset: usize) -> Vec<u8> {
        let offset = offset.min(self.bytes.len());
        let line_start = self.bytes[..offset].iter().rposition(|&b| b == b'\n').map(|p| p + 1).unwrap_or(0);
        let mut end = line_start;
        while end < offset && (self.bytes[end] == b' ' || self.bytes[end] == b'\t') { end += 1; }
        self.bytes[line_start..end].to_vec()
    }
    fn indent_unit(&self) -> Vec<u8> { if self.bytes.windows(2).any(|w| w == b"\n\t") { b"\t".to_vec() } else { b"  ".to_vec() } }
}

/// Validates exactly one strict JSON value plus surrounding JSON whitespace.
pub fn validate_single_value(bytes: &[u8]) -> Result<&[u8], SourceError> {
    let is_ws = |b: u8| matches!(b, b' ' | b'\t' | b'\n' | b'\r');
    let start = bytes.iter().position(|&b| !is_ws(b)).unwrap_or(bytes.len());
    let mut end = bytes.len();
    while end > start && is_ws(bytes[end - 1]) { end -= 1; }
    let trimmed = &bytes[start..end];
    if trimmed.is_empty() { return Err(SourceError::InvalidValue(ParseError { offset: 0, kind: ParseErrorKind::UnexpectedEof })); }
    Parser::parse_document(trimmed).map_err(SourceError::InvalidValue)?;
    Ok(trimmed)
}

/// V8 `JSON.stringify` string escaping: short escapes, `\u00xx` lowercase
/// for other C0 controls, raw output for everything else incl. non-ASCII.
pub fn escape_json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""), '\\' => out.push_str("\\\\"),
            '\u{08}' => out.push_str("\\b"), '\u{0c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"), '\r' => out.push_str("\\r"), '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"'); out
}

/// Finite `f64` exactly like V8 `Number::toString`/`JSON.stringify`
/// (the `ryu-js` layout): shortest digits, fixed for `1e-6 <= |x| < 1e21`,
/// exponential outside (`1e+21`, `1.5e-7`), `-0` collapsed to `0`.
pub fn format_number_js(v: f64) -> Result<String, SourceError> {
    if !v.is_finite() { return Err(SourceError::NonFiniteNumber); }
    if v == 0.0 { return Ok("0".to_string()); }
    let raw = format!("{:e}", v);
    let (mantissa, exp) = raw.split_once('e').expect("LowerExp has exponent");
    let exp: i64 = exp.parse().expect("exponent digits");
    let (negative, digits_raw) = match mantissa.strip_prefix('-') { Some(r) => (true, r), None => (false, mantissa) };
    let mut digits: String = digits_raw.chars().filter(|c| *c != '.').collect();
    while digits.len() > 1 && digits.ends_with('0') { digits.pop(); }
    let k = digits.len() as i64; let n = exp + 1;
    let mut out = String::new();
    if negative { out.push('-'); }
    if (k..=21).contains(&n) { out.push_str(&digits); out.push_str(&"0".repeat((n - k) as usize)); }
    else if n > 0 && n <= 21 { let n = n as usize; out.push_str(&digits[..n]); out.push('.'); out.push_str(&digits[n..]); }
    else if n > -6 && n <= 0 { out.push_str("0."); out.push_str(&"0".repeat((-n) as usize)); out.push_str(&digits); }
    else {
        out.push_str(&digits[..1]);
        if k > 1 { out.push('.'); out.push_str(&digits[1..]); }
        out.push('e'); if exp >= 0 { out.push('+'); } out.push_str(&exp.to_string());
    }
    Ok(out)
}

/// [`format_number_js`], or `"null"` for non-finite (V8 serialization).
pub fn json_number_token(v: f64) -> String { format_number_js(v).unwrap_or_else(|_| "null".to_string()) }

struct Parser<'a> { bytes: &'a [u8], pos: usize, nodes: Vec<Node> }
impl<'a> Parser<'a> {
    fn parse_document(bytes: &'a [u8]) -> Result<SpanIndex, ParseError> {
        if let Err(e) = std::str::from_utf8(bytes) {
            return Err(ParseError { offset: e.valid_up_to(), kind: ParseErrorKind::InvalidUtf8 }); }
        let mut p = Parser { bytes, pos: 0, nodes: Vec::new() };
        p.skip_ws(); let root = p.parse_value(0)?; p.skip_ws();
        if p.pos != p.bytes.len() { return Err(p.error(ParseErrorKind::TrailingInput)); }
        Ok(SpanIndex { nodes: p.nodes, root })
    }
    fn error(&self, kind: ParseErrorKind) -> ParseError { ParseError { offset: self.pos, kind } }
    fn peek(&self) -> Result<u8, ParseError> { self.bytes.get(self.pos).copied().ok_or_else(|| self.error(ParseErrorKind::UnexpectedEof)) }
    fn skip_ws(&mut self) { while self.bytes.get(self.pos).is_some_and(|b| matches!(b, b' ' | b'\t' | b'\n' | b'\r')) { self.pos += 1; } }
    fn push_node(&mut self, span: Span, kind: NodeKind) -> NodeId {
        let id = NodeId(self.nodes.len() as u32); self.nodes.push(Node { span, kind }); id }
    fn finish(&mut self, id: NodeId, start: usize, kind: NodeKind) {
        self.nodes[id.index()] = Node { span: Span::new(start, self.pos), kind }; }

    fn parse_value(&mut self, depth: usize) -> Result<NodeId, ParseError> {
        if depth > MAX_DEPTH { return Err(self.error(ParseErrorKind::DepthExceeded)); }
        self.skip_ws(); let start = self.pos;
        match self.peek()? {
            b'{' => self.parse_object(depth), b'[' => self.parse_array(depth),
            b'"' => { let (s, span) = self.parse_string()?; Ok(self.push_node(span, NodeKind::String(s))) }
            b't' => { self.parse_literal(b"true")?; Ok(self.push_node(Span::new(start, self.pos), NodeKind::Bool(true))) }
            b'f' => { self.parse_literal(b"false")?; Ok(self.push_node(Span::new(start, self.pos), NodeKind::Bool(false))) }
            b'n' => { self.parse_literal(b"null")?; Ok(self.push_node(Span::new(start, self.pos), NodeKind::Null)) }
            b'-' | b'0'..=b'9' => { self.parse_number()?; Ok(self.push_node(Span::new(start, self.pos), NodeKind::Number)) }
            _ => Err(self.error(ParseErrorKind::UnexpectedByte)),
        }
    }
    fn parse_object(&mut self, depth: usize) -> Result<NodeId, ParseError> {
        let start = self.pos; self.pos += 1;
        let id = self.push_node(Span::new(start, start), NodeKind::Null);
        let mut members: Vec<Member> = Vec::new();
        self.skip_ws();
        if self.peek()? == b'}' { self.pos += 1; self.finish(id, start, NodeKind::Object(members)); return Ok(id); }
        loop {
            self.skip_ws();
            if self.peek()? != b'"' { return Err(self.error(ParseErrorKind::UnexpectedByte)); }
            let (key, key_span) = self.parse_string()?;
            self.skip_ws();
            if self.peek()? != b':' { return Err(self.error(ParseErrorKind::UnexpectedByte)); }
            let colon_pos = self.pos; self.pos += 1;
            let value = self.parse_value(depth + 1)?;
            let value_span = self.nodes[value.index()].span;
            members.push(Member { key_span, key, colon_pos, value, span: Span::new(key_span.start, value_span.end), comma_after: None });
            self.skip_ws();
            match self.peek()? {
                b',' => { let comma = self.pos; members.last_mut().expect("member").comma_after = Some(comma); self.pos += 1; }
                b'}' => { self.pos += 1; break; }
                _ => return Err(self.error(ParseErrorKind::UnexpectedByte)),
            }
        }
        self.finish(id, start, NodeKind::Object(members)); Ok(id)
    }
    fn parse_array(&mut self, depth: usize) -> Result<NodeId, ParseError> {
        let start = self.pos; self.pos += 1;
        let id = self.push_node(Span::new(start, start), NodeKind::Null);
        let mut items: Vec<NodeId> = Vec::new();
        self.skip_ws();
        if self.peek()? == b']' { self.pos += 1; self.finish(id, start, NodeKind::Array(items)); return Ok(id); }
        loop {
            items.push(self.parse_value(depth + 1)?); self.skip_ws();
            match self.peek()? {
                b',' => self.pos += 1,
                b']' => { self.pos += 1; break; }
                _ => return Err(self.error(ParseErrorKind::UnexpectedByte)),
            }
        }
        self.finish(id, start, NodeKind::Array(items)); Ok(id)
    }
    fn parse_literal(&mut self, lit: &[u8]) -> Result<(), ParseError> {
        if self.bytes.len() - self.pos < lit.len() || &self.bytes[self.pos..self.pos + lit.len()] != lit {
            return Err(self.error(ParseErrorKind::InvalidLiteral)); }
        self.pos += lit.len(); Ok(())
    }
    fn eat_digits(&mut self) -> usize { let from = self.pos;
        while self.bytes.get(self.pos).is_some_and(|b| b.is_ascii_digit()) { self.pos += 1; } self.pos - from }
    fn parse_number(&mut self) -> Result<(), ParseError> {
        if self.peek()? == b'-' { self.pos += 1; }
        match self.peek()? {
            b'0' => self.pos += 1,
            b'1'..=b'9' => { self.eat_digits(); }
            _ => return Err(self.error(ParseErrorKind::InvalidNumber)),
        }
        if self.bytes.get(self.pos) == Some(&b'.') {
            self.pos += 1;
            if self.eat_digits() == 0 { return Err(self.error(ParseErrorKind::InvalidNumber)); }
        }
        if matches!(self.bytes.get(self.pos), Some(b'e') | Some(b'E')) {
            self.pos += 1;
            if matches!(self.bytes.get(self.pos), Some(b'+') | Some(b'-')) { self.pos += 1; }
            if self.eat_digits() == 0 { return Err(self.error(ParseErrorKind::InvalidNumber)); }
        }
        Ok(())
    }
    fn parse_hex4(&mut self) -> Result<u32, ParseError> {
        let mut value: u32 = 0;
        for _ in 0..4 {
            let digit = match self.peek()? {
                b @ b'0'..=b'9' => (b - b'0') as u32, b @ b'a'..=b'f' => (b - b'a' + 10) as u32, b @ b'A'..=b'F' => (b - b'A' + 10) as u32,
                _ => return Err(self.error(ParseErrorKind::InvalidEscape)),
            };
            value = value * 16 + digit; self.pos += 1;
        }
        Ok(value)
    }
    fn parse_string(&mut self) -> Result<(String, Span), ParseError> {
        let start = self.pos; self.pos += 1;
        let mut out = String::new();
        loop {
            match self.peek().map_err(|_| self.error(ParseErrorKind::InvalidEscape))? {
                b'"' => { self.pos += 1; return Ok((out, Span::new(start, self.pos))); }
                b'\\' => { self.pos += 1; self.parse_escape(&mut out)?; }
                0x00..=0x1F => return Err(self.error(ParseErrorKind::ControlInString)),
                _ => {
                    let run_start = self.pos;
                    while self.bytes.get(self.pos).is_some_and(|&c| c != b'"' && c != b'\\' && c >= 0x20) { self.pos += 1; }
                    let run = std::str::from_utf8(&self.bytes[run_start..self.pos])
                        .map_err(|_| ParseError { offset: run_start, kind: ParseErrorKind::InvalidUtf8 })?;
                    out.push_str(run);
                }
            }
        }
    }
    fn parse_escape(&mut self, out: &mut String) -> Result<(), ParseError> {
        let esc = self.peek()?; self.pos += 1;
        match esc {
            b'"' => out.push('"'), b'\\' => out.push('\\'), b'/' => out.push('/'),
            b'b' => out.push('\u{08}'), b'f' => out.push('\u{0c}'), b'n' => out.push('\n'), b'r' => out.push('\r'), b't' => out.push('\t'),
            b'u' => {
                let first = self.parse_hex4()?;
                if (0xD800..0xDC00).contains(&first) {
                    if self.bytes.get(self.pos) == Some(&b'\\') && self.bytes.get(self.pos + 1) == Some(&b'u') {
                        self.pos += 2;
                        let second = self.parse_hex4()?;
                        if !(0xDC00..0xE000).contains(&second) { return Err(self.error(ParseErrorKind::LoneSurrogate)); }
                        let cp = 0x10000 + ((first - 0xD800) << 10) + (second - 0xDC00);
                        out.push(char::from_u32(cp).ok_or_else(|| self.error(ParseErrorKind::LoneSurrogate))?);
                    } else { return Err(self.error(ParseErrorKind::LoneSurrogate)); }
                } else if (0xDC00..0xE000).contains(&first) { return Err(self.error(ParseErrorKind::LoneSurrogate)); }
                else { out.push(char::from_u32(first).ok_or_else(|| self.error(ParseErrorKind::LoneSurrogate))?); }
            }
            _ => return Err(self.error(ParseErrorKind::InvalidEscape)),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const FIXTURE: &str = concat!(
        "{\n  \"type\": \"card-document\",\n  \"width\": \"540\",\n  \"faces\": {\n",
        "    \"front\": {\n      \"children\": [\n        {\n          \"block\": {\n",
        "            \"type\": \"text-block\",\n            \"mystery\": \"preserved\",\n",
        "            \"score\": 12\n          }\n        }\n      ]\n    }\n  },\n",
        "  \"instances\": []\n}\n"
    );
    fn src(text: &str) -> Source { Source::from_str(text).expect("fixture parses") }
    fn child(s: &Source, parent: NodeId, key: &str) -> NodeId { s.child(parent, key).expect("object").expect("key present") }
    fn applied(s: &Source, splice: &Splice) -> String { String::from_utf8(splice.apply_to(s.as_bytes()).expect("applies")).expect("utf8") }
    fn block_face(s: &Source) -> NodeId {
        let faces = child(s, s.root(), "faces"); let front = child(s, faces, "front");
        let children = child(s, front, "children"); let first = s.item(children, 0).expect("array").expect("item 0");
        child(s, first, "block")
    }
    fn undo(s: &Source, splice: &Splice, out: &[u8]) { assert_eq!(splice.inverse().apply_to(out).unwrap(), s.as_bytes()); }

    #[test]
    fn fixture_round_trip_is_byte_identical() {
        let s = src(FIXTURE);
        assert_eq!(s.as_bytes(), FIXTURE.as_bytes()); assert!(s.has_trailing_newline()); assert_eq!(s.line_ending(), LineEnding::Lf);
        let block = block_face(&s); let mystery = child(&s, block, "mystery");
        assert_eq!(s.string_value(mystery), Some("preserved")); assert_eq!(s.text_of(mystery).unwrap(), b"\"preserved\"");
        let score = child(&s, block, "score");
        assert_eq!(s.number_f64(score), Some(12.0)); assert_eq!(s.text_of(score).unwrap(), b"12");
        let member = s.member(block, "mystery").unwrap().unwrap();
        assert_eq!(&s.as_bytes()[member.key_span.start..member.key_span.end], b"\"mystery\""); assert!(s.bytes[member.colon_pos] == b':');
    }

    #[test]
    fn replace_scalar_is_surgical_and_reversible() {
        let s = src(FIXTURE); let width = child(&s, s.root(), "width");
        let splice = s.replace_value_string(width, "541").unwrap();
        let out = s.apply_splice(&splice).unwrap(); let orig = s.as_bytes(); let new = out.as_bytes();
        let (a, b) = (splice.span.start, splice.span.end);
        assert_eq!(&new[..a], &orig[..a]); assert_eq!(&new[new.len() - (orig.len() - b)..], &orig[b..]);
        assert!(String::from_utf8_lossy(new).contains("\"width\": \"541\""));
        let back = out.apply_splice(&splice.inverse()).unwrap();
        assert_eq!(back.as_bytes(), orig); assert!(back.same_bytes(&s));
        assert!(splice.apply_to(src("{\"width\": \"999\"}").as_bytes()).is_err()); // stale base refused
    }

    #[test]
    fn replace_object_value_and_number_helper() {
        let s = src(FIXTURE); let block = block_face(&s); let score = child(&s, block, "score");
        let splice = s.replace_value_number(score, 1.5).unwrap(); let out = applied(&s, &splice);
        assert!(out.contains("\"score\": 1.5")); undo(&s, &splice, out.as_bytes());
        let out2 = s.apply_splice(&s.replace_value_text(block, "{\"type\": \"x\"}").unwrap()).unwrap();
        assert_eq!(out2.string_value(child(&out2, block, "type")), Some("x"));
        assert!(s.replace_value_text(score, "{bad").is_err()); assert!(s.replace_value_text(score, "1 2").is_err());
        assert!(s.replace_value_text(score, "").is_err()); assert!(s.replace_value_number(score, f64::INFINITY).is_err());
        let ns = s.replace_value_null(score).unwrap(); assert!(applied(&s, &ns).contains("\"score\": null"));
    }

    #[test]
    fn insert_member_pretty_compact_and_empty() {
        let s = src(FIXTURE); let block = block_face(&s);
        let splice = s.insert_member(block, "extra", b"true").unwrap(); let out = applied(&s, &splice);
        assert!(out.contains("\"score\": 12,\n            \"extra\": true\n")); undo(&s, &splice, out.as_bytes());
        let reparsed = src(&out);
        assert_eq!(reparsed.string_value(child(&reparsed, block_face(&reparsed), "type")), Some("text-block"));
        let compact = src("{\"a\":1}");
        assert_eq!(applied(&compact, &compact.insert_member(compact.root(), "b", b"2").unwrap()), "{\"a\":1,\"b\":2}");
        let spaced = src("{\"a\": 1}");
        assert_eq!(applied(&spaced, &spaced.insert_member(spaced.root(), "b", b"2").unwrap()), "{\"a\": 1, \"b\": 2}");
        let empty = src("{}");
        assert_eq!(applied(&empty, &empty.insert_member(empty.root(), "k", b"1").unwrap()), "{\"k\":1}");
        let empty_pretty = src("{\n}");
        assert_eq!(applied(&empty_pretty, &empty_pretty.insert_member(empty_pretty.root(), "k", b"1").unwrap()), "{\n  \"k\":1\n}");
        let nested = src("{\"a\": {}}"); let a = child(&nested, nested.root(), "a");
        assert_eq!(applied(&nested, &nested.insert_member(a, "k", b"[]").unwrap()), "{\"a\": {\"k\": []}}");
        assert!(s.insert_member(block, "x", b"not json").is_err());
    }

    #[test]
    fn delete_member_first_middle_last_only() {
        let s = src(FIXTURE);
        let splice = s.delete_member(s.root(), "instances").unwrap(); let out = applied(&s, &splice);
        assert!(out.ends_with("  }\n}\n"), "got: {out:?}"); undo(&s, &splice, out.as_bytes());
        let splice = s.delete_member(s.root(), "type").unwrap(); let out = applied(&s, &splice);
        assert!(out.starts_with("{\n  \"width\""), "got: {out:?}");
        let t = src("{\"a\": 1, \"b\": 2, \"c\": 3}");
        assert_eq!(applied(&t, &t.delete_member(t.root(), "a").unwrap()), "{\"b\": 2, \"c\": 3}");
        assert_eq!(applied(&t, &t.delete_member(t.root(), "b").unwrap()), "{\"a\": 1, \"c\": 3}");
        assert_eq!(applied(&t, &t.delete_member(t.root(), "c").unwrap()), "{\"a\": 1, \"b\": 2}");
        let one = src("{\"a\": 1}");
        assert_eq!(applied(&one, &one.delete_member(one.root(), "a").unwrap()), "{}");
        assert!(t.delete_member(t.root(), "missing").is_err());
        let arr = src("[1, 2]"); assert!(arr.delete_member(arr.root(), "a").is_err());
    }

    #[test]
    fn set_member_upserts() {
        let s = src("{\"a\": 1}");
        assert_eq!(applied(&s, &s.set_member(s.root(), "a", b"9").unwrap()), "{\"a\": 9}");
        assert_eq!(applied(&s, &s.set_member(s.root(), "b", b"2").unwrap()), "{\"a\": 1, \"b\": 2}");
    }

    #[test]
    fn crlf_is_preserved_and_reused() {
        let crlf = FIXTURE.replace('\n', "\r\n"); let s = src(&crlf);
        assert_eq!(s.as_bytes(), crlf.as_bytes()); assert_eq!(s.line_ending(), LineEnding::Crlf);
        let splice = s.insert_member(block_face(&s), "extra", b"true").unwrap(); let out = applied(&s, &splice);
        assert!(out.contains("\"score\": 12,\r\n            \"extra\": true\r\n")); undo(&s, &splice, out.as_bytes());
        let splice = s.delete_member(s.root(), "instances").unwrap(); let out = applied(&s, &splice);
        assert!(out.ends_with("  }\r\n}\r\n"), "got: {out:?}");
    }

    #[test]
    fn trailing_newline_policy_by_kind() {
        let body = "{\"a\": 1}";
        assert_eq!(apply_trailing_newline(body.as_bytes(), FileKind::OcDocument, false), body.as_bytes());
        assert_eq!(apply_trailing_newline(b"{\"a\": 1}\n", FileKind::OcDocument, false), body.as_bytes());
        for kind in [FileKind::OcState, FileKind::OcBlock, FileKind::ExportJson] {
            assert_eq!(apply_trailing_newline(body.as_bytes(), kind, false), b"{\"a\": 1}\n", "{kind:?}");
            assert_eq!(apply_trailing_newline(b"{\"a\": 1}\n\n", kind, false), b"{\"a\": 1}\n", "{kind:?}");
        }
        // Existing files: untouched either way, including CRLF endings.
        assert_eq!(apply_trailing_newline(b"{\"a\": 1}\r\n", FileKind::OcState, true), b"{\"a\": 1}\r\n");
        assert_eq!(apply_trailing_newline(b"{\"a\": 1}\n", FileKind::OcDocument, true), b"{\"a\": 1}\n");
        assert_eq!(apply_trailing_newline(b"{\"a\": 1}\n", FileKind::Other, false), b"{\"a\": 1}\n");
        assert_eq!(FileKind::from_path("cards/a.ocdocument"), FileKind::OcDocument);
        assert_eq!(FileKind::from_path("table.ocstate"), FileKind::OcState);
        assert_eq!(FileKind::from_path("blocks/b.ocblock"), FileKind::OcBlock);
        assert_eq!(FileKind::from_path(".opencard/exports/card.json"), FileKind::ExportJson);
        let s = src("{\"a\": 1}\r\n");
        assert_eq!(s.persisted_bytes(FileKind::OcState, true), b"{\"a\": 1}\r\n");
        assert_eq!(s.persisted_bytes(FileKind::OcDocument, false), body.as_bytes());
    }

    #[test]
    fn js_number_formatting_matches_v8() {
        let cases: &[(f64, &str)] = &[
            (0.0, "0"), (-0.0, "0"), (1.0, "1"), (-1.5, "-1.5"), (0.1, "0.1"), (100.0, "100"),
            (123456.789, "123456.789"), (0.0001, "0.0001"), (1e-6, "0.000001"), (1.234e-6, "0.000001234"),
            (1e-7, "1e-7"), (1.5e-7, "1.5e-7"), (1e20, "100000000000000000000"),
            (123456789012345680000.0, "123456789012345680000"), (1e21, "1e+21"), (-1e21, "-1e+21"),
            (5e-324, "5e-324"), (1.7976931348623157e308, "1.7976931348623157e+308"),
            (2.5e-10, "2.5e-10"), (9007199254740993.0, "9007199254740992"),
        ];
        for (value, expected) in cases {
            assert_eq!(format_number_js(*value).unwrap(), *expected, "{value:?}");
            assert_eq!(json_number_token(*value), *expected, "{value:?}");
        }
        assert!(format_number_js(f64::NAN).is_err()); assert!(format_number_js(f64::INFINITY).is_err());
        assert_eq!(json_number_token(f64::NAN), "null");
    }

    #[test]
    fn strings_decode_and_strict_errors() {
        let s = src(r#"{"a": "é😀\n", "b": "\""}"#);
        assert_eq!(s.string_value(child(&s, s.root(), "a")), Some("é😀\n"));
        assert_eq!(s.string_value(child(&s, s.root(), "b")), Some("\""));
        assert_eq!(escape_json_string("a\"b\n\u{1}é"), "\"a\\\"b\\n\\u0001é\"");
        for bad in [
            "{\"a\": 1,}", "[1,]", "{\"a\": 01}", "{\"a\": 1", "{\"a\" 1}", "{\"a\": tru}",
            "{\"a\": \"\\ud83d\"}", "{\"a\": \"\\ude00\"}", "{\"a\": \"\\x\"}", "{'a': 1}", "{} {}", "",
        ] { assert!(Source::from_str(bad).is_err(), "should reject: {bad:?}"); }
        assert!(Source::from_bytes(vec![b'{', b'"', b'a', b'"', b':', b' ', 0xFF, b'}']).is_err());
        assert!(Source::from_bytes(b"{\"a\": \"\x01\"}".to_vec()).is_err());
        assert!(Source::from_str("\u{FEFF}{}").is_err()); let deep = "[".repeat(200) + &"]".repeat(200);
        assert!(Source::from_str(&deep).is_err());
        let dup = src("{\"a\": 1, \"a\": 2}");
        assert_eq!(dup.object_members(dup.root()).unwrap().len(), 2);
        assert_eq!(dup.number_f64(child(&dup, dup.root(), "a")), Some(1.0));
    }
}

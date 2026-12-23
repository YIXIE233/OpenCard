//! Segment map between oc-render logical positions (synthetic plain text:
//! atom = U+FFFC, breaks/paragraph separators = newline) and DSL source
//! bytes (the space RichTextSessionController bookmarks live in), plus the
//! sentinel-mark restyle shared by color preview paint and format toggles.
use oc_domain::markup::{self, Block, Document, Inline, InlineStyleSpec, Paragraph};

pub const ATOM_CHAR: char = '\u{FFFC}';

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct StyleFlags {
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strikethrough: bool,
}

impl StyleFlags {
    fn of(style: &InlineStyleSpec, parent: StyleFlags) -> Self {
        Self {
            bold: parent.bold || style.bold,
            italic: parent.italic || style.italic,
            underline: parent.underline || style.underline,
            strikethrough: parent.strikethrough || style.strikethrough,
        }
    }
    pub fn get(&self, kind: &str) -> bool {
        match kind {
            "bold" => self.bold,
            "italic" => self.italic,
            "underline" => self.underline,
            "strikethrough" => self.strikethrough,
            _ => false,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SegKind {
    Text,
    Binding,
    Icon,
    Image,
    Break,
}

/// One logical segment. `separator` segments are synthetic paragraph
/// newline slots; their DSL range is the gap between neighbours.
#[derive(Clone, Debug)]
pub struct Seg {
    pub kind: SegKind,
    pub value: String,
    pub log_start: usize,
    pub log_end: usize,
    pub dsl_start: usize,
    pub dsl_end: usize,
    pub flags: StyleFlags,
    pub separator: bool,
}

impl Seg {
    fn leaf(kind: SegKind, value: String, flags: StyleFlags) -> Self {
        let log_len = match kind {
            SegKind::Text => value.len(),
            SegKind::Break => 1,
            SegKind::Binding | SegKind::Icon | SegKind::Image => 3,
        };
        Self { kind, value, log_start: 0, log_end: log_len, dsl_start: 0, dsl_end: 0, flags, separator: false }
    }
    fn separator() -> Self {
        Self {
            kind: SegKind::Break,
            value: String::new(),
            log_start: 0,
            log_end: 1,
            dsl_start: 0,
            dsl_end: 0,
            flags: StyleFlags::default(),
            separator: true,
        }
    }
}

fn walk_inlines(children: &[Inline], flags: StyleFlags, out: &mut Vec<Seg>) {
    for child in children {
        match child {
            Inline::Text { value } => {
                if !value.is_empty() {
                    out.push(Seg::leaf(SegKind::Text, value.clone(), flags));
                }
            }
            Inline::Binding { expression } => out.push(Seg::leaf(SegKind::Binding, expression.clone(), flags)),
            Inline::Break => out.push(Seg::leaf(SegKind::Break, String::new(), flags)),
            Inline::Icon(node) => out.push(Seg::leaf(SegKind::Icon, node.key.clone(), flags)),
            Inline::Image(node) => out.push(Seg::leaf(SegKind::Image, node.src.clone(), flags)),
            Inline::Span { style, children } => walk_inlines(children, StyleFlags::of(style, flags), out),
        }
    }
}

fn walk_paragraphs(doc: &Document, out: &mut Vec<Seg>) {
    let mut first = true;
    for block in &doc.blocks {
        match block {
            Block::Paragraph(p) => {
                if !first {
                    out.push(Seg::separator());
                }
                first = false;
                walk_inlines(&p.children, StyleFlags::default(), out);
            }
            Block::List { items, .. } => {
                for item in items {
                    for p in item {
                        if !first {
                            out.push(Seg::separator());
                        }
                        first = false;
                        walk_inlines(&p.children, StyleFlags::default(), out);
                    }
                }
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TokKind {
    Text,
    Binding,
    Icon,
    Image,
    Break,
}

struct LeafTok {
    kind: TokKind,
    value: String,
    start: usize,
    end: usize,
}

fn token_bytes(source: &str) -> Vec<LeafTok> {
    let lexed = markup::lex_card_markup(source);
    let mut utf16_off = vec![0usize];
    let mut byte_off = vec![0usize];
    for c in source.chars() {
        utf16_off.push(utf16_off.last().unwrap() + c.len_utf16());
        byte_off.push(byte_off.last().unwrap() + c.len_utf8());
    }
    let to_byte = |u16pos: usize| -> usize {
        match utf16_off.binary_search(&u16pos) {
            Ok(i) => byte_off[i],
            Err(i) => byte_off[i.saturating_sub(1).min(byte_off.len() - 1)],
        }
    };
    let starts: Vec<usize> = lexed.tokens.iter().map(|t| to_byte(t.offset())).collect();
    let mut out = Vec::new();
    for (i, tok) in lexed.tokens.iter().enumerate() {
        let end = starts.get(i + 1).copied().unwrap_or(source.len()).min(source.len());
        let (kind, value) = match tok {
            markup::Token::Text { value, .. } => (TokKind::Text, value.clone()),
            markup::Token::Binding { expression, .. } => (TokKind::Binding, expression.clone()),
            markup::Token::Tag { name, .. } => match name.to_lowercase().as_str() {
                "icon" => (TokKind::Icon, String::new()),
                "img" => (TokKind::Image, String::new()),
                "br" => (TokKind::Break, String::new()),
                _ => continue,
            },
            markup::Token::Newline { .. } => (TokKind::Break, String::new()),
            _ => continue,
        };
        out.push(LeafTok { kind, value, start: starts[i], end: end.max(starts[i]) });
    }
    out
}

fn scan_tag_end(source: &str, at: usize) -> usize {
    let bytes = source.as_bytes();
    let mut i = at;
    while i < bytes.len() && bytes[i] != b'(' {
        if !(bytes[i] == b'@' || bytes[i].is_ascii_alphanumeric()) {
            break;
        }
        i += 1;
    }
    if i >= bytes.len() || bytes[i] != b'(' {
        return i.min(source.len());
    }
    let (mut depth, mut quote) = (0i32, None::<u8>);
    while i < bytes.len() {
        let ch = bytes[i];
        if quote.is_some() {
            if ch == b'\\' {
                i += 1;
            } else if Some(ch) == quote {
                quote = None;
            }
        } else if ch == b'"' || ch == b'\'' {
            quote = Some(ch);
        } else if ch == b'(' {
            depth += 1;
        } else if ch == b')' {
            depth -= 1;
            if depth == 0 {
                return i + 1;
            }
        }
        i += 1;
    }
    source.len()
}

fn fallback_range(source: &str, seg: &Seg, from: usize) -> (usize, usize) {
    let from = from.min(source.len());
    let hay = &source[from..];
    let find = |needle: &str| hay.find(needle).map(|p| from + p);
    match seg.kind {
        SegKind::Text => {
            let enc = markup::escape_markup_text(&seg.value);
            match find(&enc) {
                Some(s) => (s, s + enc.len()),
                None => (from, from),
            }
        }
        SegKind::Binding => match find("{{") {
            Some(s) => match source[s + 2..].find("}}") {
                Some(e) => (s, s + 2 + e + 2),
                None => (s, source.len()),
            },
            None => (from, from),
        },
        SegKind::Icon => match find("@icon(") {
            Some(s) => (s, scan_tag_end(source, s)),
            None => (from, from),
        },
        SegKind::Image => match find("@img(") {
            Some(s) => (s, scan_tag_end(source, s)),
            None => (from, from),
        },
        SegKind::Break => {
            if let Some(s) = find("\n") {
                (s, s + 1)
            } else if let Some(s) = find("@br") {
                (s, scan_tag_end(source, s).max(s + 3))
            } else {
                (from, from)
            }
        }
    }
}

fn tok_matches(seg: &Seg, tok: &LeafTok) -> bool {
    match seg.kind {
        SegKind::Text => tok.kind == TokKind::Text && tok.value == seg.value,
        SegKind::Binding => tok.kind == TokKind::Binding && tok.value == seg.value,
        SegKind::Icon => tok.kind == TokKind::Icon,
        SegKind::Image => tok.kind == TokKind::Image,
        SegKind::Break => tok.kind == TokKind::Break,
    }
}

/// Build the full segment map for one parsed document + its source text.
pub fn build_segments(doc: &Document, source: &str) -> Vec<Seg> {
    let mut segs = Vec::new();
    walk_paragraphs(doc, &mut segs);
    let toks = token_bytes(source);
    let (mut cursor, mut byte_cursor) = (0usize, 0usize);
    for seg in segs.iter_mut().filter(|s| !s.separator) {
        let found = (cursor..toks.len()).find(|&j| tok_matches(seg, &toks[j]));
        let (start, end) = match found {
            Some(j) => {
                cursor = j + 1;
                (toks[j].start, toks[j].end)
            }
            None => fallback_range(source, seg, byte_cursor),
        };
        seg.dsl_start = start;
        seg.dsl_end = end.max(start);
        byte_cursor = byte_cursor.max(seg.dsl_end);
    }
    let mut log = 0usize;
    for seg in segs.iter_mut() {
        let len = seg.log_end - seg.log_start;
        seg.log_start = log;
        seg.log_end = log + len;
        log += len;
    }
    for i in 0..segs.len() {
        if !segs[i].separator {
            continue;
        }
        let prev = segs[..i].iter().rev().find(|s| !s.separator).map_or(0, |s| s.dsl_end);
        let next = segs[i + 1..].iter().find(|s| !s.separator).map_or(prev, |s| s.dsl_start).max(prev);
        segs[i].dsl_start = prev;
        segs[i].dsl_end = next;
    }
    segs
}

/// Synthetic plain text in the same logical space as oc-render Stops.
pub fn logical_plain(segs: &[Seg]) -> String {
    let mut out = String::new();
    for seg in segs {
        match seg.kind {
            SegKind::Text if !seg.separator => out.push_str(&seg.value),
            SegKind::Break => out.push('\n'),
            _ => out.push(ATOM_CHAR),
        }
    }
    out
}

fn dsl_len_of(c: char) -> usize {
    c.len_utf8() + if matches!(c, '@' | '{' | '}' | '\\') { 1 } else { 0 }
}

/// DSL bytes consumed by chars of `value` with value-byte offset < `upto`.
pub fn encoded_len(value: &str, upto: usize) -> usize {
    let upto = floor_char_boundary(value, upto);
    value[..upto].chars().map(dsl_len_of).sum()
}

/// Value byte offset whose encoded length is the largest <= `dsl_off`.
pub fn value_byte_at(value: &str, dsl_off: usize) -> usize {
    let (mut used, mut pos) = (0usize, 0usize);
    for c in value.chars() {
        let w = dsl_len_of(c);
        if used + w > dsl_off {
            break;
        }
        used += w;
        pos += c.len_utf8();
    }
    pos
}

pub fn floor_char_boundary(s: &str, mut pos: usize) -> usize {
    pos = pos.min(s.len());
    while pos > 0 && !s.is_char_boundary(pos) {
        pos -= 1;
    }
    pos
}

/// Map a DSL source byte offset to a logical byte offset.
pub fn dsl_to_logical(segs: &[Seg], pos: usize) -> usize {
    for seg in segs {
        if pos < seg.dsl_start {
            return seg.log_start;
        }
        if pos <= seg.dsl_end {
            if seg.kind == SegKind::Text && !seg.separator {
                let inner = value_byte_at(&seg.value, pos - seg.dsl_start);
                return seg.log_start + inner;
            }
            let mid = seg.dsl_start + (seg.dsl_end - seg.dsl_start) / 2;
            return if pos <= mid { seg.log_start } else { seg.log_end };
        }
    }
    segs.last().map_or(0, |s| s.log_end)
}

/// Map a logical byte offset back to a DSL source byte offset.
pub fn logical_to_dsl(segs: &[Seg], pos: usize) -> usize {
    for seg in segs {
        if pos < seg.log_start {
            return seg.dsl_start;
        }
        if pos <= seg.log_end {
            if seg.kind == SegKind::Text && !seg.separator {
                let inner = floor_char_boundary(&seg.value, pos - seg.log_start);
                return seg.dsl_start + encoded_len(&seg.value, inner);
            }
            return if pos <= seg.log_start { seg.dsl_start } else { seg.dsl_end };
        }
    }
    segs.last().map_or(0, |s| s.dsl_end)
}

/// DSL ranges of every atom (binding/icon/image) segment, in order.
pub fn atom_ranges(segs: &[Seg]) -> Vec<(usize, usize)> {
    segs.iter()
        .filter(|s| matches!(s.kind, SegKind::Binding | SegKind::Icon | SegKind::Image))
        .map(|s| (s.dsl_start, s.dsl_end))
        .collect()
}

/// True when every leaf inside [dsl_start, dsl_end) carries the style flag
/// (decides toggle on vs off).
pub fn range_all_flagged(segs: &[Seg], dsl_start: usize, dsl_end: usize, kind: &str) -> bool {
    let mut seen = false;
    for seg in segs {
        if seg.separator || seg.dsl_end <= dsl_start || seg.dsl_start >= dsl_end {
            continue;
        }
        seen = true;
        if !seg.flags.get(kind) {
            return false;
        }
    }
    seen
}

struct Restyler<'a> {
    start: char,
    end: char,
    phase: u8,
    merge: &'a dyn Fn(&mut InlineStyleSpec),
}

impl<'a> Restyler<'a> {
    fn split(&mut self, children: Vec<Inline>) -> [Vec<Inline>; 3] {
        let mut groups: [Vec<Inline>; 3] = Default::default();
        for child in children {
            match child {
                Inline::Text { value } => {
                    let mut rest = value.as_str();
                    while let Some((before, after)) = rest.split_once([self.start, self.end]) {
                        if !before.is_empty() {
                            groups[self.phase as usize].push(Inline::Text { value: before.into() });
                        }
                        self.phase = if rest[before.len()..].starts_with(self.start) { 1 } else { 2 };
                        rest = after;
                    }
                    if !rest.is_empty() {
                        groups[self.phase as usize].push(Inline::Text { value: rest.into() });
                    }
                }
                Inline::Span { style, children } => {
                    for (i, part) in self.split(children).into_iter().enumerate() {
                        if part.is_empty() {
                            continue;
                        }
                        let mut style = style.clone();
                        if i == 1 {
                            (self.merge)(&mut style);
                        }
                        if style == InlineStyleSpec::default() {
                            groups[i].extend(part);
                        } else {
                            groups[i].push(Inline::Span { style, children: part });
                        }
                    }
                }
                atom => groups[self.phase as usize].push(atom),
            }
        }
        groups
    }

    fn apply(&mut self, p: &mut Paragraph) {
        let [mut before, selected, after] = self.split(std::mem::take(&mut p.children));
        if !selected.is_empty() {
            before.extend(wrap_selected(selected, self.merge));
        }
        before.extend(after);
        p.children = before;
    }
}

fn wrap_selected(selected: Vec<Inline>, merge: &dyn Fn(&mut InlineStyleSpec)) -> Vec<Inline> {
    if selected.len() == 1 {
        if let Inline::Span { style, children } = &selected[0] {
            let mut style = style.clone();
            merge(&mut style);
            if style == InlineStyleSpec::default() {
                return children.clone();
            }
            return vec![Inline::Span { style, children: children.clone() }];
        }
    }
    let mut style = InlineStyleSpec::default();
    merge(&mut style);
    if style == InlineStyleSpec::default() {
        return selected;
    }
    vec![Inline::Span { style, children: selected }]
}

/// Parse `source` with sentinel boundaries at [start, end), merge into
/// every style span covering the range, return the document. Mirrors
/// richtext/mark.rs semantics; used for preview paint and toggles.
pub fn restyled_document(
    source: &str,
    start: usize,
    end: usize,
    merge: &dyn Fn(&mut InlineStyleSpec),
) -> Result<Document, String> {
    if start > end || end > source.len() {
        return Err("selection range is no longer valid".into());
    }
    let mut free = ('\u{e000}'..='\u{f8ff}').filter(|c| !source.contains(*c));
    let s = free.next().ok_or("no free selection boundary")?;
    let e = free.next().ok_or("no free selection boundary")?;
    let mut text = source.to_string();
    text.insert(end, e);
    text.insert(start, s);
    let parsed = markup::parse_card_markup(&text);
    if !parsed.valid {
        return Err("selection crosses invalid markup".into());
    }
    let mut doc = parsed.document;
    let mut r = Restyler { start: s, end: e, phase: 0, merge };
    for block in &mut doc.blocks {
        match block {
            Block::Paragraph(p) => r.apply(p),
            Block::List { items, .. } => {
                for p in items.iter_mut().flatten() {
                    r.apply(p);
                }
            }
        }
    }
    if r.phase != 2 {
        return Err("selection boundary inside an atomic tag".into());
    }
    Ok(doc)
}

/// Document with `preedit` spliced at [start, end) for IME paint only.
pub fn preedit_document(source: &str, start: usize, end: usize, preedit: &str) -> Result<Document, String> {
    if start > end || end > source.len() {
        return Err("selection range is no longer valid".into());
    }
    let mut text = String::with_capacity(source.len() + preedit.len());
    text.push_str(&source[..start]);
    text.push_str(&markup::escape_markup_text(preedit));
    let preedit_end = text.len();
    text.push_str(&source[end..]);
    restyled_document(&text, start, preedit_end, &|style| style.underline = true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segs_of(src: &str) -> Vec<Seg> {
        let doc = markup::parse_card_markup(src).document;
        build_segments(&doc, src)
    }

    #[test]
    fn logical_round_trip_covers_atoms_and_escapes() {
        let src = "hi @icon(home) a\\@b {{hero.hp}}!";
        let segs = segs_of(src);
        for d in [0usize, 3, 16, 19, 20, 31] {
            let back = logical_to_dsl(&segs, dsl_to_logical(&segs, d));
            assert_eq!(back, d, "dsl {d}");
        }
        let atom = atom_ranges(&segs);
        assert_eq!(atom.len(), 2);
        assert_eq!(&src[atom[0].0..atom[0].1], "@icon(home)");
        assert_eq!(&src[atom[1].0..atom[1].1], "{{hero.hp}}");
        let plain = logical_plain(&segs);
        assert!(plain.contains(ATOM_CHAR));
        assert!(plain.contains("a@b"));
    }

    #[test]
    fn restyle_wraps_then_unwraps() {
        let doc = restyled_document("hello world", 0, 5, &|s| s.bold = true).unwrap();
        let out = markup::serialize_card_markup(&doc);
        assert_eq!(out, "@bold{hello} world");
        let off = restyled_document(&out, 6, 11, &|s| s.bold = false).unwrap();
        assert_eq!(markup::serialize_card_markup(&off), "hello world");
    }

    #[test]
    fn flagged_range_detects_existing_bold() {
        let segs = segs_of("@bold{abc} de");
        assert!(range_all_flagged(&segs, 6, 9, "bold"));
        assert!(!range_all_flagged(&segs, 6, 13, "bold"));
    }
}

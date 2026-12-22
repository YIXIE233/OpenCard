//! Card Markup DSL: LL(2) lexer, parser, canonical serializer. Pure-function port of
//! `opencard-app/src/features/card-rendering/markup/` (Lexer/Parser/Serializer/Types + spec).
//! Diagnostics never throw. Offsets match JavaScript UTF-16 indices. No TS cache.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum DiagCode { UnclosedTag, InvalidArgument, InvalidStructure }
impl DiagCode {
    pub fn as_str(self) -> &'static str {
        match self { DiagCode::UnclosedTag => "unclosed-tag", DiagCode::InvalidArgument => "invalid-argument",
            DiagCode::InvalidStructure => "invalid-structure" } } }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Diagnostic { pub code: DiagCode, pub offset: usize, pub message: String }
fn diag(code: DiagCode, offset: usize, message: String) -> Diagnostic { Diagnostic { code, offset, message } }
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Alignment { Start, Center, End, #[default] Justify }
impl Alignment {
    pub fn as_str(self) -> &'static str {
        match self { Alignment::Start => "start", Alignment::Center => "center", Alignment::End => "end", Alignment::Justify => "justify" }
    }
    fn from_lower(s: &str) -> Option<Self> {
        Some(match s { "start" => Alignment::Start, "center" => Alignment::Center, "end" => Alignment::End,
            "justify" => Alignment::Justify, _ => return None }) } }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum IconScope { Current, Host, Package }
impl IconScope { pub fn as_str(self) -> &'static str { match self { IconScope::Current => "current", IconScope::Host => "host",
    IconScope::Package => "package" } } }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ImageFit { Contain, Cover, Fill }
impl ImageFit { pub fn as_str(self) -> &'static str { match self { ImageFit::Contain => "contain", ImageFit::Cover => "cover",
    ImageFit::Fill => "fill" } } }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ImageAlign { Start, Center, End }
impl ImageAlign { pub fn as_str(self) -> &'static str { match self { ImageAlign::Start => "start", ImageAlign::Center => "center",
    ImageAlign::End => "end" } } }
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TextStroke { pub color: String, pub width: String }
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TextShadow { pub color: String, pub offset_x: String, pub offset_y: String, pub blur: String }
/// Lengths keep author's original text (incl. unit) for lossless round-trip.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct InlineStyleSpec {
    pub bold: bool, pub italic: bool, pub underline: bool, pub strikethrough: bool,
    pub color: Option<String>, pub background_color: Option<String>, pub font_size: Option<String>,
    pub font_family: Option<String>, pub letter_spacing: Option<String>, pub fill_source: Option<String>,
    pub stroke: Option<TextStroke>, pub shadow: Option<TextShadow>, }
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Inline {
    Text { value: String }, Binding { expression: String }, Break,
    Icon(IconNode), Image(ImageNode), Span { style: InlineStyleSpec, children: Vec<Inline> }, }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IconNode { pub key: String, pub pkg: Option<String>, pub version: Option<String>, pub scope: Option<IconScope>,
    pub size: Option<String> }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImageNode { pub src: String, pub width: Option<String>, pub height: Option<String>, pub fit: Option<ImageFit>,
    pub align: Option<ImageAlign> }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Paragraph { pub align: Option<Alignment>, pub children: Vec<Inline> }
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Block { Paragraph(Paragraph), List { ordered: bool, items: Vec<Vec<Paragraph>> } }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Document { pub source: String, pub blocks: Vec<Block> }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParseResult { pub document: Document, pub diagnostics: Vec<Diagnostic>, pub valid: bool }
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Token {
    Text { value: String, offset: usize }, Binding { expression: String, offset: usize },
    Tag { name: String, args: Option<String>, offset: usize }, Open { offset: usize },
    Close { offset: usize }, Newline { offset: usize }, Eof { offset: usize }, }
impl Token {
    pub fn offset(&self) -> usize {
        match self { Token::Text { offset, .. } | Token::Binding { offset, .. } | Token::Tag { offset,
            .. } | Token::Open { offset } | Token::Close { offset } | Token::Newline { offset } | Token::Eof { offset } => *offset } } }
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LexResult { pub tokens: Vec<Token>, pub diagnostics: Vec<Diagnostic> }
fn find_args_end(chars: &[char], open: usize) -> Option<usize> {
    let (mut depth, mut quote, mut i) = (0i32, None, open);
    while i < chars.len() {
        let ch = chars[i];
        if let Some(q) = quote { if ch == '\\' { i += 1; } else if ch == q { quote = None; } }
        else if ch == '"' || ch == '\'' { quote = Some(ch); }
        else if ch == '(' { depth += 1; }
        else if ch == ')' { depth -= 1; if depth == 0 { return Some(i); } }
        i += 1; }
    None }
/// LL(2): after TAG, one lookahead char decides a following OPEN.
pub fn lex_card_markup(source: &str) -> LexResult {
    let chars: Vec<char> = source.chars().collect();
    let mut code_unit_off: Vec<usize> = Vec::with_capacity(chars.len() + 1);
    let (mut acc, mut tokens, mut diagnostics) = (0usize, Vec::new(), Vec::new());
    for c in &chars { code_unit_off.push(acc); acc += c.len_utf16(); }
    code_unit_off.push(acc);
    let (mut text, mut text_start, mut i) = (String::new(), 0usize, 0usize);
    macro_rules! push_text { ($s:expr) => {{ if text.is_empty() { text_start = i; } text.push_str($s); }} }
    macro_rules! flush { () => { if !text.is_empty() { tokens.push(Token::Text { value: std::mem::take(&mut text),
        offset: code_unit_off[text_start] }); } } }
    macro_rules! emit { ($t:expr) => {{ flush!(); tokens.push($t); }} }
    while i < chars.len() {
        let ch = chars[i];
        let next = chars.get(i + 1).copied();
        if ch == '\\' && matches!(next, Some('@' | '{' | '}' | '\\')) { push_text!(&next.unwrap().to_string()); i += 2; }
        else if ch == '\n' { emit!(Token::Newline { offset: code_unit_off[i] }); i += 1; }
        else if ch == '\r' { i += 1; }
        else if ch == '}' { emit!(Token::Close { offset: code_unit_off[i] }); i += 1; }
        else if ch == '{' && next == Some('{') {
            let mut end = None;
            let mut j = i + 2;
            while j + 1 < chars.len() { if chars[j] == '}' && chars[j + 1] == '}' { end = Some(j); break; } j += 1; }
            match end {
                None => {
                    diagnostics.push(diag(DiagCode::UnclosedTag, code_unit_off[i], "绑定表达式缺少结尾的 }}".into()));
                    push_text!("{");
                    i += 1;
                }
                Some(e) => { let expr: String = chars[i + 2..e].iter().collect(); emit!(Token::Binding { expression: expr.trim().into(),
                    offset: code_unit_off[i] }); i = e + 2; } }
        } else if ch == '@' {
            let (ns, mut ne) = (i + 1, i + 1);
            while ne < chars.len() && chars[ne].is_ascii_alphanumeric() { ne += 1; }
            if !(ne > ns && chars[ns].is_ascii_alphabetic()) { push_text!("@"); i += 1; continue; }
            let name: String = chars[ns..ne].iter().collect();
            let lower = name.to_lowercase();
            let after = chars.get(ne).copied();
            let is_br = lower == "br" && (after == Some('(') || after.is_none() || after.map(|c| c.is_whitespace()).unwrap_or(false));
            if !is_br && after != Some('(') && after != Some('{') { let s: String = chars[i..ne].iter().collect(); push_text!(&s);
                i = ne; continue; }
            let start = i;
            i = ne;
            let mut args = None;
            if chars.get(i) == Some(&'(') {
                match find_args_end(&chars, i) {
                    None => { diagnostics.push(diag(DiagCode::UnclosedTag, code_unit_off[start], format!("@{name} 的参数缺少 )")));
                        let s: String = chars[start..=i].iter().collect(); push_text!(&s); i += 1; continue; }
                    Some(close) => { args = Some(chars[i + 1..close].iter().collect()); i = close + 1; } } }
            emit!(Token::Tag { name: name.clone(), args, offset: code_unit_off[start] });
            let bodyless = ["br", "icon", "img"].contains(&lower.as_str());
            if !bodyless && chars.get(i) == Some(&'{') { tokens.push(Token::Open { offset: code_unit_off[i] }); i += 1; }
            else if bodyless && chars.get(i) == Some(&'{') && chars.get(i + 1) != Some(&'{') {
                diagnostics.push(diag(DiagCode::InvalidStructure, code_unit_off[i], format!("@{name} 没有正文，'{{' 按普通字符处理"))); }
        } else { push_text!(&ch.to_string()); i += 1; } }
    emit!(Token::Eof { offset: acc });
    LexResult { tokens, diagnostics } }
fn length_ok(value: &str, absolute_only: bool) -> bool {
    let s = value.trim();
    let b = s.as_bytes();
    let mut i = usize::from(b.first() == Some(&b'-'));
    let int_start = i;
    while i < b.len() && b[i].is_ascii_digit() { i += 1; }
    let int_digits = i - int_start;
    let (mut has_dot, mut frac_digits) = (false, 0usize);
    if b.get(i) == Some(&b'.') { has_dot = true; i += 1; let fs = i; while i < b.len() && b[i].is_ascii_digit() { i += 1;
        } frac_digits = i - fs; }
    if int_digits == 0 && !(has_dot && frac_digits > 0) { return false; }
    let unit = s[i..].to_lowercase();
    if absolute_only { ["mm", "cm", "in", "pt"].contains(&unit.as_str()) } else { ["mm", "cm", "in", "pt", "em", "rem",
        "%"].contains(&unit.as_str()) } }
pub fn is_length(value: &str) -> bool { length_ok(value, false) }
pub fn is_absolute_length(value: &str) -> bool { length_ok(value, true) }
#[derive(Clone, Debug)]
struct Arg { key: String, value: String }
fn split_top_level(text: &str, comma: bool) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let (mut parts, mut depth, mut quote, mut start, mut i) = (Vec::new(), 0i32, None, 0usize, 0usize);
    while i < chars.len() {
        let ch = chars[i];
        if let Some(q) = quote { if ch == '\\' { i += 1; } else if ch == q { quote = None; } }
        else if ch == '"' || ch == '\'' { quote = Some(ch); }
        else if ch == '(' { depth += 1; }
        else if ch == ')' { depth -= 1; }
        else if depth == 0 && ((comma && ch == ',') || (!comma && ch.is_whitespace())) {
            let raw: String = chars[start..i].iter().collect();
            let p = raw.trim();
            if !p.is_empty() || comma { parts.push(p.into()); }
            start = i + 1; }
        i += 1; }
    let raw: String = chars[start..].iter().collect();
    let p = raw.trim();
    if !p.is_empty() || comma { parts.push(p.into()); }
    parts }
fn unquote(raw: &str) -> String {
    let value = raw.trim();
    let chars: Vec<char> = value.chars().collect();
    if chars.len() < 2 || (chars[0] != '"' && chars[0] != '\'') || chars[chars.len() - 1] != chars[0] { return value.into(); }
    let inner = &chars[1..chars.len() - 1];
    let (mut out, mut i) = (String::new(), 0usize);
    while i < inner.len() {
        if inner[i] == '\\' && i + 1 < inner.len() && matches!(inner[i + 1], '"' | '\'' | '\\') { out.push(inner[i + 1]); i += 2; }
        else { out.push(inner[i]); i += 1; } }
    out }
fn valid_arg_key(key: &str) -> bool {
    let mut cs = key.chars();
    matches!(cs.next(), Some(c) if c.is_ascii_alphabetic()) && cs.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') }
fn parse_args(raw: &Option<String>) -> Vec<Arg> {
    let Some(raw) = raw else { return Vec::new() };
    if raw.trim().is_empty() { return Vec::new(); }
    split_top_level(raw, true).into_iter().map(|part| match part.find('=') {
        Some(eq) if eq > 0 && valid_arg_key(part[..eq].trim().to_lowercase().as_str()) => Arg { key: part[..eq].trim().to_lowercase(),
            value: unquote(&part[eq + 1..]) },
        _ => Arg { key: String::new(), value: unquote(&part) },
    }).collect() }
#[derive(Clone, Copy, PartialEq, Eq)]
enum Flag { Bold, Italic, Underline, Strikethrough }
fn flag_of(name: &str) -> Option<Flag> {
    Some(match name { "b" | "bold" => Flag::Bold, "i" | "italic" => Flag::Italic, "u" | "underline" => Flag::Underline,
        "s" | "strikethrough" => Flag::Strikethrough, _ => return None }) }
fn set_flag(s: &mut InlineStyleSpec, f: Flag) {
    match f { Flag::Bold => s.bold = true, Flag::Italic => s.italic = true, Flag::Underline => s.underline = true,
        Flag::Strikethrough => s.strikethrough = true } }
const BLOCK_TAGS: [&str; 2] = ["align", "list"];
const BARE_FLAGS: [&str; 4] = ["b", "i", "u", "s"];
pub fn parse_card_markup(source: &str) -> ParseResult {
    let lexed = lex_card_markup(source);
    let mut p = Parser { tokens: lexed.tokens, diagnostics: lexed.diagnostics, pos: 0 };
    let blocks = p.parse_blocks(0);
    let valid = p.diagnostics.is_empty();
    ParseResult { document: Document { source: source.into(), blocks }, diagnostics: p.diagnostics, valid } }
struct Parser { tokens: Vec<Token>, diagnostics: Vec<Diagnostic>, pos: usize }
type TagInfo = (String, Option<String>, usize);
fn tag_info(t: &Token) -> Option<TagInfo> { match t { Token::Tag { name, args, offset } => Some((name.clone(), args.clone(), *offset)),
    _ => None } }
impl Parser {
    fn peek(&self) -> Token { self.tokens.get(self.pos).cloned().unwrap_or_else(|| self.tokens.last().cloned().unwrap()) }
    fn next_tok(&mut self) -> Token { let t = self.peek(); if !matches!(t, Token::Eof { .. }) { self.pos += 1; } t }
    fn rep(&mut self, code: DiagCode, offset: usize, message: String) { self.diagnostics.push(diag(code, offset, message)); }
    fn body<T, F: FnOnce(&mut Self) -> T>(&mut self, tag: &TagInfo, parse: F) -> Option<T> {
        if !matches!(self.peek(), Token::Open { .. }) { return None; }
        self.next_tok();
        let content = parse(self);
        if matches!(self.peek(), Token::Close { .. }) { self.next_tok(); } else { self.rep(DiagCode::UnclosedTag, tag.2,
            format!("@{} 缺少结尾的 }}", tag.0)); }
        Some(content) }
    fn parse_blocks(&mut self, depth: usize) -> Vec<Block> {
        let (mut blocks, mut current) = (Vec::new(), Vec::new());
        let (mut in_para, mut empty_tail) = (true, false);
        loop {
            let token = self.peek();
            if matches!(token, Token::Eof { .. }) || (matches!(token, Token::Close { .. }) && depth > 0) { break; }
            if matches!(token, Token::Newline { .. }) {
                self.next_tok();
                if in_para { blocks.push(Block::Paragraph(Paragraph { align: None, children: std::mem::take(&mut current) }));
                    empty_tail = true; }
                else { in_para = true; empty_tail = false; }
                continue; }
            if let Some(tag) = tag_info(&token).filter(|t| BLOCK_TAGS.contains(&t.0.to_lowercase().as_str())) {
                self.next_tok();
                if !current.is_empty() { blocks.push(Block::Paragraph(Paragraph { align: None, children: std::mem::take(&mut current) })); }
                blocks.extend(self.parse_block_tag(&tag, depth));
                in_para = false;
                continue; }
            if !in_para { in_para = true; empty_tail = false; }
            current.extend(self.parse_inline_item()); }
        if in_para && (!current.is_empty() || empty_tail) { blocks.push(Block::Paragraph(Paragraph { align: None, children: current })); }
        blocks }
    fn parse_block_tag(&mut self, tag: &TagInfo, depth: usize) -> Vec<Block> {
        let name = tag.0.to_lowercase();
        let args = parse_args(&tag.1);
        if name == "list" {
            let mut ordered = false;
            if !args.is_empty() {
                if args.len() == 1 && args[0].key.is_empty() && args[0].value.to_lowercase() == "ordered" { ordered = true; }
                else { self.rep(DiagCode::InvalidArgument, tag.2, "@list 只接受一个 ordered 标记".into()); } }
            return match self.body(tag, |p| p.parse_list_items()) {
                None => { self.rep(DiagCode::InvalidStructure, tag.2, "@list 缺少正文".into()); Vec::new() }
                Some(items) => vec![Block::List { ordered, items }], }; }
        let mut align = None;
        if args.len() != 1 || !args[0].key.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, "@align 需要且只需要一个方向参数".into()); }
        else {
            align = Alignment::from_lower(&args[0].value.to_lowercase());
            if align.is_none() { let v = if args[0].value.is_empty() { "(空)".into() } else { args[0].value.clone() };
                self.rep(DiagCode::InvalidArgument, tag.2, format!("@align 不支持的方向：{v}")); } }
        match self.body(tag, |p| p.parse_blocks(depth + 1)) {
            None => { self.rep(DiagCode::InvalidStructure, tag.2, "@align 缺少正文".into()); Vec::new() }
            Some(b) if b.is_empty() => vec![Block::Paragraph(Paragraph { align, children: Vec::new() })],
            Some(blocks) => match align {
                Some(a) => blocks.into_iter().map(|b| match b { Block::Paragraph(mut p) if p.align.is_none() => { p.align = Some(a);
                    Block::Paragraph(p) } other => other }).collect(),
                None => blocks, }, } }
    fn parse_list_items(&mut self) -> Vec<Vec<Paragraph>> {
        let mut items = Vec::new();
        loop {
            let token = self.peek();
            if matches!(token, Token::Eof { .. } | Token::Close { .. }) { break; }
            self.next_tok();
            if matches!(token, Token::Newline { .. }) { continue; }
            if let Token::Text { value, .. } = &token { if value.trim().is_empty() { continue; } }
            if let Some(tag) = tag_info(&token) {
                if tag.0.to_lowercase() == "item" {
                    match self.body(&tag, |p| p.parse_blocks(1)) {
                        None => self.rep(DiagCode::InvalidStructure, tag.2, "@item 缺少正文".into()),
                        Some(blocks) => { let off = tag.2; items.push(self.paragraphs_of(blocks, off)); } }
                } else { self.rep(DiagCode::InvalidStructure, token.offset(), "@list 内只能包含 @item".into()); let _ = self.body(&tag,
                    |p| p.parse_blocks(1)); }
                continue; }
            self.rep(DiagCode::InvalidStructure, token.offset(), "@list 内只能包含 @item".into()); }
        items }
    fn paragraphs_of(&mut self, blocks: Vec<Block>, offset: usize) -> Vec<Paragraph> {
        let mut out = Vec::new();
        for block in blocks {
            match block {
                Block::Paragraph(p) => out.push(p),
                Block::List { items, .. } => { self.rep(DiagCode::InvalidStructure, offset, "列表项内不支持嵌套列表，已展平为段落".into());
                    for i in items { out.extend(i); } } } }
        out }
    fn parse_inline_nodes(&mut self) -> Vec<Inline> {
        let mut nodes = Vec::new();
        loop {
            let token = self.peek();
            if matches!(token, Token::Eof { .. } | Token::Close { .. }) { break; }
            if matches!(token, Token::Newline { .. }) { self.next_tok(); nodes.push(Inline::Break); continue; }
            nodes.extend(self.parse_inline_item()); }
        nodes }
    fn parse_inline_item(&mut self) -> Vec<Inline> {
        let token = self.next_tok();
        match &token {
            Token::Text { value, .. } => return vec![Inline::Text { value: value.clone() }],
            Token::Binding { expression, .. } => return vec![Inline::Binding { expression: expression.clone() }],
            Token::Close { .. } => return vec![Inline::Text { value: "}".into() }],
            Token::Open { .. } => return vec![Inline::Text { value: "{".into() }],
            Token::Tag { .. } => {}
            _ => return Vec::new(), }
        let tag = tag_info(&token).unwrap();
        let name = tag.0.to_lowercase();
        let args = parse_args(&tag.1);
        if name == "br" { if !args.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, "@br 不接受参数".into());
            } return vec![Inline::Break]; }
        if name == "icon" { return vec![Inline::Icon(self.build_icon(&tag, &args))]; }
        if name == "img" { return vec![Inline::Image(self.build_image(&tag, &args))]; }
        let content = self.body(&tag, |p| p.parse_inline_nodes());
        if BLOCK_TAGS.contains(&name.as_str()) { self.rep(DiagCode::InvalidStructure, tag.2, format!("@{name} 是块级标签，不能嵌在行内标签里"));
            return content.unwrap_or_default(); }
        if name == "item" { self.rep(DiagCode::InvalidStructure, tag.2, "@item 只能出现在 @list 内".into()); return content.unwrap_or_default(); }
        if flag_of(&name).is_none() && name != "style" {
            self.rep(DiagCode::InvalidStructure, tag.2, format!("未知标签 @{}", tag.0));
            let raw = match &tag.1 { None => String::new(), Some(a) => format!("({a})") };
            let lit = Inline::Text { value: format!("@{}{}", tag.0, raw) };
            return match content { Some(mut c) => { let mut v = vec![lit]; v.append(&mut c); v } None => vec![lit] }; }
        match content {
            None => { self.rep(DiagCode::InvalidStructure, tag.2, format!("@{name} 缺少正文")); vec![Inline::Text { value: format!("@{}",
                tag.0) }] }
            Some(children) => { let style = self.build_style(&tag, &name, &args); vec![Inline::Span { style, children }] } } }
    fn build_style(&mut self, tag: &TagInfo, name: &str, args: &[Arg]) -> InlineStyleSpec {
        let mut style = InlineStyleSpec::default();
        if let Some(flag) = flag_of(name) {
            if !args.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, format!("@{name} 不接受参数")); }
            set_flag(&mut style, flag);
            return style; }
        if args.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, "@style 缺少参数".into()); }
        for a in args { self.apply_style_arg(tag, &mut style, a); }
        style }
    fn apply_style_arg(&mut self, tag: &TagInfo, style: &mut InlineStyleSpec, arg: &Arg) {
        let (key, value) = (arg.key.as_str(), arg.value.as_str());
        if key.is_empty() {
            let flag_name = value.to_lowercase();
            if !BARE_FLAGS.contains(&flag_name.as_str()) { let v = if value.is_empty() { "(空)".to_string() } else { value.into() };
                self.rep(DiagCode::InvalidArgument, tag.2, format!("未知样式标记：{v}")); return; }
            set_flag(style, flag_of(&flag_name).unwrap());
            return; }
        if BARE_FLAGS.contains(&key) { self.rep(DiagCode::InvalidArgument, tag.2, format!("标记 {key} 不带值")); return; }
        match key {
            "color" | "bg" | "font" | "fill" => {
                if value.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, format!("{key} 为空")); }
                else if key == "color" { style.color = Some(value.into()); }
                else if key == "bg" { style.background_color = Some(value.into()); }
                else if key == "font" { style.font_family = Some(value.into()); }
                else { style.fill_source = Some(value.into()); } }
            "size" => if !is_length(value) { let v: String = if value.is_empty() { "(空)".into() } else { value.into() };
                self.rep(DiagCode::InvalidArgument, tag.2, format!("size 需要带单位的长度：{v}")); } else { style.font_size = Some(value.into()); },
            "spacing" => if !is_absolute_length(value) { self.rep(DiagCode::InvalidArgument, tag.2,
                format!("spacing 需要绝对单位（mm/cm/in/pt）：{value}")); } else { style.letter_spacing = Some(value.into()); },
            "stroke" => {
                let parts = split_top_level(value, false);
                if parts.len() < 2 { self.rep(DiagCode::InvalidArgument, tag.2, "stroke 需要 颜色 + 长度".into()); return; }
                if !is_absolute_length(&parts[1]) { self.rep(DiagCode::InvalidArgument, tag.2,
                    format!("stroke 长度需要绝对单位（mm/cm/in/pt）：{}", parts[1])); return; }
                style.stroke = Some(TextStroke { color: parts[0].clone(), width: parts[1].clone() }); }
            "shadow" => {
                let parts = split_top_level(value, false);
                if parts.len() < 4 { self.rep(DiagCode::InvalidArgument, tag.2, "shadow 需要 颜色 + x + y + 模糊".into()); return; }
                if !parts[1..4].iter().all(|p| is_absolute_length(p)) { self.rep(DiagCode::InvalidArgument, tag.2,
                    "shadow 偏移与模糊需要绝对单位（mm/cm/in/pt）".into()); return; }
                style.shadow = Some(TextShadow { color: parts[0].clone(), offset_x: parts[1].clone(), offset_y: parts[2].clone(),
                    blur: parts[3].clone() }); }
            _ => self.rep(DiagCode::InvalidArgument, tag.2, format!("未知样式键：{key}")), } }
    fn build_icon(&mut self, tag: &TagInfo, args: &[Arg]) -> IconNode {
        let mut icon = IconNode { key: String::new(), pkg: None, version: None, scope: None, size: None };
        for a in args {
            if a.key.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, format!("@icon 参数必须具名：{}", a.value)); continue; }
            match a.key.as_str() {
                "key" => icon.key = a.value.clone(), "pkg" => icon.pkg = Some(a.value.clone()),
                    "version" => icon.version = Some(a.value.clone()),
                "scope" => match a.value.as_str() { "current" => icon.scope = Some(IconScope::Current),
                    "host" => icon.scope = Some(IconScope::Host), "package" => icon.scope = Some(IconScope::Package),
                    _ => self.rep(DiagCode::InvalidArgument, tag.2, format!("@icon 不支持的 scope：{}", a.value)) },
                "size" => if !is_length(&a.value) { self.rep(DiagCode::InvalidArgument, tag.2, format!("@icon size 需要带单位的长度：{}",
                    a.value)); } else { icon.size = Some(a.value.clone()); },
                _ => self.rep(DiagCode::InvalidArgument, tag.2, format!("@icon 未知参数：{}", a.key)), } }
        if icon.key.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, "@icon 缺少 key".into()); }
        icon }
    fn build_image(&mut self, tag: &TagInfo, args: &[Arg]) -> ImageNode {
        let mut image = ImageNode { src: String::new(), width: None, height: None, fit: None, align: None };
        for a in args {
            if a.key.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, format!("@img 参数必须具名：{}", a.value)); continue; }
            match a.key.as_str() {
                "src" => image.src = a.value.clone(),
                "w" | "h" => if !is_length(&a.value) { self.rep(DiagCode::InvalidArgument, tag.2, format!("@img {} 需要带单位的长度：{}", a.key,
                    a.value)); } else if a.key == "w" { image.width = Some(a.value.clone());
                    } else { image.height = Some(a.value.clone()); },
                "fit" => match a.value.as_str() { "contain" => image.fit = Some(ImageFit::Contain),
                    "cover" => image.fit = Some(ImageFit::Cover), "fill" => image.fit = Some(ImageFit::Fill),
                    _ => self.rep(DiagCode::InvalidArgument, tag.2, format!("@img 不支持的 fit：{}", a.value)) },
                "align" => match a.value.as_str() { "start" => image.align = Some(ImageAlign::Start),
                    "center" => image.align = Some(ImageAlign::Center), "end" => image.align = Some(ImageAlign::End),
                    _ => self.rep(DiagCode::InvalidArgument, tag.2, format!("@img 不支持的 align：{}", a.value)) },
                _ => self.rep(DiagCode::InvalidArgument, tag.2, format!("@img 未知参数：{}", a.key)), } }
        if image.src.is_empty() { self.rep(DiagCode::InvalidArgument, tag.2, "@img 缺少 src".into()); }
        image } }
pub fn escape_markup_text(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars() { if matches!(c, '\\' | '@' | '{' | '}') { out.push('\\'); } out.push(c); }
    out }
fn quote_markup_arg(value: &str) -> String {
    let lead = value.chars().next().map(|c| c.is_whitespace()).unwrap_or(false);
    let trail = value.chars().last().map(|c| c.is_whitespace()).unwrap_or(false);
    if !value.is_empty() && !lead && !trail && !value.chars().any(|c| matches!(c,
        ',' | '"' | '\'' | '(' | ')' | '\\')) { return value.into(); }
    let mut out = String::from("\"");
    for c in value.chars() { if c == '"' || c == '\\' { out.push('\\'); } out.push(c); }
    out.push('"');
    out }
fn style_args(style: &InlineStyleSpec) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    if style.bold { args.push("b".into()); }
    if style.italic { args.push("i".into()); }
    if style.underline { args.push("u".into()); }
    if style.strikethrough { args.push("s".into()); }
    for (k, v) in [("color", &style.color), ("bg", &style.background_color), ("size", &style.font_size), ("font", &style.font_family),
        ("spacing", &style.letter_spacing), ("fill", &style.fill_source)] {
        if let Some(v) = v { args.push(format!("{k}={}", quote_markup_arg(v))); } }
    if let Some(s) = &style.stroke { args.push(format!("stroke={}", quote_markup_arg(&format!("{} {}", s.color, s.width)))); }
    if let Some(s) = &style.shadow { args.push(format!("shadow={}", quote_markup_arg(&format!("{} {} {} {}", s.color, s.offset_x,
        s.offset_y, s.blur)))); }
    args }
fn open_span(style: &InlineStyleSpec) -> String {
    let defined = [style.bold, style.italic, style.underline, style.strikethrough].iter().filter(|b| **b).count()
        + style.color.is_some() as usize + style.background_color.is_some() as usize + style.font_size.is_some() as usize
        + style.font_family.is_some() as usize + style.letter_spacing.is_some() as usize + style.fill_source.is_some() as usize
        + style.stroke.is_some() as usize + style.shadow.is_some() as usize;
    if defined == 1 {
        if style.bold { return "@bold{".into(); }
        if style.italic { return "@italic{".into(); }
        if style.underline { return "@underline{".into(); }
        if style.strikethrough { return "@strikethrough{".into(); } }
    format!("@style({}){{", style_args(style).join(",")) }
fn serialize_inline(node: &Inline) -> String {
    match node {
        Inline::Text { value } => value.split('\n').map(escape_markup_text).collect::<Vec<_>>().join("@br()"),
        Inline::Binding { expression } => format!("{{{{{expression}}}}}"),
        Inline::Break => "@br()".into(),
        Inline::Icon(i) => {
            let mut args = vec![format!("key={}", quote_markup_arg(&i.key))];
            if let Some(v) = &i.pkg { args.push(format!("pkg={}", quote_markup_arg(v))); }
            if let Some(v) = &i.version { args.push(format!("version={}", quote_markup_arg(v))); }
            if let Some(s) = &i.scope { args.push(format!("scope={}", s.as_str())); }
            if let Some(v) = &i.size { args.push(format!("size={}", quote_markup_arg(v))); }
            format!("@icon({})", args.join(",")) }
        Inline::Image(im) => {
            let mut args = vec![format!("src={}", quote_markup_arg(&im.src))];
            if let Some(v) = &im.width { args.push(format!("w={}", quote_markup_arg(v))); }
            if let Some(v) = &im.height { args.push(format!("h={}", quote_markup_arg(v))); }
            if let Some(f) = &im.fit { args.push(format!("fit={}", f.as_str())); }
            if let Some(a) = &im.align { args.push(format!("align={}", a.as_str())); }
            format!("@img({})", args.join(",")) }
        Inline::Span { style, children } => format!("{}{}}}", open_span(style),
            children.iter().map(serialize_inline).collect::<Vec<_>>().join("")), } }
fn serialize_paragraph(p: &Paragraph) -> String {
    let content: Vec<String> = p.children.iter().map(serialize_inline).collect();
    match p.align { Some(a) => format!("@align({}){{{}}}", a.as_str(), content.join("")), None => content.join("") } }
fn serialize_block(b: &Block) -> String {
    match b {
        Block::Paragraph(p) => serialize_paragraph(p),
        Block::List { ordered, items } => {
            let rendered: Vec<String> = items.iter().map(|item| format!("@item{{{}}}",
                item.iter().map(serialize_paragraph).collect::<Vec<_>>().join("\n"))).collect();
            format!("{}{}}}", if *ordered { "@list(ordered){" } else { "@list{" }, rendered.join("")) } } }
pub fn serialize_card_markup(document: &Document) -> String {
    document.blocks.iter().map(serialize_block).collect::<Vec<_>>().join("\n") }
#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    fn blocks(s: &str) -> Vec<Block> { parse_card_markup(s).document.blocks }
    fn kids(s: &str) -> Vec<Inline> { match &blocks(s)[0] { Block::Paragraph(p) => p.children.clone(), o => panic!("{o:?}") } }
    fn codes(s: &str) -> Vec<&'static str> { parse_card_markup(s).diagnostics.iter().map(|d| d.code.as_str()).collect() }
    fn text(v: &str) -> Inline { Inline::Text { value: v.into() } }
    #[test]
    fn binding_and_paragraphs() {
        let r = parse_card_markup("@bold{{{damage}}}");
        assert!(r.valid, "{:?}", r.diagnostics);
        let mut st = InlineStyleSpec::default();
        st.bold = true;
        assert_eq!(kids("@bold{{{damage}}}"), vec![Inline::Span { style: st,
            children: vec![Inline::Binding { expression: "damage".into() }] }]);
        assert_eq!(blocks("a\nb").len(), 2);
        match &kids("@bold{x\ny}")[0] { Inline::Span { children, .. } => assert_eq!(children, &vec![text("x"), Inline::Break,
            text("y")]), o => panic!("{o:?}") } }
    #[test]
    fn escapes_stray_and_styles() {
        assert_eq!(kids("\\@bold \\{x\\} a}b"), vec![text("@bold {x} a"), text("}"), text("b")]);
        let src = "@style(b,i,color=rgb(1,2,3),bg=#fff,size=18mm,stroke=#000 2mm,shadow=rgba(0,0,0,.5) 1mm 2mm 3mm,fill=art/x.png){hi}";
        match &kids(src)[0] {
            Inline::Span { style, .. } => {
                assert!(style.bold && style.italic);
                assert_eq!(style.color.as_deref(), Some("rgb(1,2,3)"));
                assert_eq!(style.font_size.as_deref(), Some("18mm"));
                assert_eq!(style.stroke, Some(TextStroke { color: "#000".into(), width: "2mm".into() }));
                assert_eq!(style.shadow.as_ref().map(|s| s.blur.as_str()), Some("3mm"));
                assert_eq!(style.fill_source.as_deref(), Some("art/x.png")); }
            o => panic!("{o:?}"), }
        let f = kids("@b{x}@i{y}@u{z}@s{w}");
        assert!(matches!(&f[0], Inline::Span { style, .. } if style.bold) && matches!(&f[3], Inline::Span { style,
            .. } if style.strikethrough)); }
    #[test]
    fn icon_image_align_list() {
        let pair = kids("@icon(key=a,pkg=p,version=1.0,scope=package,size=20mm)");
        assert_eq!(pair.len() + kids("@img(src=x.png,w=10mm,h=20mm,fit=cover,align=center)").len(), 2);
        assert!(codes("@icon(mana/fire)").contains(&"invalid-argument"));
        assert!(codes("@img(x.png,w=10mm)").contains(&"invalid-argument"));
        assert!(codes("@img(src=x.png,w=10)").contains(&"invalid-argument"));
        let aligns: Vec<Option<Alignment>> = blocks("@align(center){a\nb}\nc").iter().map(|b| match b { Block::Paragraph(p) => p.align,
            _ => None }).collect();
        assert_eq!(aligns, vec![Some(Alignment::Center), Some(Alignment::Center), None]);
        match &blocks("@list(ordered){@item{one}@item{two\nthree}}")[0] { Block::List { ordered,
            items } => assert!(*ordered && items.iter().map(|i| i.len()).collect::<Vec<_>>() == vec![1, 2]), o => panic!("{o:?}") }
        assert!(matches!(&blocks("@list{@item{x}}")[0], Block::List { ordered: false, .. })); }
    #[test]
    fn diagnostics_and_rejected_forms() {
        assert_eq!(codes("@bold{open"), vec!["unclosed-tag"]);
        assert_eq!(codes("@align(diagonal){x}"), vec!["invalid-argument"]);
        assert_eq!(codes("@bold{@list{@item{x}}}").into_iter().collect::<HashSet<_>>(), HashSet::from(["invalid-structure"]));
        assert!(!parse_card_markup("@nope{x}").valid);
        for s in ["@p{Hello}", "@ul{@li{x}}", "@ol{@li{x}}", "@color(red){c}", "@size(12mm){s}", "@font(serif){f}",
            "@mark(color=#ff0){m}", "@strong{x}", "@em{x}", "@strike{x}", "@del{x}"] { assert!(!parse_card_markup(s).valid, "{s}"); }
        assert_eq!(codes("@style(b=true){x}"), vec!["invalid-argument"]);
        assert_eq!(codes("@style(size=12){x}"), vec!["invalid-argument"]);
        assert!(parse_card_markup("@style(size=12mm){x}").valid && parse_card_markup("@style(size=0mm){x}").valid);
        assert_eq!(codes("@style(stroke=#000 2){x}"), vec!["invalid-argument"]);
        assert_eq!(codes("@style(stroke=#000){x}"), vec!["invalid-argument"]);
        assert_eq!(codes("@style(shadow=#000 1mm 2mm){x}"), vec!["invalid-argument"]);
        assert!(parse_card_markup("@style(stroke=#000 0.5pt){x}").valid); }
    #[test]
    fn br_forms_emails_lexer_lengths() {
        assert_eq!(kids("Line 1@br Line 2"), vec![text("Line 1"), Inline::Break, text(" Line 2")]);
        assert_eq!(kids("Line 1@br()Line 2"), vec![text("Line 1"), Inline::Break, text("Line 2")]);
        assert_eq!(kids("文字@br第二行"), vec![text("文字@br第二行")]);
        assert_eq!(kids("admin@br.com"), vec![text("admin@br.com")]);
        for t in ["user@example.com", "contact@color.com", "Hello @alice and @bob"] { let r = parse_card_markup(t);
            assert!(r.valid && r.diagnostics.is_empty()); assert_eq!(kids(t), vec![text(t)]); }
        assert!(parse_card_markup("@icon(key=\"shield\",scope=\"host\",size=\"24mm\")").valid);
        let lexed = lex_card_markup("@bold{{{damage}}}");
        assert!(lexed.diagnostics.is_empty() && matches!(lexed.tokens[2], Token::Binding { .. }));
        assert!(is_length("-1.5rem") && is_length(".5%") && !is_length("12") && is_absolute_length("2mm") && !is_absolute_length("2em"));
        assert_eq!(escape_markup_text("@{}\\x"), "\\@\\{\\}\\\\x"); }
    #[test]
    fn round_trips_and_canonical() {
        let samples = ["plain {{name}} text", "@bold{bold @italic{and italic}}",
            "@style(b,i,color=rgb(1,2,3),size=12mm,stroke=#000 2mm,shadow=#111 1mm 2mm 3mm,fill=art/a.png){x}",
            "@align(end){right}\n\nlast", "@list{@item{a}@item{b\n@align(center){c}}}\n@list(ordered){@item{x}}",
            "esc \\@ \\{ \\} \\\\ @icon(key=a/b,size=2em)@img(src=p.png)@br() tail",
            "@style(b){b}@style(font=\"Noto Sans, serif\"){f}@style(size=12mm){s}"];
        for src in samples {
            let first = parse_card_markup(src);
            assert!(first.valid, "{src}: {:?}", first.diagnostics);
            let ser = serialize_card_markup(&first.document);
            let second = parse_card_markup(&ser);
            assert!(second.valid && second.document.blocks == first.document.blocks, "{src} -> {ser}");
            assert_eq!(serialize_card_markup(&second.document), ser); }
        assert_eq!(serialize_card_markup(&parse_card_markup("@b{粗}@style(  color = red ){x}").document), "@bold{粗}@style(color=red){x}");
        let doc = Document { source: String::new(), blocks: vec![Block::Paragraph(Paragraph { align: None,
            children: vec![text("@bold{x} {{y}} \\ line\nbreak")] })] };
        let re = parse_card_markup(&serialize_card_markup(&doc));
        assert!(re.valid, "{:?}", re.diagnostics); } }

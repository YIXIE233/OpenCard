//! 92pt RGBA code minimap: syntect scopes are sampled through the same
//! EditorToken classifier as the NSH editor, then painted with tiny-skia.
//! Only text, folds, hunks, language or theme changes reparse; the viewport
//! thumb lives in TSX and moves without touching this cache.
use nsh_base::editor::EditorToken;
use nsh_core::{element::ImageSrc, prelude::*};
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::{BTreeMap, HashSet},
    hash::{Hash, Hasher},
    sync::{Arc, LazyLock},
};
use syntect::{
    easy::ScopeRegionIterator,
    parsing::{ParseState, ScopeStack, SyntaxSet},
    util::LinesWithEndings,
};
use tiny_skia::{Color, Paint, Pixmap, Rect, Transform};

pub(crate) const MINIMAP_WIDTH: u32 = 92;
const MAX_HEIGHT: usize = 4096;
const MAX_TEXT_BYTES: usize = 4_000_000;
static SYNTAX: LazyLock<SyntaxSet> = LazyLock::new(two_face::syntax::extra_newlines);

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Frame {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) pixels: Arc<[u8]>,
    pub(crate) rows: usize,
    pub(crate) visible_rows: usize,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Fold {
    pub(crate) start_line: usize,
    pub(crate) end_line: usize,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Hunk {
    pub(crate) old_start: usize,
    pub(crate) old_lines: usize,
    pub(crate) new_start: usize,
    pub(crate) new_lines: usize,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Request {
    pub(crate) text: String,
    pub(crate) language: String,
    pub(crate) dark: bool,
    pub(crate) folds: Vec<Fold>,
    pub(crate) hunks: Vec<Hunk>,
    pub(crate) background: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Row {
    Line(usize, bool),
    Deleted,
}

use EditorToken::{Attr, Built, Comment, Deletion, Keyword, Number, String as TokenString, Title};

fn token_colour(scopes: &ScopeStack, dark: bool) -> Color {
    let token = scopes
        .scopes
        .iter()
        .rev()
        .find_map(|scope| EditorToken::from_scope(&scope.to_string()));
    let pair: [u32; 2] = match token {
        Some(Comment) => [0x008000, 0x6a9955],
        Some(Keyword) => [0x0000ff, 0x569cd6],
        Some(TokenString) => [0xa31515, 0xce9178],
        Some(Number) => [0x098658, 0xb5cea8],
        Some(Title) => [0x795e26, 0xdcdcaa],
        Some(Attr) => [0x001080, 0x9cdcfe],
        Some(Built) => [0x267f99, 0x4ec9b0],
        Some(Deletion) => [0xb31d28, 0xf48771],
        None => [0x383a42, 0xcccccc],
    };
    let [_, r, g, b] = pair[dark as usize].to_be_bytes();
    Color::from_rgba8(r, g, b, 230)
}

fn parse_hex(value: &str) -> Option<Color> {
    let hex = value.trim().strip_prefix('#')?;
    if hex.len() != 6 {
        return None;
    }
    let rgb = u32::from_str_radix(hex, 16).ok()?;
    Some(Color::from_rgba8(
        (rgb >> 16) as u8,
        (rgb >> 8) as u8,
        rgb as u8,
        255,
    ))
}

fn normalize_ext(language: &str) -> String {
    let raw = language.trim().trim_start_matches('.').to_lowercase();
    match raw.as_str() {
        "typescript" => "ts".into(),
        "javascript" => "js".into(),
        "tsx" | "jsx" | "rust" | "rs" | "python" | "py" | "json" | "jsonc" | "markdown" | "md"
        | "toml" | "yaml" | "yml" | "css" | "html" | "xml" | "c" | "cpp" | "java" | "go" | "sh"
        | "sql" | "lua" | "php" | "ruby" | "rb" | "swift" | "kotlin" => {
            if raw == "python" {
                "py".into()
            } else if raw == "rust" {
                "rs".into()
            } else if raw == "markdown" {
                "md".into()
            } else if raw == "ruby" {
                "rb".into()
            } else {
                raw
            }
        }
        other => other.to_string(),
    }
}

fn row_geometry(row: usize, rows: usize, height: usize) -> (i32, i32) {
    let y0 = (row * height / rows.max(1)).min(height.saturating_sub(1));
    let y1 = ((row + 1) * height / rows.max(1)).clamp(y0 + 1, height);
    (y0 as i32, (y1 - y0) as i32)
}

fn fill(pixmap: &mut Pixmap, x: i32, y: i32, w: i32, h: i32, colour: Color) {
    if w <= 0 || h <= 0 {
        return;
    }
    let rect = Rect::from_xywh(x as f32, y as f32, w as f32, h as f32);
    let mut paint = Paint::default();
    paint.set_color(colour);
    paint.anti_alias = false;
    if let Some(rect) = rect {
        pixmap.fill_rect(rect, &paint, Transform::identity(), None);
    }
}

fn build_rows(req: &Request, line_count: usize) -> (Vec<Row>, Vec<usize>) {
    let hidden: HashSet<usize> = req
        .folds
        .iter()
        .flat_map(|fold| fold.start_line.saturating_add(1)..=fold.end_line.min(line_count))
        .collect();
    let added: HashSet<usize> = req
        .hunks
        .iter()
        .flat_map(|hunk| {
            hunk.new_start
                ..hunk
                    .new_start
                    .saturating_add(hunk.new_lines)
                    .min(line_count)
        })
        .collect();
    let mut deleted_before: BTreeMap<usize, usize> = BTreeMap::new();
    for hunk in &req.hunks {
        let extra = hunk.old_lines.saturating_sub(hunk.new_lines);
        if extra > 0 {
            let after = hunk
                .new_start
                .saturating_add(hunk.new_lines)
                .min(line_count);
            *deleted_before.entry(after).or_default() += extra;
        }
    }
    let mut rows: Vec<Row> = Vec::new();
    let mut deleted_rows: Vec<usize> = Vec::new();
    for index in 0..=line_count {
        for _ in 0..deleted_before.get(&index).copied().unwrap_or(0) {
            deleted_rows.push(rows.len());
            rows.push(Row::Deleted);
        }
        if index < line_count && !hidden.contains(&index) {
            rows.push(Row::Line(index, added.contains(&index)));
        }
    }
    (rows, deleted_rows)
}

pub(crate) fn draw(req: &Request) -> Result<Frame, String> {
    if req.text.len() > MAX_TEXT_BYTES {
        return Err(format!("minimap text exceeds {MAX_TEXT_BYTES} bytes"));
    }
    let old_rows = req
        .hunks
        .iter()
        .fold(0usize, |sum, h| sum.saturating_add(h.old_lines));
    if old_rows > MAX_TEXT_BYTES {
        return Err("diff exceeds minimap row budget".into());
    }
    let line_count = req.text.split('\n').count();
    let (rows, deleted_rows) = build_rows(req, line_count);
    let visible_rows = rows
        .iter()
        .filter(|row| matches!(row, Row::Line(..)))
        .count();
    let total_rows = rows.len().max(1);
    let height = (total_rows * 2).clamp(1, MAX_HEIGHT);
    let mut pixmap = Pixmap::new(MINIMAP_WIDTH, height as u32)
        .ok_or_else(|| "minimap pixmap allocation failed".to_string())?;
    let fallback = if req.dark {
        [45, 45, 45]
    } else {
        [248, 249, 253]
    };
    let [r, g, b] = fallback;
    pixmap.fill(parse_hex(&req.background).unwrap_or_else(|| Color::from_rgba8(r, g, b, 255)));
    let line_row: std::collections::HashMap<usize, usize> = rows
        .iter()
        .enumerate()
        .filter_map(|(pos, row)| match row {
            Row::Line(index, _) => Some((*index, pos)),
            Row::Deleted => None,
        })
        .collect();
    let added_colour = Color::from_rgba8(35, 189, 118, 42);
    for row_pos in &deleted_rows {
        let (y, h) = row_geometry(*row_pos, total_rows, height);
        fill(
            &mut pixmap,
            0,
            y,
            MINIMAP_WIDTH as i32,
            h,
            Color::from_rgba8(244, 94, 119, 42),
        );
        fill(
            &mut pixmap,
            3,
            y,
            14,
            h,
            Color::from_rgba8(222, 70, 89, 255),
        );
    }
    let ext = normalize_ext(&req.language);
    let syntax = SYNTAX
        .find_syntax_by_extension(&ext)
        .unwrap_or_else(|| SYNTAX.find_syntax_plain_text());
    let mut parser = ParseState::new(syntax);
    let mut scopes = ScopeStack::new();
    for (line_index, text) in LinesWithEndings::from(req.text.as_str()).enumerate() {
        let ops = parser
            .parse_line(text, &SYNTAX)
            .map_err(|e| e.to_string())?;
        let row_pos = line_row.get(&line_index).copied();
        let mut x: i32 = 3;
        if let Some(row_pos) = row_pos
            && matches!(rows[row_pos], Row::Line(_, true))
        {
            let (y, h) = row_geometry(row_pos, total_rows, height);
            fill(&mut pixmap, 0, y, MINIMAP_WIDTH as i32, h, added_colour);
        }
        for (part, op) in ScopeRegionIterator::new(&ops, text) {
            scopes.apply(op).map_err(|e| e.to_string())?;
            let Some(row_pos) = row_pos else { continue };
            if part.is_empty() || x >= MINIMAP_WIDTH as i32 - 1 {
                continue;
            }
            let (y, row_h) = row_geometry(row_pos, total_rows, height);
            let colour = token_colour(&scopes, req.dark);
            for ch in part.chars() {
                if x >= MINIMAP_WIDTH as i32 - 1 {
                    break;
                }
                if !ch.is_whitespace() {
                    fill(&mut pixmap, x, y, 1, row_h, colour);
                }
                x += if ch == '\t' { 2 } else { 1 };
            }
        }
    }
    Ok(Frame {
        width: MINIMAP_WIDTH,
        height: height as u32,
        pixels: Arc::from(oc_render::export::png::pixmap_rgba(&pixmap)),
        rows: total_rows,
        visible_rows,
    })
}

fn request_key(request: &str) -> String {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    request.hash(&mut hasher);
    format!("{:016x}:{}", hasher.finish(), request.len())
}

/// Syntax minimap handle. Render only on text/fold/hunk/theme change;
/// scrolling never repaints (the TSX thumb moves independently).
#[class]
pub struct OcCodeMinimapHandle {
    frame: Option<Frame>,
    native: Option<crate::NativeFrame>,
    key: String,
    rev: u64,
    renders: u64,
    epoch: u64,
    gate: Arc<tokio::sync::Semaphore>,
}

#[class]
impl OcCodeMinimapHandle {
    /// Parse one JSON request and return the shared native frame id of its
    /// 92pt RGBA image (0 is blank; pixels never cross into JS), from cache
    /// when the request is byte-identical to the previous one.
    pub async fn render(this: Instance<Self>, request: String) -> Result<u32, String> {
        let key = request_key(&request);
        let (epoch, gate, hit) = this.with_mut(|s| {
            s.epoch += 1;
            let hit = s
                .native
                .as_ref()
                .filter(|_| key == s.key)
                .map(crate::NativeFrame::id);
            (s.epoch, s.gate.clone(), hit)
        });
        if let Some(id) = hit {
            return Ok(id);
        }
        let permit = gate.acquire_owned().await.map_err(|e| e.to_string())?;
        if this.with(|s| s.epoch) != epoch {
            return Ok(0);
        }
        let frame = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            draw_json(&request)
        })
        .await
        .map_err(|e| e.to_string())??;
        Ok(this.with_mut(|s| {
            if s.epoch != epoch {
                return 0;
            }
            s.renders += 1;
            s.rev += 1;
            s.key = key;
            let src = ImageSrc::rgba(frame.width, frame.height, frame.pixels.clone());
            let native = crate::NativeFrame::new(src);
            let id = native.id();
            s.native = Some(native);
            s.frame = Some(frame);
            id
        }))
    }

    /// Width, height, row counts, revision and reparse count as JSON.
    pub fn stats(&self) -> String {
        let (width, height, rows, visible) = self.frame.as_ref().map_or((0, 0, 0, 0), |f| {
            (f.width, f.height, f.rows as u64, f.visible_rows as u64)
        });
        json!({
            "width": width, "height": height, "rows": rows,
            "visibleRows": visible, "rev": self.rev.to_string(),
            "renders": self.renders, "cached": self.frame.is_some(),
        })
        .to_string()
    }

    /// Drop the cached frame (component unmount).
    pub fn clear(&mut self) {
        self.epoch += 1;
        self.frame = None;
        self.native = None;
        self.key.clear();
    }
}

impl OcCodeMinimapHandle {
    pub(crate) fn new() -> Self {
        Self {
            frame: None,
            native: None,
            key: String::new(),
            rev: 0,
            renders: 0,
            epoch: 0,
            gate: Arc::new(tokio::sync::Semaphore::new(1)),
        }
    }
}

fn draw_json(request: &str) -> Result<Frame, String> {
    let parsed: Request = serde_json::from_str(request).map_err(|e| e.to_string())?;
    draw(&parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_surface_follows_editor_scheme() {
        for (dark, expected) in [(false, [248, 249, 253, 255]), (true, [45, 45, 45, 255])] {
            let frame = draw(&Request {
                text: "{}".into(),
                dark,
                ..Default::default()
            })
            .unwrap();
            assert_eq!(&frame.pixels[frame.pixels.len() - 4..], &expected);
        }
    }

    #[test]
    fn syntax_has_colours() {
        for (lang, text) in [
            ("ts", "export const count: number = 7; // cards"),
            ("json", r#"{"type":"Card","n":17,"ready":true}"#),
            ("md", "# Title\n\n**Bold** [link](target)\n`code`"),
        ] {
            let req = format!(
                r#"{{"text":{},"language":"{}","dark":true}}"#,
                json!(text),
                lang
            );
            let frame = draw_json(&req).unwrap();
            assert_eq!(frame.width, 92);
            let colours: HashSet<&[u8]> =
                frame.pixels.chunks_exact(4).filter(|c| c[3] > 0).collect();
            assert!(colours.len() >= 2, "{lang}: {colours:?}");
        }
    }

    #[test]
    fn folds_hide_rows_but_keep_line_order() {
        let text = "a\nb\nc\nd";
        let req = json!({
            "text": text, "language": "ts", "dark": false,
            "folds": [{ "startLine": 0, "endLine": 2 }],
        });
        let frame = draw_json(&req.to_string()).unwrap();
        assert_eq!(frame.rows, 2);
        assert_eq!(frame.visible_rows, 2);
        assert_eq!(frame.height, 4);
    }

    #[test]
    fn diff_hunk_adds_deleted_placeholders_at_new_start() {
        let req = json!({
            "text": "keep\nadded\nafter", "language": "ts", "dark": true,
            "hunks": [{ "oldStart": 1, "oldLines": 3, "newStart": 1, "newLines": 1 }],
        });
        let frame = draw_json(&req.to_string()).unwrap();
        assert_eq!(frame.rows, 5);
        assert_eq!(frame.visible_rows, 3);
        let red = frame
            .pixels
            .chunks_exact(4)
            .any(|c| c[0] > 200 && c[1] < 140 && c[3] > 0);
        assert!(red, "deleted placeholder stripe missing");
    }

    #[test]
    fn language_names_normalize_to_extensions() {
        assert_eq!(normalize_ext("TypeScript"), "ts");
        assert_eq!(normalize_ext(".rs"), "rs");
        assert_eq!(normalize_ext("markdown"), "md");
        assert_eq!(normalize_ext("unknown-lang"), "unknown-lang");
    }

    #[tokio::test]
    async fn handle_caches_identical_requests() {
        let handle = Instance::new(OcCodeMinimapHandle::new());
        let req = r#"{"text":"const a = 1;","language":"typescript","dark":true}"#;
        let first = OcCodeMinimapHandle::render(handle.clone(), req.into())
            .await
            .unwrap();
        assert_eq!(
            first,
            OcCodeMinimapHandle::render(handle.clone(), req.into())
                .await
                .unwrap()
        );
        let stats: serde_json::Value =
            serde_json::from_str(&handle.with(OcCodeMinimapHandle::stats)).unwrap();
        assert_eq!(stats["renders"], 1);
        assert_eq!(stats["width"], 92);
        handle.with_mut(OcCodeMinimapHandle::clear);
        assert!(handle.with(|h| h.native.is_none()));
    }
}

//! Layout + paint pipeline for the rich-text bridge: project resources with
//! a system-font fallback feed oc-render (real stroke/shadow/image-fill
//! painting, editor binding pills, tinted icons); per-paragraph rasters are
//! composited into one NativeFrame whose numeric id crosses into TSX.
use super::atoms::*;
use nsh_core::element::ImageSrc;
use oc_domain::markup::{Block, Document, InlineStyleSpec, Paragraph};
use oc_render::RenderResourcePort;
use oc_render::text::Stops;
use oc_render::text::cache::ParagraphPainter;
use oc_render::text::rich::*;
use oc_workspace::export_runner::raster_bridge::RenderResources;
use oc_workspace::{ProjectResourceEnv, RichTextSessionController, SelectionBookmark};
use serde_json::{Value, json};
use std::sync::Arc;
use tiny_skia::{Pixmap, PixmapPaint, Transform};

#[derive(Clone, Debug)]
pub struct LayoutConfig {
    pub width_mm: f32,
    pub height_mm: f32,
    pub font_family: String,
    pub font_size_mm: f32,
    pub font_weight: oc_render::font::vault::FontWeight,
    pub line_height_mm: Option<f32>,
    pub color: String,
    pub scope: String,
    pub zoom: f32,
    pub dpr: f32,
}

impl Default for LayoutConfig {
    fn default() -> Self {
        Self {
            width_mm: 85.0,
            height_mm: 55.0,
            font_family: "Arial".into(),
            font_size_mm: 4.0,
            font_weight: oc_render::font::vault::FontWeight::Normal,
            line_height_mm: None,
            color: "#1a1a1a".into(),
            scope: "project".into(),
            zoom: 1.0,
            dpr: 1.0,
        }
    }
}

pub struct RenderOut {
    pub segs: Vec<Seg>,
    pub plain: String,
    pub layout: Option<RichLayoutResult>,
    pub frame: Option<crate::NativeFrame>,
    pub frame_w: u32,
    pub frame_h: u32,
    pub content_w_mm: f32,
    pub content_h_mm: f32,
    pub error: Option<String>,
}

pub struct RichEngine {
    port: Arc<RenderResources>,
    root: String,
    painter: ParagraphPainter,
    pub config: LayoutConfig,
    epoch: u64,
}

impl RichEngine {
    pub fn new(config: LayoutConfig) -> Self {
        Self {
            port: Arc::new(RenderResources::new(ProjectResourceEnv::new(""))),
            root: String::new(),
            painter: ParagraphPainter::new(64),
            config,
            epoch: 0,
        }
    }

    pub fn set_root(&mut self, root: &str) -> Result<(), String> {
        if self.root != root {
            let env = if root.is_empty() {
                ProjectResourceEnv::new("")
            } else {
                ProjectResourceEnv::open(root).map_err(|e| format!("{e:?}"))?
            };
            self.port = Arc::new(RenderResources::new(env));
            self.root = root.into();
            self.bump_epoch();
        }
        Ok(())
    }

    pub fn bump_epoch(&mut self) {
        self.epoch += 1;
    }

    fn layout_input(&self) -> RichLayoutInput {
        let mut input = RichLayoutInput::new(
            RichBaseStyle::new(self.config.font_family.clone(), self.config.font_size_mm, self.config.color.clone()),
            self.config.width_mm,
            self.config.height_mm,
        );
        input.mode = RichMode::Editor;
        input.base.weight = self.config.font_weight;
        input.line_height = self.config.line_height_mm;
        input
    }

    fn resolvers(&self) -> RichResolvers<'static> {
        let port = self.port.clone();
        let scope = self.config.scope.clone();
        let assets = port.clone();
        let root_scope = scope.clone();
        RichResolvers::new(
            move |req| port.font_face(&scope, req),
            |_| None,
            move |icon| {
                let scope = if matches!(icon.scope, Some(oc_domain::markup::IconScope::Host)) {
                    "project".into()
                } else {
                    match (&icon.pkg, &icon.version) {
                        (Some(pkg), Some(version)) => format!("{pkg}@{version}"),
                        (Some(pkg), None) => pkg.clone(),
                        _ => root_scope.clone(),
                    }
                };
                let image = assets.image(&oc_render::ImageAssetRef { scope, key: icon.key.clone() }).ok()?;
                (image.height > 0).then(|| image.width as f32 / image.height as f32)
            },
            |_| None,
        )
    }

    /// Document actually painted: preview/preedit applied to a clone, the
    /// controller source itself is never touched (zero history).
    fn effective_doc(ctrl: &RichTextSessionController) -> Option<Document> {
        let overlay = ctrl.overlay();
        if let Some(style) = &overlay.style {
            if let Some(b) = overlay.bookmark.filter(|b| b.valid && b.start < b.end) {
                let color = style.color.clone();
                let bg = style.background_color.clone();
                let merge = move |s: &mut InlineStyleSpec| {
                    if let Some(c) = &color {
                        s.fill_source = None;
                        s.color = Some(c.clone());
                    }
                    if let Some(v) = &bg {
                        s.background_color = Some(v.clone());
                    }
                };
                if let Ok(d) = restyled_document(ctrl.source(), b.start, b.end, &merge) {
                    return Some(d);
                }
            }
        }
        if let Some(pre) = &overlay.preedit {
            if !pre.is_empty() {
                let sel = ctrl.selection();
                if sel.valid {
                    if let Ok(d) = preedit_document(ctrl.source(), sel.start, sel.end, pre) {
                        return Some(d);
                    }
                }
            }
        }
        None
    }

    pub fn refresh(&mut self, ctrl: &RichTextSessionController) -> RenderOut {
        let doc = ctrl.document();
        let segs = build_segments(doc, ctrl.source());
        let plain = logical_plain(&segs);
        let input = self.layout_input();
        // Keep DSL offsets anchored to the committed source. Shape only the
        // painted document, so the preedit caret follows wrapping as well.
        let effective = Self::effective_doc(ctrl);
        let doc = effective.as_ref().unwrap_or(doc);
        let layout = match layout_rich_document(doc, &input, &mut self.resolvers()) {
            Ok(l) => Some(l),
            Err(e) => {
                return RenderOut {
                    segs,
                    plain,
                    layout: None,
                    frame: None,
                    frame_w: 0,
                    frame_h: 0,
                    content_w_mm: self.config.width_mm,
                    content_h_mm: self.config.height_mm,
                    error: Some(e),
                };
            }
        };
        let layout_ref = layout.as_ref().unwrap();
        let (content_w, content_h) = (layout_ref.content_width, layout_ref.content_height);
        let (frame, frame_w, frame_h, error) = match self.paint_frame(doc, layout_ref, &input) {
            Ok((frame, w, h)) => (Some(frame), w, h, None),
            Err(e) => (None, 0, 0, Some(e)),
        };
        RenderOut {
            segs,
            plain,
            layout,
            frame,
            frame_w,
            frame_h,
            content_w_mm: content_w.max(0.0),
            content_h_mm: content_h.max(self.config.height_mm),
            error,
        }
    }

    fn paint_frame(
        &mut self,
        doc: &Document,
        layout: &RichLayoutResult,
        input: &RichLayoutInput,
    ) -> Result<(crate::NativeFrame, u32, u32), String> {
        let width_mm = self.config.width_mm.max(layout.content_width);
        let height_mm = self.config.height_mm.max(layout.content_height);
        let max_scale = (19_900_000.0 / (width_mm * height_mm)).sqrt();
        let scale = ((96.0 / 25.4) * self.config.zoom * self.config.dpr).min(max_scale);
        let (w, h) = ((width_mm * scale).ceil() as u32, (height_mm * scale).ceil() as u32);
        if w == 0 || h == 0 || (w as u64) * (h as u64) > 20_000_000 {
            return Err("frame exceeds pixel budget".into());
        }
        let mut surface = Pixmap::new(w, h).ok_or("invalid frame size")?;
        let mut origins: Vec<(f32, f32)> = Vec::new();
        for line in &layout.lines {
            match origins.get_mut(line.paragraph_index) {
                Some(o) => {
                    o.0 = o.0.min(line.x);
                    o.1 = o.1.min(line.y);
                }
                None => {
                    origins.resize(line.paragraph_index + 1, (f32::INFINITY, f32::INFINITY));
                    origins[line.paragraph_index] = (line.x, line.y);
                }
            }
        }
        let paras = paragraphs(doc);
        for (i, (para, marker)) in paras.iter().enumerate() {
            let mut resolvers = self.resolvers();
            let raster = self.painter.paint(
                para,
                *marker,
                input,
                &mut resolvers,
                self.port.as_ref(),
                &self.config.scope,
                self.epoch,
                scale,
            )?;
            let (doc_x, doc_y) = origins.get(i).copied().unwrap_or((0.0, 0.0));
            let (loc_x, loc_y) = line_origin(&raster.layout);
            let dst_x = ((doc_x - loc_x) * scale).round() as i32 + raster.left_px;
            let dst_y = ((doc_y - loc_y) * scale).round() as i32 + raster.top_px;
            surface.draw_pixmap(
                dst_x,
                dst_y,
                raster.bitmap.as_ref().as_ref(),
                &PixmapPaint::default(),
                Transform::identity(),
                None,
            );
        }
        let straight = crate::frame::straighten(surface.data());
        let src = ImageSrc::rgba(w, h, straight);
        Ok((crate::NativeFrame::new(src), w, h))
    }
}

fn paragraphs(doc: &Document) -> Vec<(&Paragraph, Option<ListMarkerSpec>)> {
    let mut out = Vec::new();
    for block in &doc.blocks {
        match block {
            Block::Paragraph(p) => out.push((p, None)),
            Block::List { ordered, items } => {
                for (i, item) in items.iter().enumerate() {
                    for (j, p) in item.iter().enumerate() {
                        let marker = (j == 0).then_some(ListMarkerSpec { ordered: *ordered, number: i + 1 });
                        out.push((p, marker));
                    }
                }
            }
        }
    }
    out
}

fn line_origin(layout: &RichLayoutResult) -> (f32, f32) {
    layout.lines.iter().fold((f32::INFINITY, f32::INFINITY), |(x, y), l| (x.min(l.x), y.min(l.y)))
}

pub fn caret_json(
    layout: &RichLayoutResult,
    segs: &[Seg],
    sel: SelectionBookmark,
    at_start: bool,
    preedit: Option<&str>,
) -> Option<Value> {
    if !sel.valid {
        return None;
    }
    let logical = match preedit {
        Some(s) => dsl_to_logical(segs, sel.start) + s.len(),
        None => dsl_to_logical(segs, if at_start { sel.start } else { sel.end }),
    };
    let stop = layout.stops.entries().iter().min_by_key(|s| s.byte.abs_diff(logical))?;
    let (x, y) = if stop.vertical { (stop.cross_start, stop.y) } else { (stop.x, stop.cross_start) };
    Some(json!({
        "x": x, "y": y, "cross": stop.cross_extent,
        "height": if stop.vertical { 0.0 } else { stop.cross_extent },
        "vertical": stop.vertical, "line": stop.line,
    }))
}

pub fn selection_rects_json(layout: &RichLayoutResult, segs: &[Seg], sel: SelectionBookmark) -> Value {
    if !sel.valid || sel.start >= sel.end {
        return json!([]);
    }
    let start = dsl_to_logical(segs, sel.start);
    let end = dsl_to_logical(segs, sel.end);
    json!(
        layout
            .stops
            .selection_rects(start, end)
            .iter()
            .map(|r| json!({
                "x": r.x, "y": r.y, "width": r.width, "height": r.height, "line": r.line,
            }))
            .collect::<Vec<_>>()
    )
}

fn style_json(s: &ResolvedStyle) -> Value {
    json!({
        "fontFamily": s.font_family,
        "fontSize": s.font_size,
        "weight": format!("{:?}", s.weight),
        "italic": s.italic,
        "underline": s.underline,
        "strikethrough": s.strikethrough,
        "color": s.color,
        "backgroundColor": s.background_color,
        "letterSpacing": s.letter_spacing,
        "fillSource": s.fill_source,
        "stroke": s.stroke.as_ref().map(|p| json!({"color": p.color, "width": p.width})),
        "shadow": s.shadow.as_ref().map(|p| json!({
            "color": p.color, "offsetX": p.offset_x,
            "offsetY": p.offset_y, "blur": p.blur,
        })),
    })
}

pub fn atoms_json(layout: &RichLayoutResult, segs: &[Seg]) -> Value {
    let ranges = atom_ranges(segs);
    json!(
        layout
            .atoms
            .iter()
            .enumerate()
            .map(|(i, a)| {
                let (ds, de) = ranges.get(i).copied().unwrap_or((0, 0));
                let (kind, label) = match &a.atom {
                    RichAtom::Binding { expression } => ("binding", expression.clone()),
                    RichAtom::Icon(n) => ("icon", n.key.clone()),
                    RichAtom::Image(n) => ("image", n.src.clone()),
                };
                json!({
                    "kind": kind, "label": label, "dslStart": ds, "dslEnd": de,
                    "x": a.x, "y": a.y, "width": a.width, "height": a.height,
                    "pill": a.pill.is_some(), "style": style_json(&a.style),
                })
            })
            .collect::<Vec<_>>()
    )
}

/// Atom index under the point (mm), if any.
pub fn atom_at(layout: &RichLayoutResult, x: f32, y: f32) -> Option<usize> {
    layout.atoms.iter().position(|a| x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height)
}

/// Word (logical byte range) under the point, for double-click select.
pub fn word_range_at(layout: &RichLayoutResult, plain: &str, x: f32, y: f32) -> Option<(usize, usize)> {
    let glyph = layout.glyphs.iter().filter(|g| g.source == GlyphSource::Text).min_by(|a, b| {
        let d = |g: &PositionedGlyph| {
            let cx = g.x + g.width / 2.0;
            let cy = g.y + g.height / 2.0;
            (cx - x) * (cx - x) + (cy - y) * (cy - y)
        };
        d(a).total_cmp(&d(b))
    })?;
    let chars: Vec<(usize, char)> = plain.char_indices().collect();
    let is_word = |c: char| c.is_alphanumeric() || c == '_';
    let (mut lo, mut hi) = (glyph.cluster_byte, glyph.cluster_end_byte);
    let idx_of = |b: usize| chars.iter().position(|(p, _)| *p == b);
    if let Some(i) = idx_of(lo) {
        let mut j = i;
        while j > 0 && is_word(chars[j - 1].1) {
            j -= 1;
        }
        lo = chars[j].0;
    }
    if let Some(i) = idx_of(hi.saturating_sub(1)).or_else(|| idx_of(lo)) {
        let mut j = i;
        while j + 1 < chars.len() && is_word(chars[j + 1].1) {
            j += 1;
        }
        hi = chars.get(j + 1).map_or(plain.len(), |c| c.0);
    }
    (lo < hi).then_some((lo, hi))
}

/// Caret motion in logical space over the document Stops.
pub fn move_logical(stops: &Stops, cur: usize, action: &str) -> usize {
    let entries = stops.entries();
    if entries.is_empty() {
        return cur;
    }
    let here = entries.iter().min_by_key(|s| s.byte.abs_diff(cur)).unwrap();
    match action {
        "left" => entries.iter().filter(|s| s.byte < cur).map(|s| s.byte).max().unwrap_or(cur),
        "right" => entries.iter().filter(|s| s.byte > cur).map(|s| s.byte).min().unwrap_or(cur),
        "home" => entries.iter().filter(|s| s.line == here.line).map(|s| s.byte).min().unwrap_or(cur),
        "end" => entries.iter().filter(|s| s.line == here.line).map(|s| s.byte).max().unwrap_or(cur),
        "up" | "down" => {
            let target = if action == "up" { here.line.saturating_sub(1) } else { here.line + 1 };
            if target == here.line && action == "up" {
                return cur;
            }
            entries
                .iter()
                .filter(|s| s.line == target)
                .min_by(|a, b| (a.x - here.x).abs().total_cmp(&(b.x - here.x).abs()))
                .map_or(cur, |s| s.byte)
        }
        _ => cur,
    }
}

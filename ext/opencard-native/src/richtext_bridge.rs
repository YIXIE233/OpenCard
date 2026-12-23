//! NSH class bridge for the unified rich-text editor. One handle owns an
//! oc-workspace RichTextSessionController plus an oc-render layout/paint
//! engine; every mutator repaints synchronously and returns one JSON
//! snapshot (pixels stay in a NativeFrame, only its numeric id crosses).
mod atoms;
mod render;

use atoms::*;
use nsh_core::prelude::*;
use oc_domain::markup;
use oc_workspace::{EditorMode, ImeState, RichTextSessionController};
use render::{RenderOut, RichEngine};
use serde_json::{Value, json};

#[class]
/// A single markup document, selection, IME tickets and paragraph cache.
pub struct OcRichTextHandle {
    ctrl: RichTextSessionController,
    engine: RichEngine,
    last: Option<RenderOut>,
    rev: u64,
    redo_depth: usize,
    caret_at_start: bool,
}

impl OcRichTextHandle {
    pub(crate) fn new(source: String) -> Self {
        let mut handle = Self {
            ctrl: RichTextSessionController::new(source),
            engine: RichEngine::new(render::LayoutConfig::default()),
            last: None,
            rev: 0,
            redo_depth: 0,
            caret_at_start: false,
        };
        handle.ctrl.set_selection(0, 0);
        handle.last = Some(handle.engine.refresh(&handle.ctrl));
        handle
    }

    fn finish(&mut self) -> String {
        let sel = self.ctrl.selection();
        if !sel.valid && self.ctrl.mode() == EditorMode::Rich && self.ctrl.shortcuts_enabled() {
            let at = self.clamped(sel.end as f64);
            self.ctrl.set_selection(at, at);
        }
        self.rev += 1;
        self.last = Some(self.engine.refresh(&self.ctrl));
        self.snapshot_json()
    }

    // Moving the caret changes only the HUD, not the paragraph raster.
    fn selection_changed(&mut self) -> String {
        self.rev += 1;
        self.snapshot_json()
    }

    fn snapshot_json(&self) -> String {
        let sel = self.ctrl.selection();
        let out = self.last.as_ref();
        let layout = out.and_then(|o| o.layout.as_ref());
        let segs: &[Seg] = out.map_or(&[], |o| o.segs.as_slice());
        let overlay = self.ctrl.overlay();
        let caret = layout
            .and_then(|l| render::caret_json(l, segs, sel, self.caret_at_start, overlay.preedit.as_deref()))
            .unwrap_or(Value::Null);
        let layout = layout.filter(|_| overlay.preedit.is_none());
        let rects = layout.map(|l| render::selection_rects_json(l, segs, sel)).unwrap_or_else(|| json!([]));
        let atoms_out = layout.map(|l| render::atoms_json(l, segs)).unwrap_or_else(|| json!([]));
        let preview = overlay.style.as_ref().map(|s| {
            json!({
                "color": s.color,
                "backgroundColor": s.background_color,
            })
        });
        let (bq, iq) = if sel.valid {
            (self.ctrl.binding_query(sel.end).map(str::to_string), self.ctrl.icon_query(sel.end).map(str::to_string))
        } else {
            (None, None)
        };
        let frame_id = out.and_then(|o| o.frame.as_ref().map(|f| f.id())).unwrap_or(0);
        json!({
            "rev": self.rev.to_string(),
            "source": self.ctrl.source(),
            "mode": match self.ctrl.mode() {
                EditorMode::Rich => "rich",
                EditorMode::Source => "source",
            },
            "selection": {
                "start": sel.start, "end": sel.end, "valid": sel.valid,
            },
            "diagnostics": self.ctrl.diagnostics().iter().map(|d| json!({
                "code": format!("{:?}", d.code),
                "offset": d.offset,
                "message": d.message,
            })).collect::<Vec<_>>(),
            "historyLen": self.ctrl.history_len(),
            "canUndo": self.ctrl.history_len() > 0,
            "canRedo": self.redo_depth > 0,
            "ime": match self.ctrl.ime_state() {
                ImeState::Idle => "idle",
                ImeState::Composing { .. } => "composing",
                ImeState::Ending { .. } => "ending",
                ImeState::Flush { .. } => "flush",
            },
            "preedit": overlay.preedit,
            "preview": preview,
            "caret": caret,
            "selectionRects": rects,
            "atoms": atoms_out,
            "frameId": frame_id,
            "frameWidth": out.map_or(0, |o| o.frame_w),
            "frameHeight": out.map_or(0, |o| o.frame_h),
            "contentWidthMm": out.map_or(0.0, |o| o.content_w_mm),
            "contentHeightMm": out.map_or(0.0, |o| o.content_h_mm),
            "layoutError": out.and_then(|o| o.error.clone()),
            "bindingQuery": bq,
            "iconQuery": iq,
        })
        .to_string()
    }

    fn clamped(&self, pos: f64) -> usize {
        let src = self.ctrl.source();
        let pos = if pos.is_finite() { pos.max(0.0) as usize } else { 0 };
        floor_char_boundary(src, pos.min(src.len()))
    }

    /// Raw DSL splice through Source mode: one history entry.
    fn splice(&mut self, start: usize, end: usize, replacement: &str, caret_after: bool) -> Result<String, String> {
        let _ = self.ctrl.flush()?;
        let mut src = self.ctrl.source().to_string();
        if start > end || end > src.len() {
            return Err("selection range is no longer valid".into());
        }
        if !src.is_char_boundary(start) || !src.is_char_boundary(end) {
            return Err("selection range is no longer valid".into());
        }
        src.replace_range(start..end, replacement);
        if self.ctrl.set_source_text(src) {
            self.redo_depth = 0;
        }
        self.ctrl.switch_to_rich();
        let caret = if caret_after { start + replacement.len() } else { start };
        let caret = floor_char_boundary(self.ctrl.source(), caret.min(self.ctrl.source().len()));
        self.ctrl.set_selection(caret, caret);
        self.caret_at_start = false;
        Ok(self.finish())
    }

    fn delete_step(&mut self, backward: bool) -> String {
        let sel = self.ctrl.selection();
        if !sel.valid {
            return self.finish();
        }
        if sel.start < sel.end {
            if let Ok(true) = self.ctrl.edit_text(sel.start..sel.end, "") {
                self.redo_depth = 0;
            }
            self.caret_at_start = false;
            return self.finish();
        }
        let Some(out) = &self.last else { return self.finish() };
        let Some(layout) = &out.layout else { return self.finish() };
        let cur = dsl_to_logical(&out.segs, if self.caret_at_start { sel.start } else { sel.end });
        let next = render::move_logical(&layout.stops, cur, if backward { "left" } else { "right" });
        if next == cur {
            return self.finish();
        }
        let (lo, hi) = if backward { (next, cur) } else { (cur, next) };
        let (a, b) = (logical_to_dsl(&out.segs, lo), logical_to_dsl(&out.segs, hi));
        if a < b {
            if let Ok(true) = self.ctrl.edit_text(a..b, "") {
                self.redo_depth = 0;
            }
        }
        self.caret_at_start = false;
        self.finish()
    }
}

#[class]
impl OcRichTextHandle {
    /// JSON options: widthMm, heightMm, fontFamily, fontSizeMm, fontWeight, lineHeightMm, color,
    /// scope, zoom. Unknown or invalid fields are ignored.
    pub fn configure(&mut self, request: String) -> String {
        let Ok(value) = serde_json::from_str::<Value>(&request) else {
            return self.snapshot_json();
        };
        if let Some(root) = value.get("projectRoot").and_then(Value::as_str) {
            if let Err(error) = self.engine.set_root(root) {
                let mut state: Value = serde_json::from_str(&self.snapshot_json()).unwrap_or_default();
                state["layoutError"] = Value::String(error);
                return state.to_string();
            }
        }
        let cfg = &mut self.engine.config;
        let mut restyle = false;
        let num = |key: &str| value.get(key).and_then(Value::as_f64);
        if let Some(v) = num("widthMm").filter(|v| v.is_finite()) {
            cfg.width_mm = (v as f32).clamp(1.0, 500.0);
        }
        if let Some(v) = num("heightMm").filter(|v| v.is_finite()) {
            cfg.height_mm = (v as f32).clamp(1.0, 500.0);
        }
        if let Some(v) = num("zoom").filter(|v| v.is_finite()) {
            cfg.zoom = (v as f32).clamp(0.05, 10.0);
        }
        if let Some(v) = num("dpr").filter(|v| v.is_finite()) {
            cfg.dpr = (v as f32).clamp(0.25, 8.0);
        }
        if let Some(v) = num("fontSizeMm").filter(|v| v.is_finite()) {
            cfg.font_size_mm = (v as f32).clamp(0.5, 100.0);
            restyle = true;
        }
        if let Some(height) = num("lineHeightMm").filter(|v| v.is_finite() && *v > 0.0) {
            cfg.line_height_mm = Some(height.min(500.0) as f32);
            restyle = true;
        }
        if let Some(weight) = value.get("fontWeight").and_then(Value::as_str) {
            use oc_render::font::vault::FontWeight;
            cfg.font_weight = match weight {
                "bold" => FontWeight::Bold,
                "light" => FontWeight::Light,
                _ => FontWeight::Normal,
            };
            restyle = true;
        }
        if let Some(s) = value.get("fontFamily").and_then(Value::as_str) {
            if !s.is_empty() && s != cfg.font_family {
                cfg.font_family = s.into();
                restyle = true;
            }
        }
        if let Some(s) = value.get("color").and_then(Value::as_str) {
            if !s.is_empty() {
                cfg.color = s.into();
            }
        }
        if let Some(s) = value.get("scope").and_then(Value::as_str) {
            if !s.is_empty() && s != cfg.scope {
                cfg.scope = s.into();
                restyle = true;
            }
        }
        if restyle {
            self.engine.bump_epoch();
        }
        self.finish()
    }

    /// Current snapshot without repainting or bumping the revision.
    pub fn snapshot(&self) -> String {
        self.snapshot_json()
    }

    /// Set the DSL-byte selection; offsets clamp to the source.
    pub fn set_selection(&mut self, start: f64, end: f64) -> String {
        if !self.ctrl.shortcuts_enabled() {
            return self.snapshot_json();
        }
        let (mut a, mut b) = (self.clamped(start), self.clamped(end));
        if a > b {
            std::mem::swap(&mut a, &mut b);
        }
        self.ctrl.set_selection(a, b);
        self.caret_at_start = false;
        self.selection_changed()
    }

    /// Hit-test a canvas point in mm. Atoms select whole; text lands on a
    /// Stops caret; extend keeps the anchor side.
    pub fn hit_test(&mut self, x_mm: f64, y_mm: f64, extend: bool) -> String {
        if !self.ctrl.shortcuts_enabled() {
            return self.snapshot_json();
        }
        let Some(out) = &self.last else { return self.finish() };
        let Some(layout) = &out.layout else { return self.finish() };
        let (x, y) = (x_mm as f32, y_mm as f32);
        if !extend && let Some(i) = render::atom_at(layout, x, y) {
            let ranges = atom_ranges(&out.segs);
            if let Some(&(ds, de)) = ranges.get(i) {
                self.ctrl.set_selection(ds, de);
                self.caret_at_start = false;
                return self.selection_changed();
            }
        }
        let Some(stop) = layout.stops.hit_test(x, y) else {
            return self.finish();
        };
        let dsl = logical_to_dsl(&out.segs, stop.byte);
        let sel = self.ctrl.selection();
        if extend && sel.valid {
            let anchor = if self.caret_at_start { sel.end } else { sel.start };
            let (a, b) = (anchor.min(dsl), anchor.max(dsl));
            self.caret_at_start = dsl < anchor;
            self.ctrl.set_selection(a, b);
        } else {
            self.caret_at_start = false;
            self.ctrl.set_selection(dsl, dsl);
        }
        self.selection_changed()
    }

    /// Select the atom or word under a canvas point in mm.
    pub fn select_word(&mut self, x_mm: f64, y_mm: f64) -> String {
        if !self.ctrl.shortcuts_enabled() {
            return self.snapshot_json();
        }
        let Some(out) = &self.last else { return self.finish() };
        let Some(layout) = &out.layout else { return self.finish() };
        let (x, y) = (x_mm as f32, y_mm as f32);
        if let Some(i) = render::atom_at(layout, x, y) {
            let ranges = atom_ranges(&out.segs);
            if let Some(&(ds, de)) = ranges.get(i) {
                self.ctrl.set_selection(ds, de);
                self.caret_at_start = false;
                return self.selection_changed();
            }
        }
        if let Some((lo, hi)) = render::word_range_at(layout, &out.plain, x, y) {
            let a = logical_to_dsl(&out.segs, lo);
            let b = logical_to_dsl(&out.segs, hi);
            self.ctrl.set_selection(a, b);
            self.caret_at_start = false;
        }
        self.selection_changed()
    }

    /// Insert text at the selection (markup is escaped by the controller).
    pub fn insert_text(&mut self, text: String) -> String {
        let sel = self.ctrl.selection();
        if sel.valid {
            if let Ok(true) = self.ctrl.edit_text(sel.start..sel.end, &text) {
                self.redo_depth = 0;
            }
        }
        self.caret_at_start = false;
        self.finish()
    }

    /// Delete backward one grapheme cluster (or the whole selection/atom).
    pub fn delete_backward(&mut self) -> String {
        self.delete_step(true)
    }

    /// Delete forward one grapheme cluster (or the whole selection/atom).
    pub fn delete_forward(&mut self) -> String {
        self.delete_step(false)
    }

    /// Caret motion: left/right/home/end/up/down, shift extends.
    pub fn move_caret(&mut self, action: String, extend: bool) -> String {
        if !self.ctrl.shortcuts_enabled() {
            return self.snapshot_json();
        }
        let sel = self.ctrl.selection();
        let Some(out) = &self.last else { return self.finish() };
        let Some(layout) = &out.layout else { return self.finish() };
        if !sel.valid {
            return self.finish();
        }
        if !extend && sel.start < sel.end && (action == "left" || action == "right") {
            let at = if action == "left" { sel.start } else { sel.end };
            self.ctrl.set_selection(at, at);
            self.caret_at_start = false;
            return self.selection_changed();
        }
        let cur = dsl_to_logical(&out.segs, if self.caret_at_start { sel.start } else { sel.end });
        let next = render::move_logical(&layout.stops, cur, &action);
        let dsl = logical_to_dsl(&out.segs, next);
        if extend {
            let anchor = if self.caret_at_start { sel.end } else { sel.start };
            let (a, b) = (anchor.min(dsl), anchor.max(dsl));
            self.caret_at_start = dsl < anchor;
            self.ctrl.set_selection(a, b);
        } else {
            self.caret_at_start = false;
            self.ctrl.set_selection(dsl, dsl);
        }
        self.selection_changed()
    }

    /// Non-history color preview over the selection (repaint only).
    pub fn preview_color(&mut self, color: String, background: bool) -> String {
        self.ctrl.preview_color(color, background);
        self.finish()
    }

    /// Drop any color preview without touching history.
    pub fn clear_preview(&mut self) -> String {
        self.ctrl.clear_preview();
        self.finish()
    }

    /// Commit the active preview as exactly one history entry.
    pub fn commit_preview(&mut self) -> Result<String, String> {
        if self.ctrl.commit_preview()? {
            self.redo_depth = 0;
        }
        Ok(self.finish())
    }

    /// Undo one entry (no-op while composing).
    pub fn undo(&mut self) -> String {
        if self.ctrl.undo() {
            self.redo_depth += 1;
        }
        self.caret_at_start = false;
        self.finish()
    }

    /// Redo one entry (no-op while composing).
    pub fn redo(&mut self) -> String {
        if self.ctrl.redo() {
            self.redo_depth = self.redo_depth.saturating_sub(1);
        }
        self.caret_at_start = false;
        self.finish()
    }

    /// Begin an IME composition ticket at the selection.
    pub fn begin_composition(&mut self, ticket: f64) -> String {
        self.ctrl.begin_composition(ticket.max(0.0) as u64);
        self.finish()
    }

    /// Update the preedit paint only (zero history).
    pub fn update_composition(&mut self, ticket: f64, text: String) -> String {
        self.ctrl.update_composition(ticket.max(0.0) as u64, text);
        self.finish()
    }

    /// Final committed text arrives here: commits once, then the Ending
    /// state waits for the compositionend acknowledgement.
    pub fn composition_change(&mut self, ticket: f64, text: String) -> Result<String, String> {
        if self.ctrl.composition_change(ticket.max(0.0) as u64, &text)? {
            self.redo_depth = 0;
        }
        Ok(self.finish())
    }

    /// Composition end acknowledgement; empty text cancels when still
    /// composing (Esc path: zero history).
    pub fn end_composition(&mut self, ticket: f64, text: String) -> String {
        let committed = if text.is_empty() { None } else { Some(text.as_str()) };
        if let Ok(true) = self.ctrl.end_composition(ticket.max(0.0) as u64, committed) {
            self.redo_depth = 0;
        }
        self.finish()
    }

    /// Flush rich to source mode. Err while composing: callers retry
    /// after commitComposition acknowledgement.
    pub fn flush_to_source(&mut self) -> Result<String, String> {
        let _ = self.ctrl.flush()?;
        Ok(self.finish())
    }

    /// Replace the whole source in Source mode (one history entry).
    pub fn set_source_text(&mut self, text: String) -> String {
        if self.ctrl.set_source_text(text) {
            self.redo_depth = 0;
        }
        self.finish()
    }

    /// Return to Rich mode when the source parses cleanly.
    pub fn switch_to_rich(&mut self) -> String {
        self.ctrl.switch_to_rich();
        self.finish()
    }

    /// Replace [start, end) DSL bytes with raw text (one history entry).
    pub fn replace_atom(&mut self, start: f64, end: f64, text: String) -> Result<String, String> {
        let (a, b) = (self.clamped(start), self.clamped(end));
        if a > b {
            return Err("selection range is no longer valid".into());
        }
        self.splice(a, b, &text, true)
    }

    /// Insert a binding atom at the selection (one history entry).
    pub fn insert_binding(&mut self, expression: String) -> Result<String, String> {
        let sel = self.ctrl.selection();
        if !sel.valid {
            return Err("no valid selection".into());
        }
        let text = format!("{{{{{}}}}}", expression);
        let start = self.ctrl.binding_query(sel.end).map_or(sel.start, |q| sel.end - q.len() - 2);
        self.splice(start, sel.end, &text, true)
    }

    /// Insert an icon atom at the selection (one history entry).
    pub fn insert_icon(&mut self, query: String) -> Result<String, String> {
        let sel = self.ctrl.selection();
        if !sel.valid {
            return Err("no valid selection".into());
        }
        let text = format!("@icon({query})");
        let start = self.ctrl.icon_query(sel.end).map_or(sel.start, |q| sel.end - q.len() - "@icon(".len());
        self.splice(start, sel.end, &text, true)
    }

    /// Toggle bold/italic/underline/strikethrough over the selection.
    pub fn toggle_format(&mut self, kind: String) -> Result<String, String> {
        if !matches!(kind.as_str(), "bold" | "italic" | "underline" | "strikethrough") {
            return Err("unsupported format kind".into());
        }
        let sel = self.ctrl.selection();
        if !sel.valid || sel.start >= sel.end {
            return Err("select text first".into());
        }
        let segs = build_segments(self.ctrl.document(), self.ctrl.source());
        let desired = !range_all_flagged(&segs, sel.start, sel.end, &kind);
        let merge = |s: &mut markup::InlineStyleSpec| match kind.as_str() {
            "bold" => s.bold = desired,
            "italic" => s.italic = desired,
            "underline" => s.underline = desired,
            _ => s.strikethrough = desired,
        };
        let doc = restyled_document(self.ctrl.source(), sel.start, sel.end, &merge)?;
        let text = markup::serialize_card_markup(&doc);
        let len = self.ctrl.source().len();
        self.splice(0, len, &text, false)
    }

    /// Drop the held frame (component unmount).
    pub fn clear(&mut self) {
        self.last = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snap(handle: &OcRichTextHandle) -> Value {
        serde_json::from_str(&handle.snapshot()).unwrap()
    }

    #[test]
    fn hit_testing_reuses_ink_and_preedit_moves_the_anchor_without_mutating_text() {
        let mut h = OcRichTextHandle::new("base {{hero.hp}}".into());
        let start = snap(&h);
        assert!(start["layoutError"].is_null(), "{start}");
        assert!(start["frameId"].as_u64().unwrap() > 0);
        assert_eq!(start["atoms"][0]["pill"], true);
        h.move_caret("right".into(), false);
        assert_eq!(snap(&h)["frameId"], start["frameId"]);
        h.set_selection(0., 0.);
        h.begin_composition(1.);
        h.update_composition(1., "pin".into());
        let ime = snap(&h);
        assert!(ime["caret"]["x"].as_f64().unwrap() > start["caret"]["x"].as_f64().unwrap());
        assert_eq!(ime["source"], start["source"]);
        assert_eq!(ime["historyLen"], 0);
    }

    #[test]
    fn ime_ticket_flow_commits_once_and_flush_waits_for_ack() {
        let mut h = OcRichTextHandle::new("hello".into());
        h.set_selection(5.0, 5.0);
        h.begin_composition(1.0);
        h.update_composition(1.0, "ren".into());
        assert!(h.flush_to_source().is_err());
        h.composition_change(1.0, "人".into()).unwrap();
        assert_eq!(snap(&h)["ime"], "ending");
        h.end_composition(1.0, String::new());
        assert_eq!(snap(&h)["ime"], "idle");
        h.begin_composition(2.0);
        h.end_composition(2.0, "人".into());
        let s = snap(&h);
        assert_eq!(s["source"], "hello人人");
        assert_eq!(s["historyLen"], 2);
    }

    #[test]
    fn ime_cancel_leaves_no_history() {
        let mut h = OcRichTextHandle::new("hello".into());
        h.set_selection(5.0, 5.0);
        h.begin_composition(1.0);
        h.update_composition(1.0, "ren".into());
        h.end_composition(1.0, String::new());
        let s = snap(&h);
        assert_eq!(s["source"], "hello");
        assert_eq!(s["historyLen"], 0);
    }

    #[test]
    fn preview_is_free_commit_costs_one_and_undo_restores_bytes() {
        let mut h = OcRichTextHandle::new("hello world".into());
        h.set_selection(0.0, 5.0);
        h.preview_color("blue".into(), false);
        let s = snap(&h);
        assert_eq!(s["historyLen"], 0);
        assert_eq!(s["preview"]["color"], "blue");
        h.commit_preview().unwrap();
        let s = snap(&h);
        assert_eq!(s["historyLen"], 1);
        assert_eq!(s["source"], "@style(color=blue){hello} world");
        h.undo();
        assert_eq!(snap(&h)["source"], "hello world");
    }

    #[test]
    fn insert_binding_splices_one_entry_and_stays_rich() {
        let mut h = OcRichTextHandle::new("hi ".into());
        h.set_selection(3.0, 3.0);
        h.insert_binding("hero.hp".into()).unwrap();
        let s = snap(&h);
        assert_eq!(s["source"], "hi {{hero.hp}}");
        assert_eq!(s["mode"], "rich");
        assert_eq!(s["historyLen"], 1);
    }
}

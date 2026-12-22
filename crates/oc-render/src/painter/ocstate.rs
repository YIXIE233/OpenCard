//! `.ocstate` scene painter: draws an `OcstateScene` (already placed by oc-domain,
//! millimetre coordinates) onto a pixmap, mirroring `OcstateNodeView.vue` — face
//! images stretched to the node, placeholder / missing borders, the solid accent
//! selection frame, dashed revealed slot frames of the selected node, slot-name
//! labels and stack-count badges.
//!
//! `transform` maps millimetres to pixels. Everything (borders, labels) is drawn
//! through the composed node transform, so a node's rotation — CSS `rotate()`
//! about its centre — carries its slots, children and overlays with it.

use oc_domain::ocstate::{OcstateArrange, OcstateScene, OcstateSceneNode, OcstateSceneSlot};
use tiny_skia::{Color, FillRule, Paint, Path, PathBuilder, Pixmap, Rect, Stroke, Transform};

/// Overlay colours, defaulting to the dark-theme tokens from the TS editor
/// (`--oc-border-accent`, `--oc-border-muted`, `--oc-bg-modal-backdrop` over the
/// dark base, `--oc-fg-default`, `--oc-bg-accent`, `--oc-accent-fg`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OcstateColors {
    pub border_accent: Color,
    pub border_muted: Color,
    pub badge_bg: Color,
    pub badge_fg: Color,
    pub slot_name_bg: Color,
    pub slot_name_fg: Color,
}

impl Default for OcstateColors {
    fn default() -> Self {
        Self {
            border_accent: Color::from_rgba8(0x90, 0x45, 0xF9, 255),
            border_muted: Color::from_rgba8(0x33, 0x33, 0x33, 255),
            badge_bg: Color::from_rgba8(15, 15, 15, 173),
            badge_fg: Color::from_rgba8(0xCC, 0xCC, 0xCC, 255),
            slot_name_bg: Color::from_rgba8(0x90, 0x45, 0xF9, 255),
            slot_name_fg: Color::from_rgba8(0xF5, 0xF2, 0xFF, 255),
        }
    }
}

/// Paint options for [draw_ocstate_with_options].
#[derive(Clone, Copy, Debug)]
pub struct OcstateOptions<'a> {
    /// Entity id to frame as selected (revealing its slot frames and names), if any.
    pub selected: Option<&'a str>,
    pub colors: OcstateColors,
}

impl<'a> OcstateOptions<'a> {
    pub fn new(selected: Option<&'a str>) -> Self {
        Self {
            selected,
            colors: OcstateColors::default(),
        }
    }
}

impl<'a> From<Option<&'a str>> for OcstateOptions<'a> {
    fn from(selected: Option<&'a str>) -> Self {
        Self::new(selected)
    }
}

/// Draws `scene` with the default (dark-theme) overlay colours.
///
/// `transform` maps millimetres to pixels; `scope` is passed to the image
/// resolver together with each face's image path.
pub fn draw_ocstate(
    dst: &mut Pixmap,
    transform: Transform,
    scene: &OcstateScene,
    selected: Option<&str>,
    port: &dyn crate::RenderResourcePort,
    scope: &str,
) {
    draw_ocstate_with_options(
        dst,
        transform,
        scene,
        &OcstateOptions::new(selected),
        port,
        scope,
    );
}

/// Draws `scene` with explicit selection / overlay colours.
pub fn draw_ocstate_with_options(
    dst: &mut Pixmap,
    transform: Transform,
    scene: &OcstateScene,
    options: &OcstateOptions<'_>,
    port: &dyn crate::RenderResourcePort,
    scope: &str,
) {
    if let Some(root) = scene.root.as_ref() {
        paint_node(dst, transform, root, options, port, scope);
    }
}

/// Draws a single scene node (its x/y are read in `transform`'s millimetre space).
pub fn draw_ocstate_node(
    dst: &mut Pixmap,
    transform: Transform,
    node: &OcstateSceneNode,
    selected: Option<&str>,
    port: &dyn crate::RenderResourcePort,
    scope: &str,
) {
    paint_node(
        dst,
        transform,
        node,
        &OcstateOptions::new(selected),
        port,
        scope,
    );
}

fn paint_node(
    dst: &mut Pixmap,
    parent: Transform,
    node: &OcstateSceneNode,
    options: &OcstateOptions<'_>,
    port: &dyn crate::RenderResourcePort,
    scope: &str,
) {
    let colors = &options.colors;
    let x = mm(node.x);
    let y = mm(node.y);
    let w = mm(node.w);
    let h = mm(node.h);
    let mut t = concat(parent, translate(x, y));
    let rotation = if node.rotation.is_finite() {
        node.rotation as f32
    } else {
        0.0
    };
    if rotation != 0.0 {
        t = concat(t, translate(w / 2.0, h / 2.0));
        t = concat(t, rotate_deg(rotation));
        t = concat(t, translate(-w / 2.0, -h / 2.0));
    }
    let scale = scale_of(t);
    let is_selected = options.selected == Some(node.id.as_str());
    let mut drawn = false;
    if w > 0.0 && h > 0.0 {
        if let Some(source) = node.image.as_deref().filter(|source| !source.is_empty()) {
            if let Some(image) = super::image::asset(port, scope, source, None) {
                if let Some(rect) = Rect::from_xywh(0.0, 0.0, w, h) {
                    let nearest = super::image::metadata(port, scope, source).pixelated;
                    super::image::draw(dst, t, rect, &image, "fill", nearest);
                    drawn = true;
                }
            }
        }
    }
    if is_selected {
        for slot in &node.slots {
            stroke_rect(
                dst,
                t,
                mm(slot.x),
                mm(slot.y),
                mm(slot.w),
                mm(slot.h),
                1.0,
                colors.border_accent,
                true,
                scale,
            );
        }
    }
    for slot in &node.slots {
        let slot_transform = concat(t, translate(mm(slot.x), mm(slot.y)));
        let selected = |child: &&OcstateSceneNode| options.selected == Some(child.id.as_str());
        for child in slot
            .children
            .iter()
            .filter(|c| !selected(c))
            .chain(slot.children.iter().filter(selected))
        {
            paint_node(dst, slot_transform, child, options, port, scope);
        }
        if slot.arrange == OcstateArrange::Stack && slot.children.len() > 1 {
            draw_badge(dst, t, slot, slot.children.len(), colors, scale);
        }
        if is_selected {
            draw_slot_name(dst, t, slot, colors, scale, port, scope);
        }
    }
    if w > 0.0 && h > 0.0 {
        if is_selected {
            stroke_rect(
                dst,
                t,
                0.0,
                0.0,
                w,
                h,
                2.0,
                colors.border_accent,
                false,
                scale,
            );
        } else if node.placeholder {
            stroke_rect(
                dst,
                t,
                0.0,
                0.0,
                w,
                h,
                1.0,
                colors.border_accent,
                true,
                scale,
            );
        } else if !drawn {
            stroke_rect(
                dst,
                t,
                0.0,
                0.0,
                w,
                h,
                1.0,
                colors.border_muted,
                false,
                scale,
            );
        }
    }
}

fn draw_badge(
    dst: &mut Pixmap,
    t: Transform,
    slot: &OcstateSceneSlot,
    count: usize,
    colors: &OcstateColors,
    scale: f32,
) {
    let text = count.to_string();
    let (badge_w, badge_h) = label_size_mm(&text, scale);
    let left = mm(slot.x) + mm(slot.w) - badge_w;
    let top = mm(slot.y) + mm(slot.h) - badge_h;
    draw_label(
        dst,
        t,
        left,
        top,
        &text,
        colors.badge_bg,
        colors.badge_fg,
        scale,
    );
}

fn draw_slot_name(
    dst: &mut Pixmap,
    t: Transform,
    slot: &OcstateSceneSlot,
    colors: &OcstateColors,
    scale: f32,
    port: &dyn crate::RenderResourcePort,
    scope: &str,
) {
    let (_, label_h) = label_size_mm(&slot.name, scale);
    // Slot names are literal Unicode, never markup. Use the same fallback
    // and outline pipeline as the card; the tiny font is only a no-assets fallback.
    use crate::text::rich::{RichBaseStyle, RichLayoutInput, RichResolvers, layout_rich_paragraph};
    use oc_domain::markup::{Inline, Paragraph};
    let [r, g, b, a] = super::image::rgba8(colors.slot_name_fg);
    let base = RichBaseStyle::new("", 10.0 / scale, format!("#{r:02x}{g:02x}{b:02x}{a:02x}"));
    let mut input = RichLayoutInput::new(base, 8192.0 / scale, label_h);
    input.vertical_align = crate::text::Alignment::Center;
    let mut res = RichResolvers::with_font(|request| port.font_face(scope, request));
    let para = Paragraph {
        align: None,
        children: vec![Inline::Text {
            value: slot.name.clone(),
        }],
    };
    if let Ok(layout) = layout_rich_paragraph(&para, &input, &mut res)
        && !layout.glyphs.is_empty()
    {
        let pad = LABEL_PAD_PX / scale;
        let width = layout.content_width + 2.0 * pad;
        let (x, y) = (mm(slot.x), mm(slot.y) - label_h);
        let mut bg = Paint::default();
        bg.set_color(colors.slot_name_bg);
        if let Some(path) = rounded_rect_path(x, y, width, label_h, (6.0 / scale).min(width / 2.0))
        {
            dst.fill_path(&path, &bg, FillRule::Winding, t, None);
        }
        super::paint_text_block(dst, t.pre_translate(x + pad, y), &layout, port, scope, "");
        return;
    }
    draw_label(
        dst,
        t,
        mm(slot.x),
        mm(slot.y) - label_h,
        &slot.name,
        colors.slot_name_bg,
        colors.slot_name_fg,
        scale,
    );
}

/// Screen-space label metrics from the TS: 10px text on a 15px line, 4px side
/// padding (6px corner radius is applied in [draw_label]).
const LABEL_HEIGHT_PX: f32 = 15.0;
const LABEL_PAD_PX: f32 = 4.0;
const GLYPH_UNIT_PX: f32 = 1.5;
const GLYPH_ADVANCE_PX: f32 = 4.0 * GLYPH_UNIT_PX;

fn label_size_mm(text: &str, scale: f32) -> (f32, f32) {
    let count = text.chars().count().max(1) as f32;
    let width_px = LABEL_PAD_PX * 2.0 + count * GLYPH_ADVANCE_PX - GLYPH_UNIT_PX;
    (width_px / scale, LABEL_HEIGHT_PX / scale)
}

fn draw_label(
    dst: &mut Pixmap,
    t: Transform,
    left: f32,
    top: f32,
    text: &str,
    bg: Color,
    fg: Color,
    scale: f32,
) {
    if text.is_empty() || mm(text.len() as f64) <= 0.0 {
        return;
    }
    let (width, height) = label_size_mm(text, scale);
    let radius = (6.0 / scale).min(width / 2.0).min(height / 2.0);
    let mut bg_paint = Paint::default();
    bg_paint.set_color(bg);
    if let Some(path) = rounded_rect_path(left, top, width, height, radius) {
        dst.fill_path(&path, &bg_paint, FillRule::Winding, t, None);
    }
    let unit = GLYPH_UNIT_PX / scale;
    let text_x = left + LABEL_PAD_PX / scale;
    let text_y = top + (LABEL_HEIGHT_PX - 5.0 * GLYPH_UNIT_PX) / 2.0 / scale;
    let mut builder = PathBuilder::new();
    for (index, ch) in text.chars().enumerate() {
        let glyph_x = text_x + index as f32 * 4.0 * unit;
        for (row_index, row) in glyph(ch).iter().enumerate() {
            for (col_index, bit) in row.bytes().enumerate() {
                if bit == b'1' {
                    push_rect(
                        &mut builder,
                        glyph_x + col_index as f32 * unit,
                        text_y + row_index as f32 * unit,
                        unit,
                        unit,
                    );
                }
            }
        }
    }
    if let Some(path) = builder.finish() {
        let mut fg_paint = Paint::default();
        fg_paint.set_color(fg);
        dst.fill_path(&path, &fg_paint, FillRule::Winding, t, None);
    }
}

fn push_rect(builder: &mut PathBuilder, x: f32, y: f32, w: f32, h: f32) {
    builder.move_to(x, y);
    builder.line_to(x + w, y);
    builder.line_to(x + w, y + h);
    builder.line_to(x, y + h);
    builder.close();
}

fn rect_path(x: f32, y: f32, w: f32, h: f32) -> Option<Path> {
    let mut builder = PathBuilder::new();
    push_rect(&mut builder, x, y, w, h);
    builder.finish()
}

fn rounded_rect_path(x: f32, y: f32, w: f32, h: f32, r: f32) -> Option<Path> {
    if w <= 0.0 || h <= 0.0 {
        return None;
    }
    let r = r.clamp(0.0, w.min(h) / 2.0);
    let mut builder = PathBuilder::new();
    builder.move_to(x + r, y);
    builder.line_to(x + w - r, y);
    builder.quad_to(x + w, y, x + w, y + r);
    builder.line_to(x + w, y + h - r);
    builder.quad_to(x + w, y + h, x + w - r, y + h);
    builder.line_to(x + r, y + h);
    builder.quad_to(x, y + h, x, y + h - r);
    builder.line_to(x, y + r);
    builder.quad_to(x, y, x + r, y);
    builder.close();
    builder.finish()
}

/// Strokes a rectangle inset by half the stroke width (CSS borders sit inside
/// the box; tiny-skia strokes are centred on the path). Widths and the dash
/// length are given in screen pixels and converted through `scale` so the
/// frame stays a constant size on screen, like `1px / var(--ocstate-zoom)`.
#[allow(clippy::too_many_arguments)]
fn stroke_rect(
    dst: &mut Pixmap,
    t: Transform,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    width_px: f32,
    color: Color,
    dashed: bool,
    scale: f32,
) {
    let width = width_px / scale;
    if w <= width || h <= width {
        return;
    }
    let inset = width / 2.0;
    if let Some(path) = rect_path(x + inset, y + inset, w - width, h - width) {
        let mut paint = Paint::default();
        paint.set_color(color);
        let mut stroke = Stroke::default();
        stroke.width = width;
        if dashed {
            stroke.dash = tiny_skia::StrokeDash::new(vec![4.0 / scale, 4.0 / scale], 0.0);
        }
        dst.stroke_path(&path, &paint, &stroke, t, None);
    }
}

/// 3x5 micro glyphs for slot names (ocstate names are `[A-Za-z0-9_-]`) and the
/// stack-count badge; lowercase letters fall back to their uppercase glyph.
/// There is no shared text painter on this path yet, so labels use this set.
fn glyph(ch: char) -> [&'static str; 5] {
    match ch.to_ascii_uppercase() {
        '0' => ["111", "101", "101", "101", "111"],
        '1' => ["010", "110", "010", "010", "111"],
        '2' => ["111", "001", "111", "100", "111"],
        '3' => ["111", "001", "011", "001", "111"],
        '4' => ["101", "101", "111", "001", "001"],
        '5' => ["111", "100", "111", "001", "111"],
        '6' => ["111", "100", "111", "101", "111"],
        '7' => ["111", "001", "001", "010", "010"],
        '8' => ["111", "101", "111", "101", "111"],
        '9' => ["111", "101", "111", "001", "111"],
        'A' => ["010", "101", "111", "101", "101"],
        'B' => ["110", "101", "110", "101", "110"],
        'C' => ["011", "100", "100", "100", "011"],
        'D' => ["110", "101", "101", "101", "110"],
        'E' => ["111", "100", "110", "100", "111"],
        'F' => ["111", "100", "110", "100", "100"],
        'G' => ["011", "100", "101", "101", "011"],
        'H' => ["101", "101", "111", "101", "101"],
        'I' => ["111", "010", "010", "010", "111"],
        'J' => ["001", "001", "001", "101", "010"],
        'K' => ["101", "110", "100", "110", "101"],
        'L' => ["100", "100", "100", "100", "111"],
        'M' => ["101", "111", "101", "101", "101"],
        'N' => ["101", "111", "111", "101", "101"],
        'O' => ["010", "101", "101", "101", "010"],
        'P' => ["110", "101", "110", "100", "100"],
        'Q' => ["010", "101", "101", "110", "011"],
        'R' => ["110", "101", "110", "101", "101"],
        'S' => ["011", "100", "010", "001", "110"],
        'T' => ["111", "010", "010", "010", "010"],
        'U' => ["101", "101", "101", "101", "111"],
        'V' => ["101", "101", "101", "101", "010"],
        'W' => ["101", "101", "101", "111", "101"],
        'X' => ["101", "101", "010", "101", "101"],
        'Y' => ["101", "101", "010", "010", "010"],
        'Z' => ["111", "001", "010", "100", "111"],
        '-' => ["000", "000", "111", "000", "000"],
        '_' => ["000", "000", "000", "000", "111"],
        _ => ["000", "000", "000", "000", "000"],
    }
}

fn mm(value: f64) -> f32 {
    if value.is_finite() { value as f32 } else { 0.0 }
}

fn translate(x: f32, y: f32) -> Transform {
    Transform {
        sx: 1.0,
        kx: 0.0,
        ky: 0.0,
        sy: 1.0,
        tx: x,
        ty: y,
    }
}

fn rotate_deg(degrees: f32) -> Transform {
    let radians = degrees.to_radians();
    let (sin, cos) = radians.sin_cos();
    Transform {
        sx: cos,
        kx: -sin,
        ky: sin,
        sy: cos,
        tx: 0.0,
        ty: 0.0,
    }
}

/// `a ∘ b`: applies `b` first, then `a`.
fn concat(a: Transform, b: Transform) -> Transform {
    Transform {
        sx: a.sx * b.sx + a.kx * b.ky,
        kx: a.sx * b.kx + a.kx * b.sy,
        ky: a.ky * b.sx + a.sy * b.ky,
        sy: a.ky * b.kx + a.sy * b.sy,
        tx: a.sx * b.tx + a.kx * b.ty + a.tx,
        ty: a.ky * b.tx + a.sy * b.ty + a.ty,
    }
}

fn scale_of(t: Transform) -> f32 {
    let scale = t.sx.hypot(t.ky);
    if scale > 1e-6 { scale } else { 1.0 }
}

#[cfg(test)]
#[path = "ocstate/tests.rs"]
mod tests;

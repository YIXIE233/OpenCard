//! Shape-block and QR-code painting.
//!
//! Shapes (`rectangle` / `ellipse` / `triangle` / `diamond` / `line`, unknown
//! values fall back to the rectangle) are built in block-local millimetres
//! and rasterised through the caller's `transform`. Strokes honour
//! `strokeStyle` (solid/dashed/dotted), `strokeCap`, `strokeJoin`,
//! `strokeMiterLimit` and `strokeAlignment`:
//! - `center` (default, and always for `line`): the stroke is centred on the
//!   path outline, painted after the fill;
//! - `inside` / `outside`: double-width stroke clipped with a device-space
//!   coverage mask or its inverse. Memory stays proportional to the tile.
//!
//! QR codes follow the canvas painter: the code is generated first (any
//! failure paints nothing, not even the background), the background fills the
//! whole block unless transparent, dark modules are drawn centred with the
//! `quietZone` margin (in modules, default 2, non-negative), each
//! module slightly overlapped (+0.1mm) to avoid hairline gaps.

use oc_domain::card::CardBlock;
use tiny_skia::{
    Color, FillRule, LineCap, LineJoin, Mask, Paint, Path, PathBuilder, Pixmap, Rect, Stroke,
    StrokeDash, Transform,
};

use super::{field, length, paint_style};

/// Rounded-rectangle path for a `w`x`h` (mm) box at the origin; `radius`
/// (mm) is clamped to [0, min(w,h)/2]. `None` for non-positive/non-finite size.
pub(crate) fn box_path(w: f32, h: f32, radius: f32) -> Option<Path> {
    if !w.is_finite() || !h.is_finite() || w <= 0.0 || h <= 0.0 {
        return None;
    }
    let r = if radius.is_finite() {
        radius.clamp(0.0, w.min(h) / 2.0)
    } else {
        0.0
    };
    let mut builder = PathBuilder::new();
    if r <= 1e-6 {
        builder.push_rect(Rect::from_xywh(0.0, 0.0, w, h)?);
    } else {
        builder.move_to(r, 0.0);
        builder.line_to(w - r, 0.0);
        builder.quad_to(w, 0.0, w, r);
        builder.line_to(w, h - r);
        builder.quad_to(w, h, w - r, h);
        builder.line_to(r, h);
        builder.quad_to(0.0, h, 0.0, h - r);
        builder.line_to(0.0, r);
        builder.quad_to(0.0, 0.0, r, 0.0);
        builder.close();
    }
    builder.finish()
}

/// Paints one shape block. `transform` maps block-local millimetres to the
/// destination (canonical chunk) pixels; `w`/`h` are the block size in mm.
pub(crate) fn paint(dst: &mut Pixmap, transform: Transform, w: f32, h: f32, block: &CardBlock) {
    if !w.is_finite() || !h.is_finite() || w <= 0.0 || h <= 0.0 {
        return;
    }
    let span = w.min(h);
    let kind = field(block, "shape");
    let radius = length(field(block, "borderRadius"), span, 0.0);
    let Some(path) = shape_path(kind, w, h, radius) else {
        return;
    };
    let is_line = kind == "line";
    if !is_line && let Some(fill) = paint_style(field(block, "fill"), w, h) {
        dst.fill_path(&path, &fill, FillRule::Winding, transform, None);
    }
    let width = length(field(block, "strokeWidth"), span, 0.0);
    if width <= 0.0 {
        return;
    }
    let Some(ink) = paint_style(field(block, "stroke"), w, h) else {
        return;
    };
    let alignment = field(block, "strokeAlignment");
    let clip = if !is_line && matches!(alignment, "inside" | "outside") {
        let Some(mut mask) = Mask::new(dst.width(), dst.height()) else {
            return;
        };
        mask.fill_path(&path, FillRule::Winding, true, transform);
        if alignment == "outside" {
            mask.invert();
        }
        Some(mask)
    } else {
        None
    };
    let stroke = make_stroke(
        block,
        if clip.is_some() { 2.0 * width } else { width },
        width,
    );
    dst.stroke_path(&path, &ink, &stroke, transform, clip.as_ref());
}

/// Paints one QR-code block: background (unless transparent) + dark modules
/// centred with the `quietZone` margin. Generates nothing on empty content
/// or encoding failure.
pub(crate) fn qr(dst: &mut Pixmap, transform: Transform, w: f32, h: f32, block: &CardBlock) {
    if !w.is_finite() || !h.is_finite() || w <= 0.0 || h <= 0.0 {
        return;
    }
    let content = field(block, "content");
    if content.is_empty() {
        return;
    }
    let level = match field(block, "errorCorrection") {
        "L" => qrcode::EcLevel::L,
        "Q" => qrcode::EcLevel::Q,
        "H" => qrcode::EcLevel::H,
        _ => qrcode::EcLevel::M,
    };
    let Ok(code) = qrcode::QrCode::with_error_correction_level(content, level) else {
        return;
    };
    let size = code.width();
    if size == 0 {
        return;
    }
    let quiet = field(block, "quietZone")
        .trim()
        .parse::<f32>()
        .ok()
        .filter(|v| v.is_finite())
        .unwrap_or(2.0)
        .max(0.0);
    let background = field(block, "backgroundColor");
    if !background.trim().is_empty() && background.trim() != "transparent" {
        if let (Some(bg), Some(rect)) = (
            paint_style(background, w, h),
            Rect::from_xywh(0.0, 0.0, w, h),
        ) {
            dst.fill_rect(rect, &bg, transform, None);
        }
    }
    let fg =
        paint_style(field(block, "foreground"), w, h).unwrap_or_else(|| solid_paint(Color::BLACK));
    let n = size as f32;
    let cell = w.min(h) / (n + 2.0 * quiet);
    if cell <= 0.0 {
        return;
    }
    let ox = (w - n * cell) / 2.0;
    let oy = (h - n * cell) / 2.0;
    for y in 0..size {
        for x in 0..size {
            if matches!(code[(x, y)], qrcode::types::Color::Dark) {
                let module = (ox + x as f32 * cell, oy + y as f32 * cell);
                if let Some(rect) = Rect::from_xywh(module.0, module.1, cell + 0.1, cell + 0.1) {
                    dst.fill_rect(rect, &fg, transform, None);
                }
            }
        }
    }
}

fn shape_path(kind: &str, w: f32, h: f32, radius: f32) -> Option<Path> {
    let mut builder = PathBuilder::new();
    match kind {
        "ellipse" | "circle" => builder.push_oval(Rect::from_xywh(0.0, 0.0, w, h)?),
        "triangle" => {
            builder.move_to(w / 2.0, 0.0);
            builder.line_to(w, h);
            builder.line_to(0.0, h);
            builder.close();
        }
        "diamond" => {
            builder.move_to(w / 2.0, 0.0);
            builder.line_to(w, h / 2.0);
            builder.line_to(w / 2.0, h);
            builder.line_to(0.0, h / 2.0);
            builder.close();
        }
        "line" => {
            builder.move_to(0.0, h / 2.0);
            builder.line_to(w, h / 2.0);
        }
        _ => return box_path(w, h, radius),
    }
    builder.finish()
}

/// Builds the stroke style from the block fields. `width` is the rasterised
/// stroke width; dash lengths derive from the nominal `dash_base` width so
/// buffered double-width strokes keep the authored dash pattern.
fn make_stroke(block: &CardBlock, width: f32, dash_base: f32) -> Stroke {
    let mut stroke = Stroke::default();
    stroke.width = width;
    stroke.miter_limit = field(block, "strokeMiterLimit")
        .trim()
        .parse::<f32>()
        .ok()
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(4.0);
    stroke.line_cap = match field(block, "strokeCap") {
        "round" => LineCap::Round,
        "square" => LineCap::Square,
        _ => LineCap::Butt,
    };
    stroke.line_join = match field(block, "strokeJoin") {
        "round" => LineJoin::Round,
        "bevel" => LineJoin::Bevel,
        _ => LineJoin::Miter,
    };
    stroke.dash = match field(block, "strokeStyle") {
        "dashed" => StrokeDash::new(vec![3.0 * dash_base, 2.0 * dash_base], 0.0),
        "dotted" => StrokeDash::new(vec![dash_base, dash_base], 0.0),
        _ => None,
    };
    stroke
}

fn solid_paint(c: Color) -> Paint<'static> {
    let mut paint = Paint::default();
    paint.set_color(c);
    paint
}

#[cfg(test)]
#[path = "shape/tests.rs"]
mod tests;

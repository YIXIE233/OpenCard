//! Image-block painting: asset loading (raster via `RenderResourcePort::image`,
//! SVG via `RenderResourcePort::svg` + resvg), fitted drawing
//! (cover/contain/fill), rounded-rect clipping, alpha-mask compositing
//! (DestinationIn), context tinting (SourceIn) for `icon:` sources, and the
//! silhouette outline/shadow effects from `crate::silhouette`.
//!
//! Source-string contract (the `source` field / [asset] argument):
//! - the part before `#` (and before any `?`) is the asset key, except that a
//!   leading `icon:` prefix is stripped (and remembered for tinting), and a
//!   fragment of the form `icon:<name>` replaces the key (other fragment
//!   forms keep the head as key);
//! - an optional fragment `crop=x,y,w,h` (also `iconTile=x,y,w,h` /
//!   `tile=x,y,w,h`, or a bare `#x,y,w,h`) crops a rectangle in source-file
//!   pixels before fitting; the same keys are recognised after `?`;
//! - a `pixelated` token anywhere in the fragment/query marks nearest-neighbour
//!   sampling (a `pixelated` block field equal to `"true"` does the same in
//!   [paint]).
//!
//! [paint] renders into a device-resolution content buffer (longest side
//! capped at [MAX_SIDE_PX]) so cover overflow and the rounded clip are exact,
//! then composites the content/outline/shadow layers onto `dst`. Halo padding
//! for the silhouette effects is likewise capped ([MAX_HALO_PX] device px).
//! The caller owns clipping to the canonical chunk and opacity.

use crate::silhouette::{RingMaskCache, oc_ring_outline, oc_silhouette_shadow};
use crate::{ImageAssetRef, RgbaImage};
use oc_domain::card::CardBlock;
use std::sync::Arc;
use tiny_skia::{BlendMode, Color, FilterQuality, Paint, Pixmap, PixmapPaint, Rect, Transform};

use super::{color, field, length};

/// Longest side (device px) of the intermediate content buffer.
const MAX_SIDE_PX: f32 = 4096.0;
/// Cap (device px) on silhouette halo padding / shadow spread.
const MAX_HALO_PX: f32 = 1024.0;
/// SVG rasterisation target: the longer source side maps to this many px.
const SVG_MAX_DIM_PX: f32 = 2048.0;
const IDENTITY: Transform = Transform {
    sx: 1.0,
    kx: 0.0,
    ky: 0.0,
    sy: 1.0,
    tx: 0.0,
    ty: 0.0,
};

/// Parsed form of an image `source` string; see the module docs.
struct ParsedSource {
    key: String,
    crop: Option<(f32, f32, f32, f32)>,
    pixelated: bool,
    icon: bool,
}

/// Paints one image block. `transform` maps block-local millimetres to the
/// destination (canonical chunk) pixels; `w`/`h` are the block size in mm.
pub(crate) fn paint(
    dst: &mut Pixmap,
    transform: Transform,
    w: f32,
    h: f32,
    block: &CardBlock,
    port: &dyn crate::RenderResourcePort,
    scope: &str,
) {
    if !w.is_finite() || !h.is_finite() || w <= 0.0 || h <= 0.0 {
        return;
    }
    let source = field(block, "source");
    if source.trim().is_empty() {
        return;
    }
    let parsed = parse_source(source);
    let style = metadata(port, scope, source);
    let pixelated = style.pixelated || field(block, "pixelated") == "true";
    let tint = match style.context_tint {
        Some(false) => None,
        Some(true) => color(field(block, "color")).or(Some(Color::BLACK)),
        None => resolve_tint(block, &parsed),
    };
    let Some(src) = asset(port, scope, source, tint) else {
        return;
    };
    let span = w.min(h);
    let Some(block_rect) = Rect::from_xywh(0.0, 0.0, w, h) else {
        return;
    };
    let outline_width = length(field(block, "outlineWidth"), span, 0.0);
    let shadow = color(field(block, "shadowColor"));
    let radius = length(field(block, "borderRadius"), span, 0.0);
    if outline_width <= 0.0 && shadow.is_none() && field(block, "maskSource").trim().is_empty() {
        // Plain images sample directly into the visible ROI even at 2000% zoom.
        if let Some(path) = super::shape::box_path(w, h, radius)
            && let Some(mut clip) = tiny_skia::Mask::new(dst.width(), dst.height())
        {
            clip.fill_path(&path, tiny_skia::FillRule::Winding, true, transform);
            draw_fitted(
                dst,
                transform,
                block_rect,
                &src,
                field(block, "fit"),
                pixelated,
                Some(&clip),
            );
        }
        return;
    }

    // Device-resolution content buffer (mm -> px at the destination scale,
    // longest side capped), so cover overflow / rounded clipping are exact.
    let (mx, my) = mags(transform);
    let mut cs = (mx + my) / 2.0;
    if !cs.is_finite() || cs <= 0.0 {
        cs = 1.0;
    }
    let longest = w.max(h) * cs;
    if longest > MAX_SIDE_PX {
        cs *= MAX_SIDE_PX / longest;
    }
    let cw = ((w * cs).ceil() as u32).max(1);
    let ch = ((h * cs).ceil() as u32).max(1);
    let Some(mut content) = Pixmap::new(cw, ch) else {
        return;
    };
    let local = scale_t(cs, cs);
    draw_fitted(
        &mut content,
        local,
        block_rect,
        &src,
        field(block, "fit"),
        pixelated,
        None,
    );

    // Rounded-rectangle clip to borderRadius (span = shorter block side).
    if radius > 0.0 {
        if let Some(path) = super::shape::box_path(w, h, radius) {
            let Some(mut clip) = tiny_skia::Mask::new(cw, ch) else {
                return;
            };
            clip.fill_path(&path, tiny_skia::FillRule::Winding, true, local);
            content.apply_mask(&clip);
        }
    }

    // Alpha mask (maskFit), kept only where the mask is opaque.
    let mask_source = field(block, "maskSource");
    if !mask_source.trim().is_empty() {
        if let Some(mask) = asset(port, scope, mask_source, None) {
            let Some(mut alpha) = Pixmap::new(cw, ch) else {
                return;
            };
            draw_fitted(
                &mut alpha,
                local,
                block_rect,
                &mask,
                field(block, "maskFit"),
                false,
                None,
            );
            content.draw_pixmap(
                0,
                0,
                alpha.as_ref(),
                &PixmapPaint {
                    blend_mode: BlendMode::DestinationIn,
                    ..Default::default()
                },
                IDENTITY,
                None,
            );
        }
    }

    let straight =
        (outline_width > 0.0 || shadow.is_some()).then(|| premultiplied_to_straight(&content));
    // Outline ring around the (clipped, masked) content silhouette.
    let mut outline_layer: Option<(Pixmap, f32, f32)> = None;
    let mut combined: Option<RgbaImage> = None;
    let mut combined_origin = (0.0f32, 0.0f32);
    if let Some(straight) = straight.as_ref().filter(|_| outline_width > 0.0) {
        if let Some(oc) = color(field(block, "outlineColor")) {
            let r_mm = outline_width.min(MAX_HALO_PX / cs);
            if r_mm > 0.0 {
                let mut cache = RingMaskCache::new(1);
                if let Ok(ring) = oc_ring_outline(straight, r_mm, cs, cs, rgba8(oc), &mut cache) {
                    let pad = (r_mm * cs).ceil() + 2.0;
                    if let Some(pix) = straight_to_pixmap(&ring) {
                        outline_layer = Some((pix, -pad, -pad));
                    }
                    if shadow.is_some() {
                        combined = Some(over_image(&ring, straight, pad as i64, pad as i64));
                    }
                    combined_origin = (-pad, -pad);
                }
            }
        }
    }

    // Soft silhouette shadow under outline+content.
    let mut shadow_layer: Option<(Pixmap, f32, f32)> = None;
    if let (Some(sc), Some(straight)) = (shadow, straight.as_ref()) {
        let blur = length(field(block, "shadowBlur"), span, 1.0).max(0.0);
        let ox = length(field(block, "shadowOffsetX"), span, 0.5);
        let oy = length(field(block, "shadowOffsetY"), span, 0.5);
        if blur > 0.0 || ox != 0.0 || oy != 0.0 {
            let (blur_e, ox_e, oy_e) = cap_shadow(blur, ox, oy, cs);
            let src_img = combined.as_ref().unwrap_or(straight);
            if blur_e == 0.0 {
                if let Some(mut pix) = straight_to_pixmap(src_img) {
                    tint_pixmap(&mut pix, sc);
                    shadow_layer = Some((
                        pix,
                        combined_origin.0 + ox_e * cs,
                        combined_origin.1 + oy_e * cs,
                    ));
                }
            } else if let Ok(sh) =
                oc_silhouette_shadow(src_img, blur_e, ox_e, oy_e, cs, cs, rgba8(sc))
            {
                let pad_x = (blur_e * 1.5 * cs).ceil() + (ox_e.abs() * cs).ceil();
                let pad_y = (blur_e * 1.5 * cs).ceil() + (oy_e.abs() * cs).ceil();
                if let Some(pix) = straight_to_pixmap(&sh) {
                    shadow_layer =
                        Some((pix, combined_origin.0 - pad_x, combined_origin.1 - pad_y));
                }
            }
        }
    }

    // Composite shadow -> outline -> content. Each layer origin is the
    // layer's top-left in content-buffer px (negative = halo outside block).
    let quality = if pixelated {
        FilterQuality::Nearest
    } else {
        FilterQuality::Bilinear
    };
    let layers: [Option<(&Pixmap, f32, f32)>; 3] = [
        shadow_layer.as_ref().map(|(p, x, y)| (p, *x, *y)),
        outline_layer.as_ref().map(|(p, x, y)| (p, *x, *y)),
        Some((&content, 0.0, 0.0)),
    ];
    for layer in layers.iter() {
        let Some((pix, ox, oy)) = *layer else {
            continue;
        };
        // layer px -> content px (+origin) -> mm (/cs) -> destination px.
        let total = concat(
            transform,
            concat(scale_t(1.0 / cs, 1.0 / cs), translate_t(ox, oy)),
        );
        let paint = PixmapPaint {
            opacity: 1.0,
            blend_mode: BlendMode::SourceOver,
            quality,
        };
        dst.draw_pixmap(0, 0, pix.as_ref(), &paint, total, None);
    }
}

/// Loads and decodes one image asset from `source` (see module docs for the
/// `#crop` / `icon:` grammar), applies the crop, then an optional SourceIn
/// tint. SVG keys are rasterised with resvg (longer side [SVG_MAX_DIM_PX]);
/// raster keys come from the port as straight-alpha pixels. Either path
/// falls back to the other when the first yields nothing.
pub(crate) fn asset(
    port: &dyn crate::RenderResourcePort,
    scope: &str,
    source: &str,
    tint: Option<Color>,
) -> Option<Pixmap> {
    let parsed = parse_source(source);
    if parsed.key.trim().is_empty() {
        return None;
    }
    let asset_ref = ImageAssetRef {
        scope: scope.to_string(),
        key: parsed.key.clone(),
    };
    let is_svg = parsed.key.to_ascii_lowercase().ends_with(".svg");
    let raster = |port: &dyn crate::RenderResourcePort| {
        port.image(&asset_ref)
            .ok()
            .and_then(|img| straight_to_pixmap(&img))
    };
    let vector = |port: &dyn crate::RenderResourcePort| {
        port.svg(&asset_ref)
            .ok()
            .flatten()
            .and_then(|bytes| render_svg(&bytes, SVG_MAX_DIM_PX))
    };
    let mut pix = if is_svg {
        vector(port).or_else(|| raster(port))
    } else {
        raster(port).or_else(|| vector(port))
    };
    if let Some(crop) = parsed.crop.or_else(|| port.image_style(&asset_ref).crop) {
        pix = pix.and_then(|p| apply_crop(&p, crop));
    }
    let mut pix = pix?;
    if let Some(tint) = tint {
        tint_pixmap(&mut pix, tint);
    }
    Some(pix)
}

/// Draws `src` fitted into `rect` (block-local mm) under `transform`:
/// `fill` stretches, `contain` fits inside, anything else (incl. `cover`)
/// fills the rect and overflows. No clipping is done here — the caller clips
/// (canonical chunk / intermediate content buffer).
pub(crate) fn draw(
    dst: &mut Pixmap,
    transform: Transform,
    rect: Rect,
    src: &Pixmap,
    fit: &str,
    pixelated: bool,
) {
    draw_fitted(dst, transform, rect, src, fit, pixelated, None);
}

fn draw_fitted(
    dst: &mut Pixmap,
    transform: Transform,
    rect: Rect,
    src: &Pixmap,
    fit: &str,
    pixelated: bool,
    clip: Option<&tiny_skia::Mask>,
) {
    let (dw, dh) = (rect.width(), rect.height());
    let (sw, sh) = (src.width() as f32, src.height() as f32);
    if dw <= 0.0 || dh <= 0.0 || sw <= 0.0 || sh <= 0.0 {
        return;
    }
    let (fw, fh) = match fit {
        "fill" => (dw, dh),
        "contain" => {
            let s = (dw / sw).min(dh / sh);
            (sw * s, sh * s)
        }
        _ => {
            let s = (dw / sw).max(dh / sh);
            (sw * s, sh * s)
        }
    };
    let local = Transform {
        sx: fw / sw,
        kx: 0.0,
        ky: 0.0,
        sy: fh / sh,
        tx: rect.x() + (dw - fw) / 2.0,
        ty: rect.y() + (dh - fh) / 2.0,
    };
    let paint = PixmapPaint {
        opacity: 1.0,
        blend_mode: BlendMode::SourceOver,
        quality: if pixelated {
            FilterQuality::Nearest
        } else {
            FilterQuality::Bilinear
        },
    };
    dst.draw_pixmap(0, 0, src.as_ref(), &paint, concat(transform, local), clip);
}

fn parse_source(source: &str) -> ParsedSource {
    let (head, frag) = match source.find('#') {
        Some(i) => (&source[..i], &source[i + 1..]),
        None => (source, ""),
    };
    let (key_part, query) = match head.find('?') {
        Some(i) => (&head[..i], &head[i + 1..]),
        None => (head, ""),
    };
    let hay = format!("{query}#{frag}");
    let pixelated = hay.contains("pixelated");
    let crop = crop_from(&hay).or_else(|| bare_crop(frag));
    let mut key = key_part.trim().to_string();
    let mut icon = false;
    if let Some(rest) = key.strip_prefix("icon:") {
        icon = true;
        key = rest.trim().to_string();
    }
    if let Some(rest) = frag.strip_prefix("icon:") {
        let name = rest.split('#').next().unwrap_or(rest).trim();
        if !name.is_empty() {
            icon = true;
            key = name.to_string();
        }
    }
    ParsedSource {
        key,
        crop,
        pixelated,
        icon,
    }
}

fn crop_from(hay: &str) -> Option<(f32, f32, f32, f32)> {
    for prefix in ["crop=", "iconTile=", "tile="] {
        if let Some(pos) = hay.find(prefix) {
            let rest = &hay[pos + prefix.len()..];
            let end = rest.find(['&', ';', ' ', '#']).unwrap_or(rest.len());
            if let Some(rect) = parse_quad(&rest[..end]) {
                return Some(rect);
            }
        }
    }
    None
}

fn bare_crop(frag: &str) -> Option<(f32, f32, f32, f32)> {
    if frag.contains('=') || frag.is_empty() {
        return None;
    }
    parse_quad(frag)
}

fn parse_quad(text: &str) -> Option<(f32, f32, f32, f32)> {
    let mut values = text.split(',').map(str::trim);
    let x = values.next()?.parse::<f32>().ok()?;
    let y = values.next()?.parse::<f32>().ok()?;
    let w = values.next()?.parse::<f32>().ok()?;
    let h = values.next()?.parse::<f32>().ok()?;
    if values.next().is_some() || ![x, y, w, h].iter().all(|v| v.is_finite()) {
        return None;
    }
    Some((x, y, w, h))
}

fn resolve_tint(block: &CardBlock, parsed: &ParsedSource) -> Option<Color> {
    let explicit = field(block, "tint");
    if explicit == "original" {
        return None;
    }
    if explicit == "context" {
        return color(field(block, "color"))
            .or_else(|| color(field(block, "borderColor")))
            .or(Some(Color::BLACK));
    }
    if !explicit.trim().is_empty() {
        if let Some(c) = color(explicit) {
            return Some(c);
        }
    }
    if parsed.icon {
        return Some(color(field(block, "borderColor")).unwrap_or(Color::BLACK));
    }
    None
}

/// Rasterize an isolated SVG at the requested display resolution. Never resolve host paths.
pub fn render_svg(bytes: &[u8], max_dimension: f32) -> Option<Pixmap> {
    let mut options = usvg::Options::default();
    // Resource access is via the port; external SVG paths cannot read the host filesystem.
    options.image_href_resolver.resolve_string = Box::new(|_, _| None);
    let tree = usvg::Tree::from_data(bytes, &options).ok()?;
    let size = tree.size();
    let (sw, sh) = (size.width(), size.height());
    if !sw.is_finite() || !sh.is_finite() || sw <= 0.0 || sh <= 0.0 {
        return None;
    }
    let s = max_dimension.clamp(1.0, SVG_MAX_DIM_PX) / sw.max(sh);
    let pw = ((sw * s).ceil() as u32).clamp(1, 8192);
    let ph = ((sh * s).ceil() as u32).clamp(1, 8192);
    let mut pix = Pixmap::new(pw, ph)?;
    resvg::render(&tree, scale_t(s, s), &mut pix.as_mut());
    Some(pix)
}

fn apply_crop(pix: &Pixmap, crop: (f32, f32, f32, f32)) -> Option<Pixmap> {
    let (w, h) = (pix.width() as i64, pix.height() as i64);
    let x0 = (crop.0.floor() as i64).clamp(0, w);
    let y0 = (crop.1.floor() as i64).clamp(0, h);
    let x1 = ((crop.0 + crop.2).ceil() as i64).clamp(0, w);
    let y1 = ((crop.1 + crop.3).ceil() as i64).clamp(0, h);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    let mut out = Pixmap::new((x1 - x0) as u32, (y1 - y0) as u32)?;
    let src = pix.data();
    let row = (x1 - x0) as usize * 4;
    for y in y0..y1 {
        let s = ((y * w + x0) * 4) as usize;
        let d = ((y - y0) * (x1 - x0) * 4) as usize;
        out.data_mut()[d..d + row].copy_from_slice(&src[s..s + row]);
    }
    Some(out)
}

pub(super) fn metadata(
    port: &dyn crate::RenderResourcePort,
    scope: &str,
    source: &str,
) -> crate::ImageStyle {
    let parsed = parse_source(source);
    let mut style = port.image_style(&ImageAssetRef {
        scope: scope.into(),
        key: parsed.key,
    });
    style.pixelated |= parsed.pixelated;
    style
}

pub(super) fn tint_pixmap(pix: &mut Pixmap, tint: Color) {
    let Some(rect) = Rect::from_xywh(0.0, 0.0, pix.width() as f32, pix.height() as f32) else {
        return;
    };
    let mut paint = Paint::default();
    paint.blend_mode = BlendMode::SourceIn;
    paint.set_color(tint);
    pix.fill_rect(rect, &paint, IDENTITY, None);
}

pub(super) fn premultiplied_to_straight(pix: &Pixmap) -> RgbaImage {
    let data = pix.data();
    let mut out = vec![0u8; data.len()];
    for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(4)) {
        let a = src[3] as u32;
        if a == 0 {
            continue;
        }
        for i in 0..3 {
            dst[i] = (((src[i] as u32 * 255 + a / 2) / a).min(255)) as u8;
        }
        dst[3] = src[3];
    }
    RgbaImage {
        width: pix.width(),
        height: pix.height(),
        pixels: Arc::from(out),
    }
}

pub(super) fn straight_to_pixmap(img: &RgbaImage) -> Option<Pixmap> {
    if img.width == 0 || img.height == 0 {
        return None;
    }
    let need = (img.width as usize)
        .checked_mul(img.height as usize)?
        .checked_mul(4)?;
    if img.pixels.len() < need {
        return None;
    }
    let mut pix = Pixmap::new(img.width, img.height)?;
    let data = pix.data_mut();
    for (dst, src) in data.chunks_exact_mut(4).zip(img.pixels.chunks_exact(4)) {
        let a = src[3] as u32;
        for i in 0..3 {
            dst[i] = ((src[i] as u32 * a + 127) / 255) as u8;
        }
        dst[3] = src[3];
    }
    Some(pix)
}

/// Alpha-over composite of `top` onto a copy of `base` at integer offset
/// (dx, dy). Only the alpha channel is consumed downstream (silhouette
/// shadow), so top RGB wins wherever it lands.
fn over_image(base: &RgbaImage, top: &RgbaImage, dx: i64, dy: i64) -> RgbaImage {
    let mut pixels = base.pixels.to_vec();
    let (bw, bh) = (base.width as i64, base.height as i64);
    for ty in 0..top.height as i64 {
        let by = ty + dy;
        if by < 0 || by >= bh {
            continue;
        }
        for tx in 0..top.width as i64 {
            let bx = tx + dx;
            if bx < 0 || bx >= bw {
                continue;
            }
            let ti = ((ty * top.width as i64 + tx) * 4) as usize;
            let bi = ((by * bw + bx) * 4) as usize;
            let sa = top.pixels[ti + 3] as u32;
            if sa == 0 {
                continue;
            }
            let da = pixels[bi + 3] as u32;
            pixels[bi + 3] = (sa + (da * (255 - sa) + 127) / 255) as u8;
            pixels[bi] = top.pixels[ti];
            pixels[bi + 1] = top.pixels[ti + 1];
            pixels[bi + 2] = top.pixels[ti + 2];
        }
    }
    RgbaImage {
        width: base.width,
        height: base.height,
        pixels: Arc::from(pixels),
    }
}

/// Scales blur/offsets down when the silhouette halo (blur*1.5 + |offset|,
/// device px) would exceed [MAX_HALO_PX].
fn cap_shadow(blur: f32, ox: f32, oy: f32, cs: f32) -> (f32, f32, f32) {
    let pad_x = blur * 1.5 * cs + ox.abs() * cs;
    let pad_y = blur * 1.5 * cs + oy.abs() * cs;
    let pad = pad_x.max(pad_y);
    if pad > MAX_HALO_PX && pad > 0.0 {
        let k = MAX_HALO_PX / pad;
        (blur * k, ox * k, oy * k)
    } else {
        (blur, ox, oy)
    }
}

pub(super) fn rgba8(c: Color) -> [u8; 4] {
    let byte = |v: f32| (v * 255.0).round().clamp(0.0, 255.0) as u8;
    [
        byte(c.red()),
        byte(c.green()),
        byte(c.blue()),
        byte(c.alpha()),
    ]
}

fn scale_t(sx: f32, sy: f32) -> Transform {
    Transform {
        sx,
        kx: 0.0,
        ky: 0.0,
        sy,
        tx: 0.0,
        ty: 0.0,
    }
}

fn translate_t(x: f32, y: f32) -> Transform {
    Transform {
        sx: 1.0,
        kx: 0.0,
        ky: 0.0,
        sy: 1.0,
        tx: x,
        ty: y,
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

/// Per-axis magnification of `t` (column magnitudes).
fn mags(t: Transform) -> (f32, f32) {
    (
        (t.sx * t.sx + t.ky * t.ky).sqrt(),
        (t.kx * t.kx + t.sy * t.sy).sqrt(),
    )
}

#[cfg(test)]
mod tests;

//! 512x512 physical-pixel tile grid for the card stage.
//!
//! Tiles are rasterised only over the visible ROI (plus a conservative halo
//! for stroke/shadow ink), so a 2000% zoom never allocates a whole-card
//! bitmap. tiny-skia pixmaps are premultiplied; `ImageSrc::rgba` wants
//! straight alpha, so every pixmap is demultiplied before it leaves here.

use crate::frame::straighten;
use nsh_core::{element::ImageSrc, prelude::*};
use oc_domain::geometry::{Matrix2D, multiply_matrix, scale_matrix, translation_matrix};
use oc_render::painter::viewport::ViewportRenderer;
use oc_render::scene::Proof;
use oc_workspace::ProjectResourceEnv;
use oc_workspace::export_runner::raster_bridge::RenderResources;
use tiny_skia::{Pixmap, Transform};

pub(crate) const TILE_PX: u32 = 512;
pub(crate) const HALO_MM: f64 = 4.0;
pub(crate) const DIP_PER_MM: f64 = 96.0 / 25.4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct TileRect {
    pub x_px: u32,
    pub y_px: u32,
    pub w: u32,
    pub h: u32,
    pub nearest: bool,
}

/// Which planes of a `RenderTile` to emit, in row-major tile order.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TileMode {
    Composite,
    Split,
    Pixelated,
    Drag,
}

/// Physical pixels per millimetre at `zoom` (factor) on a `dpr` display.
pub(crate) fn ppm_physical(zoom: f64, dpr: f64) -> f64 {
    zoom * DIP_PER_MM * dpr
}

fn clamp_span(start: f64, end: f64, limit: f64) -> (u32, u32) {
    let lo = start.clamp(0.0, limit.max(0.0)) as u32;
    let hi = end.clamp(0.0, limit.max(0.0)) as u32;
    (lo, hi)
}

/// Row-major 512px tiles covering the visible window expanded by the halo,
/// clipped to the card/board physical extent. `pan_x`/`pan_y` are the
/// camera pan in DIP; the visible physical origin is `-pan * dpr`.
pub(crate) fn tile_grid(
    card_w_mm: f64,
    card_h_mm: f64,
    ppm: f64,
    view_w_dip: f64,
    view_h_dip: f64,
    dpr: f64,
    pan_x: f64,
    pan_y: f64,
) -> Vec<TileRect> {
    if !ppm.is_finite() || ppm <= 0.0 || view_w_dip <= 0.0 || view_h_dip <= 0.0 {
        return Vec::new();
    }
    let card_w = (card_w_mm * ppm).ceil();
    let card_h = (card_h_mm * ppm).ceil();
    if card_w <= 0.0 || card_h <= 0.0 {
        return Vec::new();
    }
    let halo = (HALO_MM * ppm).ceil();
    let step = f64::from(TILE_PX);
    let x0 = ((-pan_x * dpr - halo) / step).floor() * step;
    let x1 = (((view_w_dip - pan_x) * dpr + halo) / step).ceil() * step;
    let y0 = ((-pan_y * dpr - halo) / step).floor() * step;
    let y1 = (((view_h_dip - pan_y) * dpr + halo) / step).ceil() * step;
    let (start_x, end_x) = clamp_span(x0, x1, card_w);
    let (mut ty, end_y) = clamp_span(y0, y1, card_h);
    let mut rects = Vec::new();
    while ty < end_y {
        let h = TILE_PX.min(end_y - ty);
        let mut tx = start_x;
        while tx < end_x {
            let w = TILE_PX.min(end_x - tx);
            rects.push(TileRect { x_px: tx, y_px: ty, w, h, nearest: false });
            tx = tx.saturating_add(TILE_PX);
        }
        ty = ty.saturating_add(TILE_PX);
    }
    rects
}

/// Wrap a premultiplied pixmap as a straight-alpha `ImageSrc` sized in DIP
/// (physical size / dpr) so it lands 1:1 inside its TSX tile wrapper.
pub(crate) fn to_image_src(pixmap: &Pixmap, dpr: f64) -> ImageSrc {
    let (w, h) = (pixmap.width(), pixmap.height());
    let straight = straighten(pixmap.data());
    let scale = if dpr.is_finite() && dpr > 0.0 { dpr as f32 } else { 1.0 };
    ImageSrc::rgba(w, h, straight).size(size(px(w as f32 / scale), px(h as f32 / scale)))
}

/// Tile-local physical transform that replays a world-millimetre drag matrix
/// `motion_mm` (canvas order) for one tile: `T(-o) S(ppm) M S(1/ppm) T(o)`
/// where `o` is the integer tile origin. This keeps pattern/dash phase exact
/// across tile seams while the active layer moves.
pub(crate) fn drag_transform(motion_mm: Matrix2D, ppm: f64, rect: &TileRect) -> Transform {
    let origin = translation_matrix(f64::from(rect.x_px), f64::from(rect.y_px));
    let un_origin = translation_matrix(-f64::from(rect.x_px), -f64::from(rect.y_px));
    let inner = multiply_matrix(scale_matrix(1.0 / ppm, 1.0 / ppm), origin);
    let moved = multiply_matrix(motion_mm, inner);
    let scaled = multiply_matrix(scale_matrix(ppm, ppm), moved);
    let m = multiply_matrix(un_origin, scaled);
    Transform { sx: m[0] as f32, kx: m[2] as f32, ky: m[1] as f32, sy: m[3] as f32, tx: m[4] as f32, ty: m[5] as f32 }
}

/// The painter's pixel-art mask is already represented in the ordered
/// composite. Split *coverage*, not z-order: painting the mask again would
/// double translucent pixels or bring them in front of intervening ink.
fn split_sampling(mut linear: Pixmap, mask: &Pixmap) -> (Pixmap, Pixmap) {
    let mut nearest = linear.clone();
    for ((lo, hi), m) in linear.pixels_mut().iter_mut().zip(nearest.pixels_mut()).zip(mask.pixels()) {
        if m.alpha() == 0 {
            *hi = tiny_skia::PremultipliedColorU8::TRANSPARENT;
        } else {
            *lo = tiny_skia::PremultipliedColorU8::TRANSPARENT;
        }
    }
    (linear, nearest)
}

/// Render card tiles for one mode. Returns the images (Split emits
/// under/active/over per plane), the tile rects in row-major order and the
/// physical pixels-per-mm. Runs entirely on a blocking thread at the call site.
#[allow(clippy::too_many_arguments)]
pub(crate) fn render_card_tiles(
    proof: &Proof,
    env: &ProjectResourceEnv,
    scope: &str,
    selected: &[String],
    zoom: f64,
    dpr: f64,
    pan_x: f64,
    pan_y: f64,
    view_w: f64,
    view_h: f64,
    mode: TileMode,
    motion_mm: Option<Matrix2D>,
) -> Result<(Vec<ImageSrc>, Vec<TileRect>, f64), String> {
    let renderer = ViewportRenderer::screen_zoom(zoom, dpr).map_err(|e| e.to_string())?.with_editor_overlays(true);
    let port = RenderResources::new(env.clone());
    let ppm = ppm_physical(zoom, dpr);
    let grid = tile_grid(proof.scene.width, proof.scene.height, ppm, view_w, view_h, dpr, pan_x, pan_y);
    let mut rects = Vec::with_capacity(grid.len());
    let mut images = Vec::new();
    let mut active = Vec::new();
    let mut over = Vec::new();
    for mut rect in grid {
        let tile = renderer
            .render_tile(proof, &port, scope, rect.x_px, rect.y_px, rect.w, rect.h, selected)
            .map_err(|e| e.to_string())?;
        let mask = &tile.pixelated;
        let has_art = mask.pixels().iter().any(|p| p.alpha() != 0);
        let mixed = has_art
            && matches!(mode, TileMode::Composite | TileMode::Split)
            && mask.pixels().iter().any(|p| p.alpha() == 0);
        rect.nearest = has_art && !mixed;
        rects.push(rect);
        if mixed {
            rects.push(TileRect { nearest: true, ..rect });
        }
        let emit = |plane: Pixmap, output: &mut Vec<ImageSrc>| {
            if mixed {
                let (linear, nearest) = split_sampling(plane, mask);
                output.push(to_image_src(&linear, dpr));
                output.push(to_image_src(&nearest, dpr));
            } else {
                output.push(to_image_src(&plane, dpr));
            }
        };
        match mode {
            TileMode::Composite => {
                let pix = tile.composite().ok_or("tile composite failed")?;
                emit(pix, &mut images);
            }
            TileMode::Drag => {
                let motion = motion_mm.unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
                let local = drag_transform(motion, ppm, &rect);
                let pix = tile.composite_with_active(local).ok_or("tile composite failed")?;
                images.push(to_image_src(&pix, dpr));
            }
            TileMode::Split => {
                emit(tile.under, &mut images);
                emit(tile.active, &mut active);
                emit(tile.over, &mut over);
            }
            TileMode::Pixelated => images.push(to_image_src(&tile.pixelated, dpr)),
        }
    }
    images.extend(active);
    images.extend(over);
    Ok((images, rects, ppm))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nearest_sampling_keeps_mixed_ink_and_alpha_exact() {
        let mut ink = Pixmap::new(2, 1).unwrap();
        ink.data_mut().copy_from_slice(&[40, 20, 15, 80, 0, 110, 0, 165]);
        let mut mask = Pixmap::new(2, 1).unwrap();
        mask.data_mut()[7] = 41;
        let (mut smooth, nearest) = split_sampling(ink.clone(), &mask);
        assert_eq!(smooth.data()[7], 0);
        assert_eq!(nearest.data()[3], 0);
        smooth.draw_pixmap(0, 0, nearest.as_ref(), &Default::default(), Transform::identity(), None);
        assert_eq!(smooth.data(), ink.data());
    }

    #[test]
    fn straighten_handles_alpha_extremes_and_midpoint() {
        assert_eq!(straighten(&[10, 20, 30, 0]), vec![0, 0, 0, 0]);
        assert_eq!(straighten(&[10, 20, 30, 255]), vec![10, 20, 30, 255]);
        // premultiplied 64/128 -> straight 128 (64*255/128 = 127.5 -> 128)
        assert_eq!(straighten(&[64, 32, 0, 128]), vec![128, 64, 0, 128]);
        assert_eq!(straighten(&[255, 255, 255, 128]), vec![255, 255, 255, 128]);
    }

    #[test]
    fn grid_clips_to_card_and_skips_offscreen() {
        // 63x88mm at 1x/dpr1: ppm ~= 3.78, card ~238x333 physical px.
        let rects = tile_grid(63.0, 88.0, ppm_physical(1.0, 1.0), 400.0, 400.0, 1.0, 0.0, 0.0);
        assert_eq!(rects.len(), 1);
        assert_eq!(rects[0].x_px, 0);
        assert_eq!(rects[0].y_px, 0);
        // Panned far away: nothing visible.
        assert!(tile_grid(63.0, 88.0, 4.0, 400.0, 400.0, 1.0, 10_000.0, 0.0).is_empty());
        // Exact 1024x1024mm2 at ppm 1 with no halo slack consumption: 2x2 tiles.
        let exact = tile_grid(1024.0, 1024.0, 1.0, 1024.0, 1024.0, 1.0, 0.0, 0.0);
        assert_eq!(exact.len(), 4);
        assert_eq!(exact[3], TileRect { x_px: 512, y_px: 512, w: 512, h: 512, nearest: false });
    }

    #[test]
    fn drag_transform_is_identity_for_identity_motion() {
        let rect = TileRect { x_px: 512, y_px: 256, w: 512, h: 512, nearest: false };
        let t = drag_transform([1.0, 0.0, 0.0, 1.0, 0.0, 0.0], 3.78, &rect);
        assert!((t.sx - 1.0).abs() < 1e-5 && (t.sy - 1.0).abs() < 1e-5);
        assert!(t.tx.abs() < 1e-3 && t.ty.abs() < 1e-3);
    }

    #[test]
    fn drag_transform_translates_by_mm_times_ppm() {
        let rect = TileRect { x_px: 512, y_px: 256, w: 512, h: 512, nearest: false };
        // +10mm in x, -5mm in y at 2ppm -> (+20, -10) physical px, any tile origin.
        let t = drag_transform([1.0, 0.0, 0.0, 1.0, 10.0, -5.0], 2.0, &rect);
        assert!((t.tx - 20.0).abs() < 1e-3, "tx={}", t.tx);
        assert!((t.ty + 10.0).abs() < 1e-3, "ty={}", t.ty);
    }
}

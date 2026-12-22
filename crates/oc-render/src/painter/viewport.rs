use super::{field, length, matrix, paint_style};
use crate::RenderResourcePort;
use crate::export::imposition::MM_PER_INCH;
use crate::scene::Proof;
use oc_domain::card::{BlockKind, CardBlock};
use std::collections::HashSet;
use tiny_skia::{
    BlendMode, Color, FillRule, Paint, Path, PathBuilder, Pixmap, PixmapPaint, Rect, Stroke,
    StrokeDash, Transform,
};

const MAX_TILE_EDGE: u32 = 8192;
const MAX_TILE_AREA: u64 = 20_000_000;
const IDENTITY: Transform = Transform {
    sx: 1.0,
    kx: 0.0,
    ky: 0.0,
    sy: 1.0,
    tx: 0.0,
    ty: 0.0,
};

/// Under/active/over preserve paint order. Pixelated is also available as a
/// nearest-sampled preview plane; do not composite it a second time.
pub struct RenderTile {
    pub under: Pixmap,
    pub active: Pixmap,
    pub over: Pixmap,
    pub pixelated: Pixmap,
    frames: Option<Pixmap>,
    ordered: Option<Pixmap>,
    pub x_px: u32,
    pub y_px: u32,
}

impl RenderTile {
    pub fn composite(&self) -> Option<Pixmap> {
        self.composite_with_active(IDENTITY)
    }

    /// Replay only the drag transform, in tile-local physical pixels.
    pub fn composite_with_active(&self, motion: Transform) -> Option<Pixmap> {
        let ordered = self.ordered.as_ref().filter(|_| motion == IDENTITY);
        let mut output = ordered.unwrap_or(&self.under).clone();
        if ordered.is_none() {
            for (layer, t) in [(&self.active, motion), (&self.over, IDENTITY)] {
                output.draw_pixmap(0, 0, layer.as_ref(), &PixmapPaint::default(), t, None);
            }
        }
        if let Some(slots) = &self.frames {
            output.draw_pixmap(
                0,
                0,
                slots.as_ref(),
                &PixmapPaint {
                    blend_mode: BlendMode::Difference,
                    ..Default::default()
                },
                IDENTITY,
                None,
            );
        }
        Some(output)
    }
}

/// Stateless proof painter. pixels_per_mm is the physical raster resolution.
pub struct ViewportRenderer {
    pixels_per_mm: f32,
    editor_overlays: bool,
    bleed_mm: f32,
    white_prefill: bool,
}

impl ViewportRenderer {
    pub fn new(dpi: f64, zoom: f64) -> Result<Self, &'static str> {
        if !dpi.is_finite() || dpi <= 0.0 || !zoom.is_finite() || !(0.1..=20.0).contains(&zoom) {
            return Err("dpi and zoom are outside the supported range");
        }
        let pixels_per_mm = (dpi / MM_PER_INCH * zoom) as f32;
        if !pixels_per_mm.is_finite() || pixels_per_mm <= 0.0 {
            return Err("invalid physical pixel scale");
        }
        Ok(Self {
            pixels_per_mm,
            editor_overlays: false,
            bleed_mm: 0.0,
            white_prefill: false,
        })
    }

    pub fn screen_zoom(zoom: f64, dpr: f64) -> Result<Self, &'static str> {
        if !dpr.is_finite() || dpr <= 0.0 {
            return Err("DPR must be positive and finite");
        }
        Self::new(96.0 * dpr, zoom)
    }

    pub fn with_editor_overlays(mut self, enabled: bool) -> Self {
        self.editor_overlays = enabled;
        self
    }

    pub(crate) fn with_bleed(mut self, mm: f32) -> Self {
        self.bleed_mm = mm;
        self
    }

    pub(crate) fn with_white_prefill(mut self, white: bool) -> Self {
        self.white_prefill = white;
        self
    }

    /// Renders any ROI. Only integer tile origin is subtracted from the global
    /// transform, preserving the exact shader and dash phase across tile edges.
    pub fn render_tile(
        &self,
        proof: &Proof,
        port: &dyn RenderResourcePort,
        scope: &str,
        x_px: u32,
        y_px: u32,
        width: u32,
        height: u32,
        selected: &[String],
    ) -> Result<RenderTile, &'static str> {
        if width == 0
            || height == 0
            || width > MAX_TILE_EDGE
            || height > MAX_TILE_EDGE
            || u64::from(width) * u64::from(height) > MAX_TILE_AREA
        {
            return Err("tile dimensions exceed render limits");
        }
        let end_x = x_px
            .checked_add(width)
            .filter(|v| *v <= 16_777_216)
            .ok_or("tile x overflow")?;
        let end_y = y_px
            .checked_add(height)
            .filter(|v| *v <= 16_777_216)
            .ok_or("tile y overflow")?;
        let new = || Pixmap::new(width, height).ok_or("tile allocation failed");
        let mut tile = RenderTile {
            under: new()?,
            active: new()?,
            over: new()?,
            pixelated: new()?,
            frames: None,
            ordered: None,
            x_px,
            y_px,
        };
        if self.white_prefill {
            tile.under.fill(Color::WHITE);
        }
        let scale = self.pixels_per_mm;
        let shift = self.bleed_mm * scale;
        let roi = Region {
            x: x_px as i32,
            y: y_px as i32,
            right: end_x as i32,
            bottom: end_y as i32,
        };
        let canvas = Region {
            x: 0,
            y: 0,
            right: (proof.scene.width as f32 * scale + 2.0 * shift).ceil() as i32,
            bottom: (proof.scene.height as f32 * scale + 2.0 * shift).ceil() as i32,
        };
        if let Some(fill) = paint_style(
            &proof.face_background,
            proof.scene.width as f32,
            proof.scene.height as f32,
        ) {
            roi.replay(
                canvas,
                |mut layer, x, y| {
                    let t = Transform::from_scale(scale, scale)
                        .post_translate(shift - x as f32, shift - y as f32);
                    if let Some(r) = Rect::from_xywh(
                        -self.bleed_mm,
                        -self.bleed_mm,
                        proof.scene.width as f32 + 2.0 * self.bleed_mm,
                        proof.scene.height as f32 + 2.0 * self.bleed_mm,
                    ) {
                        layer.fill_rect(r, &fill, t, None);
                    }
                    layer
                },
                |p, x, y| blit(&mut tile.under, p, x, y, 1.0),
            )?;
        }
        let selected: HashSet<_> = selected.iter().map(String::as_str).collect();
        let mut active = vec![false; proof.scene.nodes.len()];
        let mut seen = false;
        let mut gap = false;
        for &i in &proof.scene.paint_order {
            let node = &proof.scene.nodes[i];
            active[i] =
                selected.contains(node.id.as_str()) || node.parent_index.is_some_and(|p| active[p]);
            if active[i] && gap {
                // Selection spans interleaved z-levels; keep an exact stationary composite.
                tile.ordered = Some(tile.under.clone());
                break;
            }
            if active[i] {
                seen = true;
            } else if seen {
                gap = true;
            }
        }
        seen = false;
        for &i in &proof.scene.paint_order {
            let node = &proof.scene.nodes[i];
            let block = &proof.blocks[i];
            active[i] =
                selected.contains(node.id.as_str()) || node.parent_index.is_some_and(|p| active[p]);
            if block.kind == BlockKind::Slot
                || node.local_rect.width <= 0.0
                || node.local_rect.height <= 0.0
            {
                continue;
            }
            let target = if active[i] {
                seen = true;
                &mut tile.active
            } else if seen {
                &mut tile.over
            } else {
                &mut tile.under
            };
            let key = if block.kind == BlockKind::Text {
                "content"
            } else {
                "source"
            };
            let source_scope = proof.field_scope(i, key);
            let scope = if source_scope.is_empty() {
                scope
            } else {
                source_scope
            };
            let nearest = block.kind == BlockKind::Image
                && (field(block, "pixelated") == "true"
                    || super::image::metadata(port, scope, field(block, "source")).pixelated);
            let opacity = field(block, "opacity")
                .parse::<f32>()
                .ok()
                .filter(|v| v.is_finite())
                .unwrap_or(1.0)
                .clamp(0.0, 1.0);
            if opacity == 0.0 {
                continue;
            }
            let (w, h) = (node.local_rect.width as f32, node.local_rect.height as f32);
            let unprepared;
            let layout = if block.kind == BlockKind::Text
                && !proof.text.contains_key(&i)
                && !field(block, "content").is_empty()
            {
                unprepared = super::layout_text_block(
                    block,
                    field(block, "content"),
                    w,
                    h,
                    port,
                    scope,
                    proof.mode,
                )
                .ok();
                unprepared.as_ref()
            } else {
                proof.text.get(&i)
            };
            let bounds = ink_bounds(node, block, layout, scale, shift);
            roi.replay(
                bounds,
                |mut layer, x, y| {
                    let t = matrix(
                        node.world_matrix,
                        scale,
                        scale,
                        shift - x as f32,
                        shift - y as f32,
                    );
                    paint_box(&mut layer, t, w, h, block, false);
                    match block.kind {
                        BlockKind::Shape => super::shape::paint(&mut layer, t, w, h, block),
                        BlockKind::QrCode => super::shape::qr(&mut layer, t, w, h, block),
                        BlockKind::Image => {
                            super::image::paint(&mut layer, t, w, h, block, port, scope)
                        }
                        BlockKind::Text => {
                            if let Some(layout) = layout {
                                super::paint_text_block(
                                    &mut layer,
                                    t,
                                    layout,
                                    port,
                                    scope,
                                    field(block, "fillSource"),
                                );
                            }
                        }
                        _ => {}
                    }
                    paint_box(&mut layer, t, w, h, block, true);
                    for &clip in &proof.places[&node.id].clips {
                        let ancestor = &proof.scene.nodes[clip];
                        let t = matrix(
                            ancestor.world_matrix,
                            scale,
                            scale,
                            shift - x as f32,
                            shift - y as f32,
                        );
                        if let Some(path) = box_path(
                            ancestor.local_rect.width as f32,
                            ancestor.local_rect.height as f32,
                        ) && let Some(mut mask) =
                            tiny_skia::Mask::new(layer.width(), layer.height())
                        {
                            mask.fill_path(&path, FillRule::Winding, true, t);
                            layer.apply_mask(&mask);
                        } else {
                            layer.fill(Color::TRANSPARENT);
                        }
                    }
                    layer
                },
                |pix, x, y| {
                    blit(target, pix, x, y, opacity);
                    if nearest {
                        blit(&mut tile.pixelated, pix, x, y, opacity);
                    }
                    if let Some(exact) = &mut tile.ordered {
                        blit(exact, pix, x, y, opacity);
                    }
                },
            )?;
        }
        if self.editor_overlays
            && let Some(path) = slot_path(proof)
        {
            let mut mask = new()?;
            let b = path.bounds();
            let region = Region {
                x: (b.left() * scale + shift - 3.0).floor() as i32,
                y: (b.top() * scale + shift - 3.0).floor() as i32,
                right: (b.right() * scale + shift + 3.0).ceil() as i32,
                bottom: (b.bottom() * scale + shift + 3.0).ceil() as i32,
            };
            roi.replay(
                region,
                |mut layer, x, y| {
                    paint_slot_frames(&mut layer, &path, scale, x as f32 - shift, y as f32 - shift);
                    layer
                },
                |pix, x, y| blit(&mut mask, pix, x, y, 1.0),
            )?;
            tile.frames = Some(mask);
        }
        Ok(tile)
    }
}

fn blit(dst: &mut Pixmap, p: &Pixmap, x: i32, y: i32, opacity: f32) {
    dst.draw_pixmap(
        x,
        y,
        p.as_ref(),
        &PixmapPaint {
            opacity,
            ..Default::default()
        },
        IDENTITY,
        None,
    );
}

#[derive(Clone, Copy)]
struct Region {
    x: i32,
    y: i32,
    right: i32,
    bottom: i32,
}

impl Region {
    /// Canonical device-space guard bands keep tiny-skia's AA edge clipping
    /// independent of caller ROI. Only intersecting primitive spans are replayed.
    fn replay(
        self,
        bounds: Region,
        mut paint: impl FnMut(Pixmap, i32, i32) -> Pixmap,
        mut composite: impl FnMut(&Pixmap, i32, i32),
    ) -> Result<(), &'static str> {
        let x = self.x.max(bounds.x);
        let y = self.y.max(bounds.y);
        let right = self.right.min(bounds.right);
        let bottom = self.bottom.min(bounds.bottom);
        if x >= right || y >= bottom {
            return Ok(());
        }
        const SIDE: i32 = 512;
        const GUARD: i32 = 3;
        // Ordinary primitives get a single tight surface even across tile edges.
        // Only very large ones are partitioned; the surface never scales with zoom
        // past this bound. In particular a small object doesn't allocate 512².
        let w = bounds.right.saturating_sub(bounds.x);
        let h = bounds.bottom.saturating_sub(bounds.y);
        if w <= 1024 && h <= 1024 && w > 0 && h > 0 {
            let surface = Pixmap::new(w as u32, h as u32).ok_or("primitive allocation failed")?;
            let pix = paint(surface, bounds.x, bounds.y);
            composite(&pix, bounds.x - self.x, bounds.y - self.y);
            return Ok(());
        }
        for top in ((y / SIDE) * SIDE..bottom).step_by(SIDE as usize) {
            for left in ((x / SIDE) * SIDE..right).step_by(SIDE as usize) {
                let side = (SIDE + 2 * GUARD) as u32;
                let pix = paint(
                    Pixmap::new(side, side).ok_or("primitive allocation failed")?,
                    left - GUARD,
                    top - GUARD,
                );
                let rect =
                    tiny_skia::IntRect::from_xywh(GUARD, GUARD, SIDE as u32, SIDE as u32).unwrap();
                let core = pix.clone_rect(rect).ok_or("tile crop failed")?;
                composite(&core, left - self.x, top - self.y);
            }
        }
        Ok(())
    }
}

fn ink_bounds(
    node: &oc_domain::geometry::SceneNodeLayout,
    block: &CardBlock,
    layout: Option<&crate::text::rich::RichLayoutResult>,
    scale: f32,
    shift: f32,
) -> Region {
    let b = node.world_aabb;
    let [a, c, d, e, _, _] = node.world_matrix;
    let span = node.local_rect.width.min(node.local_rect.height) as f32;
    let len = |key| length(field(block, key), span, 0.0).abs();
    let mut halo = len("strokeWidth")
        * field(block, "strokeMiterLimit")
            .parse::<f32>()
            .unwrap_or(4.0)
            .max(1.0)
        + len("outlineWidth")
        + len("shadowBlur") * 1.5
        + len("shadowOffsetX").max(len("shadowOffsetY"));
    if let Some(l) = layout {
        halo += (l.content_width - node.local_rect.width as f32).max(0.0)
            + (l.content_height - node.local_rect.height as f32).max(0.0);
        halo += l
            .glyphs
            .iter()
            .map(|g| &g.style)
            .chain(l.atoms.iter().map(|a| &a.style))
            .map(|s| {
                s.font_size
                    + s.stroke.as_ref().map_or(0.0, |o| o.width)
                    + s.shadow.as_ref().map_or(0.0, |s| {
                        s.blur * 1.5 + s.offset_x.abs().max(s.offset_y.abs())
                    })
            })
            .fold(0.0, f32::max);
    }
    let pad = 4.0 + halo * scale * (a.abs() + d.abs()).max(c.abs() + e.abs()) as f32;
    Region {
        x: (b.x as f32 * scale + shift - pad).floor() as i32,
        y: (b.y as f32 * scale + shift - pad).floor() as i32,
        right: ((b.x + b.width) as f32 * scale + shift + pad).ceil() as i32,
        bottom: ((b.y + b.height) as f32 * scale + shift + pad).ceil() as i32,
    }
}

fn paint_box(dst: &mut Pixmap, t: Transform, w: f32, h: f32, block: &CardBlock, border: bool) {
    let span = w.min(h);
    let width = length(field(block, "borderWidth"), span, 0.0);
    if border && width <= 0.0 {
        return;
    }
    let Some(ink) = paint_style(
        field(block, if border { "borderColor" } else { "background" }),
        w,
        h,
    ) else {
        return;
    };
    let Some(path) = super::shape::box_path(w, h, length(field(block, "borderRadius"), span, 0.0))
    else {
        return;
    };
    if !border {
        dst.fill_path(&path, &ink, FillRule::Winding, t, None);
        return;
    }
    let dash = match field(block, "borderStyle") {
        "dashed" => StrokeDash::new(vec![3.0 * width, 2.0 * width], 0.0),
        "dotted" => StrokeDash::new(vec![width, width], 0.0),
        _ => None,
    };
    let Some(mut clip) = tiny_skia::Mask::new(dst.width(), dst.height()) else {
        return;
    };
    clip.fill_path(&path, FillRule::Winding, true, t);
    dst.stroke_path(
        &path,
        &ink,
        &Stroke {
            width: width * 2.0,
            dash,
            ..Default::default()
        },
        t,
        Some(&clip),
    );
}

fn slot_path(proof: &Proof) -> Option<Path> {
    let mut builder = PathBuilder::new();
    for (index, block) in proof.blocks.iter().enumerate() {
        if block.kind != BlockKind::Slot || !proof.scene.nodes[index].visible {
            continue;
        }
        let corners = proof.scene.nodes[index].obb_corners;
        builder.move_to(corners[0].x as f32, corners[0].y as f32);
        for point in &corners[1..] {
            builder.line_to(point.x as f32, point.y as f32);
        }
        builder.close();
    }
    builder.finish()
}

fn paint_slot_frames(dst: &mut Pixmap, path: &Path, scale: f32, ox: f32, oy: f32) {
    let mut paint = Paint::default();
    paint.set_color(Color::WHITE);
    // Difference is applied once to the final composite, never a transparent plane.
    let line = 1.0 / scale.max(0.01);
    let stroke = Stroke {
        width: line,
        dash: StrokeDash::new(vec![line * 4.0, line * 4.0], 0.0),
        ..Stroke::default()
    };
    let transform = Transform::from_scale(scale, scale).post_translate(-ox, -oy);
    dst.stroke_path(path, &paint, &stroke, transform, None);
}

fn box_path(w: f32, h: f32) -> Option<Path> {
    if !w.is_finite() || !h.is_finite() || w <= 0.0 || h <= 0.0 {
        return None;
    }
    let mut builder = PathBuilder::new();
    builder.push_rect(Rect::from_xywh(0.0, 0.0, w, h)?);
    builder.finish()
}

/// Fills one glyph with a continuous block-local repeat pattern; tile phase
/// remains card-global because only integer output origin is removed.
pub fn fill_path_pattern(
    dst: &mut Pixmap,
    path: &Path,
    tile: &Pixmap,
    transform: Transform,
    tile_origin_mm: (f32, f32),
    tile_size_mm: (f32, f32),
) {
    if tile_size_mm.0 <= 0.0 || tile_size_mm.1 <= 0.0 {
        return;
    }
    let shader = tiny_skia::Pattern::new(
        tile.as_ref(),
        tiny_skia::SpreadMode::Repeat,
        tiny_skia::FilterQuality::Bilinear,
        1.0,
        Transform::from_scale(
            tile_size_mm.0 / tile.width() as f32,
            tile_size_mm.1 / tile.height() as f32,
        )
        .post_translate(tile_origin_mm.0, tile_origin_mm.1),
    );
    let mut paint = Paint::default();
    paint.shader = shader;
    dst.fill_path(path, &paint, FillRule::Winding, transform, None);
}

#[cfg(test)]
#[path = "viewport/tests.rs"]
mod tests;

use super::image::{self, premultiplied_to_straight, rgba8, straight_to_pixmap};
use super::{color, field, length};
use crate::RenderResourcePort;
use crate::font::vault::FontWeight;
use crate::silhouette::{RingMaskCache, oc_ring_outline, oc_silhouette_shadow};
use crate::text::rich::{
    PositionedAtom, PositionedGlyph, ResolvedStyle, RichAtom, RichBaseStyle, RichLayoutInput,
    RichLayoutResult, RichMode, RichResolvers, ShadowPaint, layout_rich_document,
};
use oc_domain::card::CardBlock;
use read_fonts::TableProvider;
use skrifa::FontRef;
use tiny_skia::{
    Color, FillRule, LineJoin, Paint, Path, PathBuilder, Pixmap, PixmapPaint, Rect, Stroke,
    Transform,
};

pub fn layout_text_block(
    block: &CardBlock,
    content: &str,
    width: f32,
    height: f32,
    port: &dyn RenderResourcePort,
    scope: &str,
    mode: RichMode,
) -> Result<RichLayoutResult, String> {
    let font_size = length(field(block, "fontSize"), width.min(height), 3.5).max(0.1);
    let font_name = field(block, "fontFamily");
    let base_color = if field(block, "color").is_empty() {
        "#000000"
    } else {
        field(block, "color")
    };
    let mut input = RichLayoutInput::new(
        RichBaseStyle::new(font_name, font_size, base_color),
        width,
        height,
    );
    input.mode = mode;
    input.base.weight = match field(block, "fontWeight") {
        "bold" | "700" => FontWeight::Bold,
        "light" | "300" => FontWeight::Light,
        _ => FontWeight::Normal,
    };
    input.base.letter_spacing = length(field(block, "letterSpacing"), font_size, 0.0);
    input.text_align = match field(block, "textAlign") {
        "center" => crate::text::Alignment::Center,
        "end" | "right" => crate::text::Alignment::End,
        "justify" => crate::text::Alignment::Justify,
        _ => crate::text::Alignment::Start,
    };
    input.vertical_align = match field(block, "verticalAlign") {
        "center" => crate::text::Alignment::Center,
        "bottom" | "end" => crate::text::Alignment::End,
        _ => crate::text::Alignment::Start,
    };
    input.line_height =
        Some(length(field(block, "lineHeight"), font_size, font_size * 1.5).max(0.1));
    input.writing_mode = match field(block, "writingMode") {
        "vertical-rl" => crate::text::WritingMode::VerticalRl,
        "vertical-lr" => crate::text::WritingMode::VerticalLr,
        _ => crate::text::WritingMode::Horizontal,
    };
    let doc = oc_domain::markup::parse_card_markup(content).document;
    let block_id = block.id().to_owned();
    let mut resolvers = RichResolvers::new(
        |request| port.font_face(scope, request),
        |expression| port.resolve_binding(&block_id, expression),
        |icon| {
            let pic = image::asset(port, &icon_scope(icon, scope), &icon.key, None)?;
            Some(pic.width() as f32 / pic.height() as f32)
        },
        // @img uses the other specified side or 1em, not raw file pixels as mm.
        |_| None,
    );
    layout_rich_document(&doc, &input, &mut resolvers)
}

fn icon_scope(icon: &oc_domain::markup::IconNode, scope: &str) -> String {
    if matches!(icon.scope, Some(oc_domain::markup::IconScope::Host)) {
        return "project".into();
    }
    match (&icon.pkg, &icon.version) {
        (Some(pkg), Some(v)) => format!("{pkg}@{v}"),
        (Some(pkg), None) => pkg.clone(),
        _ => scope.into(),
    }
}

/// Replay a frozen layout without reshaping or consulting fonts at output DPI.
pub fn paint_text_block(
    dst: &mut Pixmap,
    transform: Transform,
    layout: &RichLayoutResult,
    port: &dyn RenderResourcePort,
    scope: &str,
    fill_tile: &str,
) {
    // Pass 1: per-style backgrounds and editor binding pills.
    for glyph in &layout.glyphs {
        if let Some(fill) = glyph.style.background_color.as_deref().and_then(color) {
            fill_box(
                dst,
                transform,
                glyph.x,
                glyph.y,
                glyph.width,
                glyph.height,
                fill,
                0.0,
            );
        }
    }
    for atom in &layout.atoms {
        if atom.pill.is_some() || atom.style.background_color.is_some() {
            if let Some(fill) = atom
                .style
                .background_color
                .as_deref()
                .and_then(color)
                .or_else(|| color("#e9e9ef"))
            {
                fill_box(
                    dst,
                    transform,
                    atom.x,
                    atom.y,
                    atom.width,
                    atom.height,
                    fill,
                    atom.pill.map_or(0.0, |p| p.radius),
                );
            }
        }
    }

    // Pass 2. A run's entire silhouette (including stroke and rules) casts one shadow.
    let mut runs = Vec::new();
    for line in &layout.lines {
        for glyphs in layout.glyphs[line.glyph_start..line.glyph_end].chunk_by(|a, b| {
            a.style == b.style
                && a.angle_rad == b.angle_rad
                && a.font.face_index == b.font.face_index
                && std::sync::Arc::ptr_eq(&a.font.bytes, &b.font.bytes)
        })
        {
            let style = &glyphs[0].style;
            let embolden = needs_synthetic_bold(&glyphs[0]).then(|| Stroke {
                width: style.font_size * 0.035,
                line_join: LineJoin::Round,
                ..Default::default()
            });
            let mut ink = PathBuilder::new();
            let mut rules = PathBuilder::new();
            for g in glyphs {
                if let Some(path) = glyph_path(g) {
                    ink.push_path(&path);
                }
                decorations(g, &mut rules);
            }
            let Some(path) = ink.finish() else {
                continue;
            };
            let rules = rules.finish();
            let stroke = style
                .stroke
                .as_ref()
                .and_then(|s| {
                    Some((
                        color(&s.color)?,
                        Stroke {
                            width: s.width * 2.0 + embolden.as_ref().map_or(0.0, |b| b.width),
                            line_join: LineJoin::Round,
                            ..Default::default()
                        },
                    ))
                })
                .filter(|(_, s)| s.width > 0.0);
            if let Some(shadow) = &style.shadow {
                let mut bounds = path.bounds();
                if let Some(ref r) = rules {
                    bounds = bounds.join(&r.bounds()).unwrap_or(bounds);
                }
                let outer = stroke.as_ref().map(|(_, s)| s).or(embolden.as_ref());
                let margin = outer.map_or(0.0, |s| s.width * 0.5);
                if let Some((mut mask, t)) = surface(bounds, margin, transform) {
                    let mut paint = Paint::default();
                    paint.set_color(Color::WHITE);
                    mask.fill_path(&path, &paint, FillRule::Winding, t, None);
                    if let Some(s) = outer {
                        mask.stroke_path(&path, &paint, s, t, None);
                    }
                    if let Some(r) = &rules {
                        mask.fill_path(r, &paint, FillRule::Winding, t, None);
                    }
                    draw_shadow(dst, transform, &mask, t, shadow);
                }
            }
            if let Some((c, s)) = stroke {
                let mut paint = Paint::default();
                paint.set_color(c);
                dst.stroke_path(&path, &paint, &s, transform, None);
            }
            runs.push((style, path, rules, embolden));
        }
    }
    let atoms: Vec<_> = layout
        .atoms
        .iter()
        .filter_map(|atom| inline_asset(dst, transform, atom, port, scope))
        .collect();

    // Pass 3. Canvas repeat uses one source pixel per local coordinate unit.
    let mut tiles = std::collections::HashMap::new();
    for (style, path, _, embolden) in &runs {
        if let Some(stroke) = embolden {
            dst.stroke_path(path, &solid(style), stroke, transform, None);
        }
        let source = style.fill_source.as_deref().unwrap_or(fill_tile);
        if !source.is_empty()
            && let Some(tile) = tiles
                .entry(source)
                .or_insert_with(|| image::asset(port, scope, source, None))
        {
            super::viewport::fill_path_pattern(
                dst,
                path,
                tile,
                transform,
                (0.0, 0.0),
                (tile.width() as f32, tile.height() as f32),
            );
        } else {
            dst.fill_path(path, &solid(style), FillRule::Winding, transform, None);
        }
    }
    for (image, position, nearest) in atoms {
        blit(dst, transform, &image, position, nearest);
    }

    // Pass 4. Draw rules last, over glyphs and inline images.
    for (style, _, rules, _) in runs {
        if let Some(path) = rules {
            dst.fill_path(&path, &solid(style), FillRule::Winding, transform, None);
        }
    }
}

fn solid(style: &ResolvedStyle) -> Paint<'static> {
    let mut paint = Paint::default();
    paint.set_color(color(&style.color).unwrap_or(Color::BLACK));
    paint
}

// The system fallback cache is coverage-based. Its resident face can be
// regular even when the shaped run requests bold. Never thicken a bold face twice.
fn needs_synthetic_bold(glyph: &PositionedGlyph) -> bool {
    if glyph.style.weight != FontWeight::Bold {
        return false;
    }
    FontRef::from_index(&glyph.font.bytes, glyph.font.face_index)
        .ok()
        .and_then(|face| face.os2().ok().map(|os2| os2.us_weight_class()))
        .is_none_or(|weight| weight < 600)
}

fn decorations(g: &PositionedGlyph, b: &mut PathBuilder) {
    let t = (g.style.font_size * 0.07).max(0.1);
    for (enabled, offset) in [
        (g.style.underline, g.descent * 0.5),
        (g.style.strikethrough, -g.ascent * 0.35),
    ] {
        if !enabled {
            continue;
        }
        let rect = if g.angle_rad != 0.0 {
            Rect::from_xywh(
                g.x + g.width * 0.5 - (g.ascent - g.descent) * 0.5 - offset,
                g.y,
                t,
                g.height,
            )
        } else {
            Rect::from_xywh(g.x, g.baseline_y + offset, g.width.max(g.advance), t)
        };
        if let Some(r) = rect {
            b.push_rect(r);
        }
    }
}

fn surface(bounds: Rect, margin: f32, world: Transform) -> Option<(Pixmap, Transform)> {
    let scale = world.sx.hypot(world.ky).max(world.kx.hypot(world.sy));
    let span = bounds.width().max(bounds.height()) + margin * 2.0;
    let s = scale.min(4094.0 / span);
    let width = ((bounds.width() + 2.0 * margin) * s).ceil() as u32;
    let height = ((bounds.height() + 2.0 * margin) * s).ceil() as u32;
    let t = Transform::from_scale(s, s).post_translate(
        1.0 - (bounds.x() - margin) * s,
        1.0 - (bounds.y() - margin) * s,
    );
    Some((
        Pixmap::new(width.checked_add(2)?, height.checked_add(2)?)?,
        t,
    ))
}

fn blit(
    dst: &mut Pixmap,
    world: Transform,
    src: &Pixmap,
    local_to_buffer: Transform,
    nearest: bool,
) {
    let Some(inv) = local_to_buffer.invert() else {
        return;
    };
    let quality = if nearest {
        tiny_skia::FilterQuality::Nearest
    } else {
        tiny_skia::FilterQuality::Bilinear
    };
    dst.draw_pixmap(
        0,
        0,
        src.as_ref(),
        &PixmapPaint {
            quality,
            ..Default::default()
        },
        world.pre_concat(inv),
        None,
    );
}

fn draw_shadow(
    dst: &mut Pixmap,
    world: Transform,
    mask: &Pixmap,
    t: Transform,
    shadow: &ShadowPaint,
) {
    let Some(c) = color(&shadow.color) else {
        return;
    };
    let blur = shadow.blur.max(0.0).min(512.0 / t.sx);
    let shifted = world.pre_translate(shadow.offset_x, shadow.offset_y);
    if blur == 0.0 {
        let mut layer = mask.clone();
        image::tint_pixmap(&mut layer, c);
        blit(dst, shifted, &layer, t, false);
        return;
    }
    let Ok(sh) = oc_silhouette_shadow(
        &premultiplied_to_straight(mask),
        blur,
        0.0,
        0.0,
        t.sx,
        t.sy,
        rgba8(c),
    ) else {
        return;
    };
    if let Some(pix) = straight_to_pixmap(&sh) {
        let pad = ((sh.width - mask.width()) / 2) as f32;
        blit(dst, shifted, &pix, t.post_translate(pad, pad), false);
    }
}

fn inline_asset(
    dst: &mut Pixmap,
    world: Transform,
    atom: &PositionedAtom,
    port: &dyn RenderResourcePort,
    scope: &str,
) -> Option<(Pixmap, Transform, bool)> {
    let (source, scope, fit, icon) = match &atom.atom {
        RichAtom::Icon(i) => (i.key.as_str(), icon_scope(i, scope), "contain", true),
        RichAtom::Image(i) => (
            i.src.as_str(),
            scope.to_owned(),
            i.fit.map_or("fill", |f| f.as_str()),
            false,
        ),
        RichAtom::Binding { .. } => return None,
    };
    let meta = image::metadata(port, &scope, source);
    let tint = meta
        .context_tint
        .unwrap_or(icon)
        .then(|| color(&atom.style.color))
        .flatten();
    let src = image::asset(port, &scope, source, tint)?;
    let rect = Rect::from_xywh(atom.x, atom.y, atom.width, atom.height)?;
    let (mut content, t) = surface(rect, 0.0, world)?;
    image::draw(&mut content, t, rect, &src, fit, meta.pixelated);
    let mut clip = tiny_skia::Mask::new(content.width(), content.height())?;
    clip.fill_path(&PathBuilder::from_rect(rect), FillRule::Winding, true, t);
    content.apply_mask(&clip);
    let mut outlined = None;
    if let Some(stroke) = &atom.style.stroke
        && stroke.width > 0.0
        && let Some(c) = color(&stroke.color)
    {
        let width = stroke.width.min(512.0 / t.sx);
        let ring = oc_ring_outline(
            &premultiplied_to_straight(&content),
            width,
            t.sx,
            t.sy,
            rgba8(c),
            &mut RingMaskCache::new(1),
        )
        .ok()?;
        let pad = ((ring.width - content.width()) / 2) as i32;
        let outline = straight_to_pixmap(&ring)?;
        outlined = Some((outline, t.post_translate(pad as f32, pad as f32), pad));
    }
    if let Some(shadow) = &atom.style.shadow {
        if let Some((outline, pos, pad)) = &outlined {
            let mut combined = outline.clone();
            combined.draw_pixmap(
                *pad,
                *pad,
                content.as_ref(),
                &PixmapPaint::default(),
                Transform::identity(),
                None,
            );
            draw_shadow(dst, world, &combined, *pos, shadow);
        } else {
            draw_shadow(dst, world, &content, t, shadow);
        }
    }
    if let Some((outline, pos, _)) = outlined {
        blit(dst, world, &outline, pos, false);
    }
    Some((content, t, meta.pixelated))
}

fn glyph_path(glyph: &crate::text::rich::PositionedGlyph) -> Option<Path> {
    let face = FontRef::from_index(&glyph.font.bytes, glyph.font.face_index).ok()?;
    let raw = crate::text::rasterize_glyph_outline(
        &face,
        glyph.glyph_id,
        glyph.style.font_size,
        Transform::identity(),
    )?;
    let angle = glyph.angle_rad;
    let (sin, cos) = angle.sin_cos();
    let cx = glyph.x + glyph.width * 0.5;
    let cy = if angle == 0.0 {
        glyph.baseline_y - (glyph.ascent - glyph.descent) * 0.5
    } else {
        glyph.y + glyph.height * 0.5
    };
    let local_cx = if angle == 0.0 {
        glyph.width
    } else {
        glyph.height
    } * 0.5;
    let local_cy = -(glyph.ascent - glyph.descent) * 0.5;
    let tx = cx - cos * local_cx + sin * local_cy + glyph.x_offset;
    let ty = cy - sin * local_cx - cos * local_cy - glyph.y_offset;
    raw.transform(Transform::from_row(cos, sin, -sin, cos, tx, ty))
}

fn fill_box(
    dst: &mut Pixmap,
    transform: Transform,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    fill: Color,
    radius: f32,
) {
    let Some(path) = super::shape::box_path(width, height, radius) else {
        return;
    };
    let Some(path) = path.transform(Transform::from_translate(x, y)) else {
        return;
    };
    let mut paint = Paint::default();
    paint.set_color(fill);
    dst.fill_path(&path, &paint, FillRule::Winding, transform, None);
}

use crate::{RgbaImage, font::FontVault};
use harfrust::{Buffer, Direction, Font as ShapeFont, ShapeOptions, ShaperFont, shape};
use skrifa::{FontRef, GlyphId, MetadataProvider, instance::Size, outline::DrawSettings};
use std::sync::Arc;
use tiny_skia::{Color, FillRule, Paint, PathBuilder, Pixmap, Transform};

const WIDTH: u32 = 960;
const HEIGHT: u32 = 640;
const GRID: &str = "天地玄黄宇宙洪荒春江花月夜风山海AaBgQyRz01234567";

struct Pen(PathBuilder);

impl skrifa::outline::OutlinePen for Pen {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.move_to(x, -y);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.line_to(x, -y);
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        self.0.quad_to(x1, -y1, x, -y);
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        self.0.cubic_to(x1, -y1, x2, -y2, x, -y);
    }
    fn close(&mut self) {
        self.0.close();
    }
}

pub fn render_specimen(
    vault: &mut FontVault,
    key: &crate::font::FontKey,
    sample: &str,
) -> Result<RgbaImage, String> {
    let bytes = vault
        .get(key)
        .ok_or_else(|| "font key is not resident in this vault".to_string())?;
    let face = FontRef::from_index(&bytes, key.face_index).map_err(|error| error.to_string())?;
    let shape_font = ShapeFont::new(bytes.to_vec(), key.face_index)
        .ok_or_else(|| "harfrust rejected font bytes".to_string())?;
    let mut pixmap = Pixmap::new(WIDTH, HEIGHT).ok_or("specimen allocation failed")?;
    pixmap.fill(Color::from_rgba8(250, 251, 255, 255));
    let mut paint = Paint::default();
    paint.set_color_rgba8(33, 37, 48, 255);
    for (index, size) in [56.0, 28.0, 14.0].into_iter().enumerate() {
        draw_text(
            &face,
            &shape_font,
            &mut pixmap,
            sample,
            size,
            20.0,
            65.0 + index as f32 * 86.0,
            &paint,
        )?;
    }
    let grid_top = 302.0;
    for row in 0..4 {
        for column in 0..8 {
            let index = row * 8 + column;
            let Some(character) = GRID.chars().nth(index) else {
                continue;
            };
            let cell_x = column as f32 * 120.0;
            let cell_y = grid_top + row as f32 * 82.0;
            let center_x = cell_x + 60.0;
            let base_y = cell_y + 57.0;
            draw_text(
                &face,
                &shape_font,
                &mut pixmap,
                &character.to_string(),
                48.0,
                center_x,
                base_y,
                &paint,
            )?;
        }
    }
    Ok(RgbaImage {
        width: WIDTH,
        height: HEIGHT,
        pixels: Arc::from(pixmap.data().to_vec()),
    })
}

/// Single-size, transparent specimen for the file viewer. Unlike the registry
/// sheet this follows the available width and keeps explicit paragraph breaks.
pub fn render_sample(
    vault: &mut FontVault,
    key: &crate::font::FontKey,
    sample: &str,
    size: f32,
    width: u32,
    dark: bool,
) -> Result<RgbaImage, String> {
    if sample.len() > 65536 || !(4.0..=512.0).contains(&size) || !(1..=8192).contains(&width) {
        return Err("Invalid font preview dimensions or sample length".into());
    }
    let bytes = vault.get(key).ok_or("Font is no longer resident")?;
    let face = FontRef::from_index(&bytes, key.face_index).map_err(|e| e.to_string())?;
    let shape_font = ShapeFont::new(bytes.to_vec(), key.face_index).ok_or("Invalid font data")?;
    let mut shaper = ShaperFont::new(&shape_font);
    shaper.set_scale((size * 64.).round() as i32);
    let mut lines = Vec::new();
    for paragraph in sample.split('\n') {
        let mut buffer = Buffer::new();
        buffer.set_direction(Direction::LeftToRight);
        buffer.push_str(paragraph);
        shape(&shaper, &mut buffer, ShapeOptions::new()).map_err(|e| format!("shape: {e:?}"))?;
        let mut start = 0;
        let mut width_so_far = 0.;
        for (glyph, position) in buffer.glyph_infos().iter().zip(buffer.glyph_positions()) {
            let advance = position.x_advance as f32 / 64.;
            let cluster = glyph.cluster as usize;
            if width_so_far + advance > width as f32
                && cluster > start
                && paragraph.is_char_boundary(cluster)
            {
                lines.push(&paragraph[start..cluster]);
                start = cluster;
                width_so_far = 0.;
            }
            width_so_far += advance;
        }
        lines.push(&paragraph[start..]);
    }
    let line_height = (size * 1.25).ceil();
    let height = (line_height * lines.len() as f32) as u32;
    if height > 16384 || width as u64 * height as u64 > 16_777_216 {
        return Err("Font preview exceeds the pixel budget".into());
    }
    let mut pixmap = Pixmap::new(width, height).ok_or("Font preview allocation failed")?;
    let mut paint = Paint::default();
    paint.set_color_rgba8(255, 255, 255, 255);
    for (i, line) in lines.into_iter().enumerate() {
        draw_text(
            &face,
            &shape_font,
            &mut pixmap,
            line,
            size,
            0.,
            size + i as f32 * line_height,
            &paint,
        )?;
    }
    let ink = if dark { [204, 204, 204] } else { [31, 36, 48] };
    // Tiny-skia gives premultiplied coverage, native RGBA takes straight color.
    for pixel in pixmap.data_mut().chunks_exact_mut(4) {
        pixel[..3].copy_from_slice(&ink);
    }
    Ok(RgbaImage {
        width,
        height,
        pixels: Arc::from(pixmap.take()),
    })
}

fn draw_text(
    face: &FontRef<'_>,
    shape_font: &ShapeFont,
    pixmap: &mut Pixmap,
    text: &str,
    size: f32,
    origin_x: f32,
    baseline: f32,
    paint: &Paint<'_>,
) -> Result<(), String> {
    let mut shaper = ShaperFont::new(shape_font);
    shaper.set_scale((size * 64.0).round() as i32);
    let mut buffer = Buffer::new();
    buffer.set_direction(Direction::LeftToRight);
    buffer.push_str(text);
    shape(&shaper, &mut buffer, ShapeOptions::new())
        .map_err(|error| format!("shape: {error:?}"))?;
    let glyphs = buffer.glyph_infos();
    let positions = buffer.glyph_positions();
    let outlines = face.outline_glyphs();
    let mut cursor = origin_x;
    for (glyph, position) in glyphs.iter().zip(positions) {
        let glyph_id = GlyphId::new(glyph.glyph_id);
        if let Some(outline) = outlines.get(glyph_id) {
            let mut pen = Pen(PathBuilder::new());
            outline
                .draw(
                    DrawSettings::unhinted(
                        Size::new(size),
                        skrifa::instance::LocationRef::default(),
                    ),
                    &mut pen,
                )
                .map_err(|error| error.to_string())?;
            if let Some(path) = pen.0.finish() {
                let transform = Transform::from_translate(
                    cursor + position.x_offset as f32 / 64.0,
                    baseline - position.y_offset as f32 / 64.0,
                );
                if let Some(path) = path.transform(transform) {
                    pixmap.fill_path(&path, paint, FillRule::Winding, Transform::identity(), None);
                }
            }
        }
        cursor += position.x_advance as f32 / 64.0;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::font::{FontVault, ScopeId, VariationAxes};
    use skrifa::string::StringId;

    #[test]
    fn same_named_system_fonts_are_byte_isolated() {
        let regular = std::fs::read("C:/Windows/Fonts/msyh.ttc");
        let bold = std::fs::read("C:/Windows/Fonts/msyhbd.ttc");
        let (Ok(regular), Ok(bold)) = (regular, bold) else {
            return;
        };
        let mut vault = FontVault::new(4);
        let regular: Arc<[u8]> = Arc::from(regular);
        let bold: Arc<[u8]> = Arc::from(bold);
        let regular_face = FontRef::from_index(&regular, 0).unwrap();
        let bold_face = FontRef::from_index(&bold, 0).unwrap();
        let regular_family = regular_face
            .localized_strings(StringId::FAMILY_NAME)
            .english_or_first()
            .unwrap()
            .to_string();
        let bold_family = bold_face
            .localized_strings(StringId::FAMILY_NAME)
            .english_or_first()
            .unwrap()
            .to_string();
        assert_eq!(regular_family, bold_family);
        assert!(regular_family.contains("Microsoft YaHei"));
        let regular_weak = Arc::downgrade(&regular);
        let bold_weak = Arc::downgrade(&bold);
        let regular_key =
            vault.insert(ScopeId("left".into()), regular, 0, VariationAxes::default());
        let bold_key = vault.insert(ScopeId("right".into()), bold, 0, VariationAxes::default());
        let sample = "OpenCard 字体预览\n虚怀若谷，持之以恒。\n一汪水载一叶舟，一叶舟载一生梦";
        let a = render_sample(&mut vault, &regular_key, sample, 48., 512, true).unwrap();
        let b = render_sample(&mut vault, &bold_key, sample, 48., 512, true).unwrap();
        assert!(a.height >= 4 * 60);
        assert_ne!(a.pixels, b.pixels);
        assert!(a.pixels.chunks_exact(4).any(|p| p[3] == 0));
        assert!(a.pixels.chunks_exact(4).any(|p| p[3] == 255));
        assert!(render_sample(&mut vault, &bold_key, sample, 48., 0, true).is_err());
        let left =
            render_specimen(&mut vault, &regular_key, "Microsoft YaHei 測試 OpenCard").unwrap();
        let right =
            render_specimen(&mut vault, &bold_key, "Microsoft YaHei 測試 OpenCard").unwrap();
        let diff = left
            .pixels
            .chunks_exact(4)
            .zip(right.pixels.chunks_exact(4))
            .filter(|(a, b)| a != b)
            .count();
        assert!(diff > 10_000, "font diff was only {diff} pixels");
        let reopened_left =
            render_specimen(&mut vault, &regular_key, "Microsoft YaHei 測試 OpenCard").unwrap();
        assert_eq!(left, reopened_left);
        let reopened_right =
            render_specimen(&mut vault, &bold_key, "Microsoft YaHei 測試 OpenCard").unwrap();
        assert_eq!(
            right, reopened_right,
            "same-name font bytes crossed after reopening the paired view"
        );
        drop(vault.remove(&regular_key));
        drop(vault.remove(&bold_key));
        assert!(regular_weak.upgrade().is_none());
        assert!(bold_weak.upgrade().is_none());
    }
}

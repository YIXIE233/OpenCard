use super::*;
use crate::text::rasterize_glyph_outline;
use tiny_skia::Transform;

fn font_bytes() -> Option<Vec<u8>> {
    std::fs::read("C:/Windows/Fonts/msyh.ttc")
        .ok()
        .or_else(|| std::fs::read("C:/Windows/Fonts/arial.ttf").ok())
}

fn input(text: &str, width: f32, height: f32) -> LayoutInput {
    LayoutInput {
        text: text.into(),
        box_width: width,
        box_height: height,
        font_size: 24.0,
        line_height: None,
        letter_spacing: 0.0,
        align: Alignment::Start,
        vertical_align: Alignment::Start,
        writing_mode: WritingMode::Horizontal,
    }
}

#[test]
fn hanging_punctuation_and_space_trimming_match_layout_rules() {
    let Some(bytes) = font_bytes() else { return };
    let mut spec = input("天地、 玄黄", 52.0, 200.0);
    spec.letter_spacing = 1.0;
    let layout = layout_text_block(&spec, &bytes, 0).unwrap();
    assert!(layout.lines.len() >= 2);
    assert!(layout.lines[0].runs.iter().any(|run| run.text == "、"));
    assert!(!layout.lines[1].runs.first().unwrap().text.starts_with(' '));
}

#[test]
fn final_letter_spacing_is_excluded_from_center_alignment() {
    let Some(bytes) = font_bytes() else { return };
    let mut spec = input("A", 100.0, 60.0);
    spec.letter_spacing = 5.0;
    spec.align = Alignment::Center;
    let layout = layout_text_block(&spec, &bytes, 0).unwrap();
    let run = &layout.runs[0];
    assert!((run.x - (100.0 - run.width) / 2.0).abs() < 0.05);
}

#[test]
fn vertical_rl_places_columns_from_right_and_rotates_latin() {
    let Some(bytes) = font_bytes() else { return };
    let mut spec = input("中A文", 160.0, 48.0);
    spec.writing_mode = WritingMode::VerticalRl;
    let layout = layout_text_block(&spec, &bytes, 0).unwrap();
    assert!(layout.lines.len() >= 2);
    assert!(layout.lines[0].x > layout.lines[1].x);
    assert!(
        layout
            .runs
            .iter()
            .any(|run| run.text == "A" && run.angle_rad > 1.5)
    );
}

#[test]
fn vertical_lr_places_columns_from_left() {
    let Some(bytes) = font_bytes() else { return };
    let mut spec = input("中A文", 160.0, 48.0);
    spec.writing_mode = WritingMode::VerticalLr;
    let layout = layout_text_block(&spec, &bytes, 0).unwrap();
    assert!(layout.lines.len() >= 2);
    assert!(layout.lines[0].x < layout.lines[1].x);
}

#[test]
fn stops_preserve_utf8_utf16_and_grapheme_boundaries() {
    let Some(bytes) = font_bytes() else { return };
    let layout = layout_text_block(&input("A😀中", 200.0, 50.0), &bytes, 0).unwrap();
    assert_eq!(layout.stops.byte_to_utf16(5), Some(3));
    assert_eq!(layout.stops.utf16_to_byte(3), Some(5));
    assert_eq!(layout.stops.grapheme_to_byte(2), Some(5));
    assert!(layout.stops.hit_test(100.0, 20.0).is_some());
}

#[test]
fn skrifa_outline_helper_returns_vector_path() {
    let Some(bytes) = font_bytes() else { return };
    let face = FontRef::from_index(&bytes, 0).unwrap();
    let glyph = face.charmap().map('A').unwrap();
    assert!(
        rasterize_glyph_outline(
            &face,
            glyph.to_u32(),
            24.0,
            Transform::from_translate(2.0, 30.0),
        )
        .is_some()
    );
}

#[test]
fn layout_uses_the_exact_font_vault_key_bytes() {
    let Some(bytes) = font_bytes() else { return };
    let mut vault = FontVault::new(2);
    let key = vault.insert(
        crate::font::ScopeId("specimen".into()),
        std::sync::Arc::from(bytes),
        0,
        crate::font::VariationAxes::default(),
    );
    let result =
        layout_text_block_in_vault(&input("OpenCard", 200.0, 50.0), &mut vault, &key).unwrap();
    assert!(!result.runs.is_empty());
}

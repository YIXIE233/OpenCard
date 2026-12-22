use super::{Affinity, Stop, Stops};
use crate::font::{FontKey, FontVault};
use harfrust::{Buffer, Direction, Font as ShapeFont, ShapeOptions, ShaperFont, shape};
use line_break::{alignment_start, break_lines, justify_after, natural_width};
use skrifa::{
    FontRef, MetadataProvider,
    instance::{LocationRef, Size},
};
use unicode_segmentation::UnicodeSegmentation;

mod line_break;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Alignment {
    Start,
    Center,
    End,
    Justify,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WritingMode {
    Horizontal,
    VerticalRl,
    VerticalLr,
}

#[derive(Clone, Debug)]
pub struct LayoutInput {
    pub text: String,
    pub box_width: f32,
    pub box_height: f32,
    pub font_size: f32,
    pub line_height: Option<f32>,
    pub letter_spacing: f32,
    pub align: Alignment,
    pub vertical_align: Alignment,
    pub writing_mode: WritingMode,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PositionedRun {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub baseline_y: f32,
    pub angle_rad: f32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PositionedLine {
    pub index: usize,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub baseline_y: f32,
    pub runs: Vec<PositionedRun>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LayoutResult {
    pub lines: Vec<PositionedLine>,
    pub runs: Vec<PositionedRun>,
    pub content_width: f32,
    pub content_height: f32,
    pub stops: Stops,
}

#[derive(Clone)]
struct Cell {
    text: String,
    byte: usize,
    utf16: usize,
    grapheme: usize,
    width: f32,
    advance: f32,
    upright: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Text,
    Space,
    Break,
}

#[derive(Clone)]
struct Unit {
    kind: Kind,
    text: String,
    cells: Vec<Cell>,
    advance: f32,
    byte_end: usize,
}

struct LogicalLine {
    units: Vec<Unit>,
    hard: bool,
}

struct FontMetrics {
    ascent: f32,
    descent: f32,
    cross: f32,
}

pub fn layout_text_block(
    input: &LayoutInput,
    bytes: &[u8],
    face_index: u32,
) -> Result<LayoutResult, String> {
    let face = FontRef::from_index(bytes, face_index).map_err(|error| error.to_string())?;
    let shape_font = ShapeFont::new(bytes.to_vec(), face_index)
        .ok_or_else(|| "harfrust rejected font bytes".to_string())?;
    let vertical = input.writing_mode != WritingMode::Horizontal;
    let limit = if vertical {
        input.box_height
    } else {
        input.box_width
    }
    .max(0.0);
    let font_size = input.font_size.max(0.1);
    let metrics = font_metrics(&face, font_size, input.line_height);
    let units = make_units(input, &shape_font, limit, vertical, font_size)?;
    let lines = break_lines(units, limit);
    let placed = if vertical {
        place_vertical(input, &lines, &metrics, font_size)
    } else {
        place_horizontal(input, &lines, &metrics)
    };
    Ok(placed)
}

pub fn layout_text_block_in_vault(
    input: &LayoutInput,
    vault: &mut FontVault,
    key: &FontKey,
) -> Result<LayoutResult, String> {
    let bytes = vault
        .get(key)
        .ok_or_else(|| "font key is not resident in this vault".to_string())?;
    layout_text_block(input, &bytes, key.face_index)
}

fn font_metrics(face: &FontRef<'_>, size: f32, requested: Option<f32>) -> FontMetrics {
    let raw = face.metrics(Size::new(size), LocationRef::default());
    let ascent = raw.ascent.max(0.0);
    let descent = (-raw.descent).max(0.0);
    let ratio = if size > 0.0 {
        requested.map(|value| value / size).unwrap_or(1.2)
    } else {
        1.2
    };
    let cross = requested
        .unwrap_or(size * 1.2)
        .max(size * ratio)
        .max(ascent + descent);
    FontMetrics {
        ascent,
        descent,
        cross,
    }
}

fn make_units(
    input: &LayoutInput,
    font: &ShapeFont,
    limit: f32,
    vertical: bool,
    size: f32,
) -> Result<Vec<Unit>, String> {
    let mut units = Vec::new();
    let mut word = Vec::new();
    let mut grapheme_index = 0;
    for (byte, grapheme) in input.text.grapheme_indices(true) {
        let utf16 = input.text[..byte].encode_utf16().count();
        if grapheme == "\n" || grapheme == "\r\n" {
            flush_word(&mut word, &mut units);
            units.push(Unit {
                kind: Kind::Break,
                text: String::new(),
                cells: Vec::new(),
                advance: 0.0,
                byte_end: byte + grapheme.len(),
            });
            grapheme_index += 1;
            continue;
        }
        let cell = make_cell(
            font,
            grapheme,
            byte,
            utf16,
            grapheme_index,
            input.letter_spacing,
            vertical,
            size,
        )?;
        grapheme_index += 1;
        if grapheme.chars().all(char::is_whitespace) {
            flush_word(&mut word, &mut units);
            let mut unit = make_unit(Kind::Space, vec![cell]);
            unit.byte_end = byte + grapheme.len();
            units.push(unit);
        } else if grapheme.chars().any(is_cjk) {
            flush_word(&mut word, &mut units);
            units.push(make_unit(Kind::Text, vec![cell]));
        } else {
            word.push(cell);
        }
    }
    flush_word(&mut word, &mut units);
    let mut split = Vec::new();
    for unit in units {
        if unit.kind == Kind::Text && unit.advance > limit && unit.cells.len() > 1 {
            split.extend(
                unit.cells
                    .into_iter()
                    .map(|cell| make_unit(Kind::Text, vec![cell])),
            );
        } else {
            split.push(unit);
        }
    }
    Ok(split)
}

fn make_cell(
    font: &ShapeFont,
    text: &str,
    byte: usize,
    utf16: usize,
    grapheme: usize,
    spacing: f32,
    vertical: bool,
    size: f32,
) -> Result<Cell, String> {
    let shaped = shape_width(font, text, size)?;
    let upright = vertical && text.chars().any(is_cjk);
    let char_count = text.chars().count() as f32;
    let advance = if upright { size } else { shaped } + spacing * char_count;
    Ok(Cell {
        text: text.to_owned(),
        byte,
        utf16,
        grapheme,
        width: shaped,
        advance,
        upright,
    })
}

fn shape_width(font: &ShapeFont, text: &str, size: f32) -> Result<f32, String> {
    let mut shaper = ShaperFont::new(font);
    shaper.set_scale((size * 64.0).round() as i32);
    let mut buffer = Buffer::new();
    buffer.set_direction(Direction::LeftToRight);
    buffer.push_str(text);
    shape(&shaper, &mut buffer, ShapeOptions::new())
        .map_err(|error| format!("shape: {error:?}"))?;
    Ok(buffer
        .glyph_positions()
        .iter()
        .map(|position| position.x_advance as f32 / 64.0)
        .sum())
}

fn flush_word(word: &mut Vec<Cell>, units: &mut Vec<Unit>) {
    if word.is_empty() {
        return;
    }
    units.push(make_unit(Kind::Text, std::mem::take(word)));
}

fn make_unit(kind: Kind, cells: Vec<Cell>) -> Unit {
    let text = cells
        .iter()
        .map(|cell| cell.text.as_str())
        .collect::<Vec<_>>()
        .join("");
    let advance = cells.iter().map(|cell| cell.advance).sum();
    let byte_end = cells
        .last()
        .map(|cell| cell.byte + cell.text.len())
        .unwrap_or_default();
    Unit {
        kind,
        text,
        cells,
        advance,
        byte_end,
    }
}

fn place_horizontal(
    input: &LayoutInput,
    lines: &[LogicalLine],
    metrics: &FontMetrics,
) -> LayoutResult {
    let mut y = match input.vertical_align {
        Alignment::Center => (input.box_height - lines.len() as f32 * metrics.cross).max(0.0) / 2.0,
        Alignment::End => (input.box_height - lines.len() as f32 * metrics.cross).max(0.0),
        Alignment::Start | Alignment::Justify => 0.0,
    };
    let mut positioned = Vec::new();
    let mut stops = Vec::new();
    let mut max_width = 0.0f32;
    for (index, line) in lines.iter().enumerate() {
        let natural = natural_width(line, input.letter_spacing);
        let extra = (input.box_width - natural).max(0.0);
        let start = alignment_start(input.align, extra);
        let after = justify_after(line, input.align, extra);
        let baseline =
            y + (metrics.cross - metrics.ascent - metrics.descent) / 2.0 + metrics.ascent;
        let mut cursor = start;
        let mut runs = Vec::new();
        for (unit_index, unit) in line.units.iter().enumerate() {
            for cell in &unit.cells {
                stops.push(stop_start(
                    cell,
                    cursor,
                    baseline,
                    index,
                    y,
                    metrics.cross,
                    false,
                ));
                if !cell.text.chars().all(char::is_whitespace) {
                    runs.push(PositionedRun {
                        text: cell.text.clone(),
                        x: cursor,
                        y: baseline - metrics.ascent,
                        width: cell.width,
                        height: metrics.ascent + metrics.descent,
                        baseline_y: baseline,
                        angle_rad: 0.0,
                    });
                }
                cursor += cell.advance;
                stops.push(stop_end(
                    cell,
                    cursor,
                    baseline,
                    index,
                    y,
                    metrics.cross,
                    false,
                ));
            }
            cursor += after[unit_index];
        }
        let trailing = if line
            .units
            .last()
            .is_some_and(|unit| unit.kind == Kind::Text)
        {
            input.letter_spacing
        } else {
            0.0
        };
        let width = (cursor - start - trailing).max(0.0);
        max_width = max_width.max(start + width);
        positioned.push(PositionedLine {
            index,
            x: start,
            y,
            width,
            height: metrics.cross,
            baseline_y: baseline,
            runs,
        });
        y += metrics.cross;
    }
    finish(
        positioned,
        max_width,
        lines.len() as f32 * metrics.cross,
        Stops::new(stops),
    )
}

fn place_vertical(
    input: &LayoutInput,
    lines: &[LogicalLine],
    metrics: &FontMetrics,
    size: f32,
) -> LayoutResult {
    let cross = metrics.cross.max(size);
    let total_width = lines.len() as f32 * cross;
    let free = (input.box_width - total_width).max(0.0);
    let shift = match input.vertical_align {
        Alignment::Center => free / 2.0,
        Alignment::End => free,
        Alignment::Start | Alignment::Justify => 0.0,
    };
    let mut positioned = Vec::new();
    let mut stops = Vec::new();
    let mut content_height = 0.0f32;
    for (index, line) in lines.iter().enumerate() {
        let col_x = if input.writing_mode == WritingMode::VerticalRl {
            input.box_width - shift - (index + 1) as f32 * cross
        } else {
            shift + index as f32 * cross
        };
        let natural = natural_width(line, input.letter_spacing);
        let extra = (input.box_height - natural).max(0.0);
        let start = alignment_start(input.align, extra);
        let after = justify_after(line, input.align, extra);
        let mut cursor = start;
        let mut runs = Vec::new();
        for (unit_index, unit) in line.units.iter().enumerate() {
            for cell in &unit.cells {
                let center_x = col_x + cross / 2.0;
                stops.push(stop_start(
                    cell, center_x, cursor, index, col_x, cross, true,
                ));
                if !cell.text.chars().all(char::is_whitespace) {
                    if cell.upright {
                        runs.push(PositionedRun {
                            text: cell.text.clone(),
                            x: col_x + (cross - size) / 2.0,
                            y: cursor,
                            width: size,
                            height: size,
                            baseline_y: cursor
                                + (size - metrics.ascent - metrics.descent) / 2.0
                                + metrics.ascent,
                            angle_rad: 0.0,
                        });
                    } else {
                        runs.push(PositionedRun {
                            text: cell.text.clone(),
                            x: col_x,
                            y: cursor,
                            width: cross,
                            height: cell.advance,
                            baseline_y: cursor
                                + cell.advance / 2.0
                                + (metrics.ascent - metrics.descent) / 2.0,
                            angle_rad: std::f32::consts::FRAC_PI_2,
                        });
                    }
                }
                cursor += cell.advance;
                stops.push(stop_end(cell, center_x, cursor, index, col_x, cross, true));
            }
            cursor += after[unit_index];
        }
        let trailing = if line
            .units
            .last()
            .is_some_and(|unit| unit.kind == Kind::Text)
        {
            input.letter_spacing
        } else {
            0.0
        };
        let length = (cursor - start - trailing).max(0.0);
        content_height = content_height.max(start + length);
        positioned.push(PositionedLine {
            index,
            x: col_x,
            y: start,
            width: cross,
            height: length,
            baseline_y: col_x + cross / 2.0,
            runs,
        });
    }
    finish(positioned, total_width, content_height, Stops::new(stops))
}

fn stop_start(
    cell: &Cell,
    x: f32,
    y: f32,
    line: usize,
    cross_start: f32,
    cross_extent: f32,
    vertical: bool,
) -> Stop {
    Stop {
        byte: cell.byte,
        utf16: cell.utf16,
        grapheme: cell.grapheme,
        x,
        y,
        line,
        affinity: Affinity::Downstream,
        cross_start,
        cross_extent,
        vertical,
    }
}

fn stop_end(
    cell: &Cell,
    x: f32,
    y: f32,
    line: usize,
    cross_start: f32,
    cross_extent: f32,
    vertical: bool,
) -> Stop {
    Stop {
        byte: cell.byte + cell.text.len(),
        utf16: cell.utf16 + cell.text.encode_utf16().count(),
        grapheme: cell.grapheme + 1,
        x,
        y,
        line,
        affinity: Affinity::Upstream,
        cross_start,
        cross_extent,
        vertical,
    }
}

fn finish(lines: Vec<PositionedLine>, width: f32, height: f32, stops: Stops) -> LayoutResult {
    let runs = lines
        .iter()
        .flat_map(|line| line.runs.iter().cloned())
        .collect();
    LayoutResult {
        lines,
        runs,
        content_width: width,
        content_height: height,
        stops,
    }
}

fn is_cjk(character: char) -> bool {
    matches!(character as u32, 0x2e80..=0x9fff | 0xf900..=0xfaff | 0x20000..=0x3134f)
}

#[cfg(test)]
#[path = "layout_tests.rs"]
mod tests;

use super::flow::{Unit, UnitKind};
use super::layout::PreparedLine;
use super::shaping::Cell;
use super::types::{
    Logical, PositionedAtom, PositionedGlyph, RichLayoutInput, RichLayoutResult, RichLine,
};
use crate::text::{Affinity, Alignment, Stop, Stops, WritingMode};
use unicode_segmentation::UnicodeSegmentation;

// A shaped ligature still has one editable boundary per original grapheme.
fn cell_stops(
    stops: &mut Vec<Stop>,
    cell: &Cell,
    x: f32,
    y: f32,
    line: usize,
    cross: f32,
    extent: f32,
    vertical: bool,
) {
    let count = cell
        .log_end
        .grapheme
        .saturating_sub(cell.log_start.grapheme)
        .max(1);
    let rtl = cell
        .text
        .chars()
        .next()
        .is_some_and(super::style::is_rtl_strong);
    let point = |index: usize| {
        let fraction = index as f32 / count as f32;
        let offset = cell.advance * if rtl { 1.0 - fraction } else { fraction };
        if vertical {
            (x, y + offset)
        } else {
            (x + offset, y)
        }
    };
    let mut start = cell.log_start;
    for (i, grapheme) in cell.text.graphemes(true).enumerate() {
        let end = Logical {
            byte: start.byte + grapheme.len(),
            utf16: start.utf16 + grapheme.encode_utf16().count(),
            grapheme: start.grapheme + 1,
        };
        let ((x0, y0), (x1, y1)) = (point(i), point(i + 1));
        push_stop_pair(
            stops, start, end, x0, y0, x1, y1, line, cross, extent, vertical,
        );
        start = end;
    }
}

fn push_stop_pair(
    stops: &mut Vec<Stop>,
    start: Logical,
    end: Logical,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    line: usize,
    cross_start: f32,
    cross_extent: f32,
    vertical: bool,
) {
    stops.push(Stop {
        byte: start.byte,
        utf16: start.utf16,
        grapheme: start.grapheme,
        x: x0,
        y: y0,
        line,
        affinity: Affinity::Downstream,
        cross_start,
        cross_extent,
        vertical,
    });
    stops.push(Stop {
        byte: end.byte,
        utf16: end.utf16,
        grapheme: end.grapheme,
        x: x1,
        y: y1,
        line,
        affinity: Affinity::Upstream,
        cross_start,
        cross_extent,
        vertical,
    });
}

fn make_glyph(
    cell: &Cell,
    unit: &Unit,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    baseline_y: f32,
    angle_rad: f32,
) -> PositionedGlyph {
    PositionedGlyph {
        glyph_id: cell.glyph_id,
        cluster_text: cell.text.clone(),
        x,
        y,
        width,
        height,
        baseline_y,
        angle_rad,
        advance: cell.advance,
        x_offset: cell.x_offset,
        y_offset: cell.y_offset,
        ascent: cell.ascent,
        descent: cell.descent,
        font: cell.face.clone(),
        style: (*unit.style).clone(),
        source: unit.source.clone(),
        cluster_byte: cell.log_start.byte,
        cluster_utf16: cell.log_start.utf16,
        cluster_grapheme: cell.log_start.grapheme,
        cluster_end_byte: cell.log_end.byte,
        cluster_end_utf16: cell.log_end.utf16,
        cluster_end_grapheme: cell.log_end.grapheme,
    }
}

fn make_atom(unit: &Unit, x: f32, y: f32, baseline_y: f32, angle_rad: f32) -> PositionedAtom {
    PositionedAtom {
        atom: unit.atom.clone().expect("atom unit has an atom"),
        x,
        y,
        width: unit.obj_w,
        height: unit.obj_h,
        baseline_y,
        angle_rad,
        style: (*unit.style).clone(),
        pill: unit.pill,
    }
}

fn place_horizontal(lines: Vec<PreparedLine>, input: &RichLayoutInput) -> RichLayoutResult {
    let content_height: f32 = lines.iter().map(|l| l.cross).sum();
    let free = (input.box_height - content_height).max(0.0);
    let mut y = match input.vertical_align {
        Alignment::Center => free / 2.0,
        Alignment::End => free,
        _ => 0.0,
    };
    let mut out_lines: Vec<RichLine> = Vec::new();
    let mut glyphs: Vec<PositionedGlyph> = Vec::new();
    let mut atoms: Vec<PositionedAtom> = Vec::new();
    let mut stops: Vec<Stop> = Vec::new();
    let mut content_width = 0.0f32;
    for (index, line) in lines.iter().enumerate() {
        let baseline = y + (line.cross - (line.ascent + line.descent)) / 2.0 + line.ascent;
        for &(p, along) in &line.trimmed {
            push_stop_pair(
                &mut stops, p, p, along, baseline, along, baseline, index, y, line.cross, false,
            );
        }
        let glyph_start = glyphs.len();
        let atom_start = atoms.len();
        for (unit, offset) in &line.items {
            match unit.kind {
                UnitKind::Text | UnitKind::Space | UnitKind::Binding => {
                    let mut rel = unit.pill.map(|p| p.padding_x).unwrap_or(0.0);
                    for cell in &unit.cells {
                        let cx = offset + rel;
                        if unit.emit_stops && unit.kind != UnitKind::Binding {
                            cell_stops(&mut stops, cell, cx, baseline, index, y, line.cross, false);
                        }
                        if !cell.space {
                            glyphs.push(make_glyph(
                                cell,
                                unit,
                                cx,
                                baseline - cell.ascent,
                                cell.advance,
                                cell.ascent + cell.descent,
                                baseline,
                                0.0,
                            ));
                        }
                        rel += cell.advance;
                    }
                    if unit.kind == UnitKind::Binding {
                        atoms.push(make_atom(
                            unit,
                            *offset,
                            baseline - unit.ascent,
                            baseline,
                            0.0,
                        ));
                        if unit.emit_stops {
                            push_stop_pair(
                                &mut stops,
                                unit.log_start,
                                unit.log_end,
                                *offset,
                                baseline,
                                offset + unit.advance,
                                baseline,
                                index,
                                y,
                                line.cross,
                                false,
                            );
                        }
                    }
                }
                UnitKind::Icon | UnitKind::Image => {
                    atoms.push(make_atom(
                        unit,
                        *offset,
                        baseline - unit.ascent,
                        baseline,
                        0.0,
                    ));
                    if unit.emit_stops {
                        push_stop_pair(
                            &mut stops,
                            unit.log_start,
                            unit.log_end,
                            *offset,
                            baseline,
                            offset + unit.advance,
                            baseline,
                            index,
                            y,
                            line.cross,
                            false,
                        );
                    }
                }
                UnitKind::Break => {}
            }
        }
        content_width = content_width.max(line.start + line.length);
        out_lines.push(RichLine {
            index,
            x: line.start,
            y,
            width: line.length,
            height: line.cross,
            baseline_y: baseline,
            paragraph_index: line.paragraph_index,
            glyph_start,
            glyph_end: glyphs.len(),
            atom_start,
            atom_end: atoms.len(),
        });
        y += line.cross;
    }
    RichLayoutResult {
        lines: out_lines,
        glyphs,
        atoms,
        content_width,
        content_height,
        stops: Stops::new(stops),
    }
}

fn place_vertical(lines: Vec<PreparedLine>, input: &RichLayoutInput) -> RichLayoutResult {
    let content_width: f32 = lines.iter().map(|l| l.cross).sum();
    let free = (input.box_width - content_width).max(0.0);
    let shift = match input.vertical_align {
        Alignment::Center => free / 2.0,
        Alignment::End => free,
        _ => 0.0,
    };
    let mut consumed = 0.0f32;
    let mut out_lines: Vec<RichLine> = Vec::new();
    let mut glyphs: Vec<PositionedGlyph> = Vec::new();
    let mut atoms: Vec<PositionedAtom> = Vec::new();
    let mut stops: Vec<Stop> = Vec::new();
    let mut content_height = 0.0f32;
    for (index, line) in lines.iter().enumerate() {
        let col_x = if input.writing_mode == WritingMode::VerticalRl {
            input.box_width - shift - consumed - line.cross
        } else {
            shift + consumed
        };
        consumed += line.cross;
        let centre = col_x + line.cross / 2.0;
        for &(p, along) in &line.trimmed {
            push_stop_pair(
                &mut stops, p, p, centre, along, centre, along, index, col_x, line.cross, true,
            );
        }
        let glyph_start = glyphs.len();
        let atom_start = atoms.len();
        for (unit, offset) in &line.items {
            match unit.kind {
                UnitKind::Binding => {
                    let pill_x = col_x + (line.cross - unit.obj_w) / 2.0;
                    let baseline = offset + unit.ascent;
                    atoms.push(make_atom(unit, pill_x, *offset, baseline, 0.0));
                    if unit.emit_stops {
                        push_stop_pair(
                            &mut stops,
                            unit.log_start,
                            unit.log_end,
                            centre,
                            *offset,
                            centre,
                            offset + unit.advance,
                            index,
                            col_x,
                            line.cross,
                            true,
                        );
                    }
                    let pad = unit.pill.map(|p| p.padding_x).unwrap_or(0.0);
                    let mut rel = pad;
                    for cell in &unit.cells {
                        if !cell.space {
                            glyphs.push(make_glyph(
                                cell,
                                unit,
                                pill_x + rel,
                                baseline - cell.ascent,
                                cell.advance,
                                cell.ascent + cell.descent,
                                baseline,
                                0.0,
                            ));
                        }
                        rel += cell.advance;
                    }
                }
                UnitKind::Text | UnitKind::Space => {
                    let mut rel = 0.0f32;
                    for cell in &unit.cells {
                        let along = offset + rel;
                        if unit.emit_stops {
                            cell_stops(
                                &mut stops, cell, centre, along, index, col_x, line.cross, true,
                            );
                        }
                        if !cell.space {
                            let (x, y, w, h, baseline, angle) = if unit.rotated {
                                (
                                    col_x,
                                    along,
                                    line.cross,
                                    cell.advance,
                                    along
                                        + (line.cross - (cell.ascent + cell.descent)) / 2.0
                                        + cell.ascent,
                                    std::f32::consts::FRAC_PI_2,
                                )
                            } else {
                                (
                                    col_x + (line.cross - cell.shaped_width) / 2.0,
                                    along,
                                    cell.shaped_width,
                                    cell.advance,
                                    along
                                        + (cell.advance - (cell.ascent + cell.descent)) / 2.0
                                        + cell.ascent,
                                    0.0,
                                )
                            };
                            glyphs.push(make_glyph(cell, unit, x, y, w, h, baseline, angle));
                        }
                        rel += cell.advance;
                    }
                }
                UnitKind::Icon | UnitKind::Image => {
                    let x = col_x + (line.cross - unit.obj_w) / 2.0;
                    atoms.push(make_atom(unit, x, *offset, centre, 0.0));
                    if unit.emit_stops {
                        push_stop_pair(
                            &mut stops,
                            unit.log_start,
                            unit.log_end,
                            centre,
                            *offset,
                            centre,
                            offset + unit.advance,
                            index,
                            col_x,
                            line.cross,
                            true,
                        );
                    }
                }
                UnitKind::Break => {}
            }
        }
        content_height = content_height.max(line.start + line.length);
        out_lines.push(RichLine {
            index,
            x: col_x,
            y: line.start,
            width: line.cross,
            height: line.length,
            baseline_y: centre,
            paragraph_index: line.paragraph_index,
            glyph_start,
            glyph_end: glyphs.len(),
            atom_start,
            atom_end: atoms.len(),
        });
    }
    RichLayoutResult {
        lines: out_lines,
        glyphs,
        atoms,
        content_width,
        content_height,
        stops: Stops::new(stops),
    }
}

pub(super) fn place_lines(lines: Vec<PreparedLine>, input: &RichLayoutInput) -> RichLayoutResult {
    if input.writing_mode == WritingMode::Horizontal {
        place_horizontal(lines, input)
    } else {
        place_vertical(lines, input)
    }
}

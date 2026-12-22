use super::flow::{FlowItem, Unit, UnitKind, collect, flow_units, units_for_run};
use super::shaping::Ctx;
use super::types::{GlyphSource, ListMarkerSpec, Logical, ResolvedStyle, advance_logical};
use crate::text::Alignment;
use oc_domain::markup::{Block, Document, Paragraph};
use std::rc::Rc;

const NO_LINE_START: &str = "，。、；：！？）】」』》〉”’·…—～";

struct RawLine {
    units: Vec<Unit>,
    hard: bool,
    leading: Vec<Logical>,
    trailing: Vec<Logical>,
}

fn push_raw_line(
    lines: &mut Vec<RawLine>,
    current: &mut Vec<Unit>,
    hard: bool,
    leading: &mut Vec<Logical>,
) {
    let mut trailing = Vec::new();
    while current.last().is_some_and(|u| u.kind == UnitKind::Space) {
        let space = current.pop().unwrap();
        trailing.extend([space.log_start, space.log_end]);
    }
    lines.push(RawLine {
        units: std::mem::take(current),
        hard,
        leading: std::mem::take(leading),
        trailing,
    });
}

fn break_lines(units: Vec<Unit>, limit: f32, mut cursor: Logical) -> Vec<RawLine> {
    let mut lines: Vec<RawLine> = Vec::new();
    let mut current: Vec<Unit> = Vec::new();
    let mut width = 0.0f32;
    let mut leading = Vec::new();
    for unit in units {
        if unit.kind != UnitKind::Break && unit.log_end.byte > cursor.byte {
            cursor = unit.log_end;
        }
        match unit.kind {
            UnitKind::Break => {
                if current.is_empty() {
                    leading.push(cursor);
                }
                push_raw_line(&mut lines, &mut current, true, &mut leading);
                advance_logical(
                    &mut cursor,
                    Logical {
                        byte: 1,
                        utf16: 1,
                        grapheme: 1,
                    },
                );
                width = 0.0;
            }
            UnitKind::Space => {
                if !current.is_empty() {
                    width += unit.advance;
                    current.push(unit);
                } else {
                    leading.extend([unit.log_start, unit.log_end]);
                }
            }
            _ => {
                let hanging = unit
                    .head
                    .chars()
                    .next()
                    .is_some_and(|c| NO_LINE_START.contains(c));
                if !current.is_empty() && width + unit.advance > limit + 1e-6 && !hanging {
                    push_raw_line(&mut lines, &mut current, false, &mut leading);
                    width = 0.0;
                }
                width += unit.advance;
                current.push(unit);
            }
        }
    }
    if current.is_empty() {
        leading.push(cursor);
    }
    push_raw_line(&mut lines, &mut current, true, &mut leading);
    lines
}

pub(super) struct PreparedLine {
    pub(super) items: Vec<(Unit, f32)>,
    pub(super) start: f32,
    pub(super) length: f32,
    pub(super) ascent: f32,
    pub(super) descent: f32,
    pub(super) cross: f32,
    pub(super) paragraph_index: usize,
    pub(super) trimmed: Vec<(Logical, f32)>,
}

fn doc_alignment(align: Option<oc_domain::markup::Alignment>) -> Option<Alignment> {
    use oc_domain::markup::Alignment as DocAlignment;
    align.map(|a| match a {
        DocAlignment::Start => Alignment::Start,
        DocAlignment::Center => Alignment::Center,
        DocAlignment::End => Alignment::End,
        DocAlignment::Justify => Alignment::Justify,
    })
}

pub(super) fn empty_metrics(ctx: &mut Ctx<'_, '_, '_>, base: &ResolvedStyle) -> (f32, f32) {
    let fallback = (base.font_size * 0.8, base.font_size * 0.2);
    match ctx.face_for(base, "M") {
        Ok(face) => ctx.metrics(&face, base.font_size).unwrap_or(fallback),
        Err(_) => fallback,
    }
}

fn marker_units(
    ctx: &mut Ctx<'_, '_, '_>,
    spec: ListMarkerSpec,
    logical: &Logical,
) -> Result<Vec<Unit>, String> {
    let text = if spec.ordered {
        format!("{}.", spec.number)
    } else {
        "•".to_owned()
    };
    let style = Rc::new(ctx.input.base.resolved());
    let source = GlyphSource::Marker {
        ordered: spec.ordered,
        number: spec.number,
    };
    let mut tmp = *logical;
    units_for_run(ctx, &text, &style, &source, &mut tmp, f32::INFINITY, false)
}

pub(super) fn prepare_paragraph(
    ctx: &mut Ctx<'_, '_, '_>,
    para: &Paragraph,
    indent: f32,
    marker: Option<&ListMarkerSpec>,
    logical: &mut Logical,
    paragraph_index: usize,
    empty: (f32, f32),
) -> Result<Vec<PreparedLine>, String> {
    let base = Rc::new(ctx.input.base.resolved());
    let mut flows: Vec<FlowItem> = Vec::new();
    collect(ctx, &para.children, &base, &mut flows);
    let available = (ctx.limit - indent).max(0.0);
    let initial = *logical;
    let units = flow_units(ctx, flows, logical, available)?;
    let marker = match marker {
        Some(spec) => marker_units(ctx, *spec, logical)?,
        None => Vec::new(),
    };
    let align = doc_alignment(para.align).unwrap_or(ctx.input.text_align);
    let base_fs = ctx.input.base.font_size;
    let line_ratio = if base_fs > 0.0 {
        ctx.input.line_cross_base() / base_fs
    } else {
        1.2
    };
    let vertical = ctx.vertical;
    let cross_base = ctx.input.line_cross_base();
    let mut prepared: Vec<PreparedLine> = Vec::new();
    for (index, raw) in break_lines(units, available, initial)
        .into_iter()
        .enumerate()
    {
        let trailing = raw
            .units
            .last()
            .filter(|u| u.kind == UnitKind::Text)
            .map(|u| u.style.letter_spacing)
            .unwrap_or(0.0);
        let natural: f32 = raw.units.iter().map(|u| u.advance).sum::<f32>() - trailing;
        let extra = (available - natural).max(0.0);
        let mut after = vec![0.0f32; raw.units.len()];
        if align == Alignment::Justify && !raw.hard && extra > 0.0 && raw.units.len() > 1 {
            let spaces: Vec<usize> = raw
                .units
                .iter()
                .enumerate()
                .filter_map(|(i, u)| {
                    (u.kind == UnitKind::Space && i + 1 < raw.units.len()).then_some(i)
                })
                .collect();
            let targets: Vec<usize> = if spaces.is_empty() {
                (0..raw.units.len() - 1).collect()
            } else {
                spaces
            };
            for i in &targets {
                after[*i] = extra / targets.len() as f32;
            }
        }
        let start = indent
            + match align {
                Alignment::Center => extra / 2.0,
                Alignment::End => extra,
                _ => 0.0,
            };
        let mut items: Vec<(Unit, f32)> = Vec::with_capacity(raw.units.len());
        let mut cursor = start;
        for (unit, gap) in raw.units.into_iter().zip(after.iter()) {
            let advance = unit.advance;
            items.push((unit, cursor));
            cursor += advance + *gap;
        }
        let length = (cursor - start - trailing).max(0.0);
        if index == 0 && !marker.is_empty() {
            let marker_advance: f32 = marker.iter().map(|u| u.advance).sum();
            let mut at = (indent - marker_advance - base_fs * 0.25).max(0.0);
            let mut head: Vec<(Unit, f32)> = Vec::new();
            for unit in marker.iter().cloned() {
                head.push((unit.clone(), at));
                at += unit.advance;
            }
            head.extend(items);
            items = head;
        }
        let mut ascent = 0.0f32;
        let mut descent = 0.0f32;
        let mut growth = 0.0f32;
        for (unit, _) in &items {
            ascent = ascent.max(unit.ascent);
            descent = descent.max(unit.descent);
            growth = growth.max(match unit.kind {
                UnitKind::Icon | UnitKind::Image | UnitKind::Binding => {
                    if vertical {
                        unit.obj_w
                    } else {
                        unit.ascent + unit.descent
                    }
                }
                UnitKind::Text | UnitKind::Space => {
                    let fs_cross = unit.style.font_size * line_ratio;
                    if vertical {
                        fs_cross.max(if unit.rotated {
                            unit.ascent + unit.descent
                        } else {
                            unit.obj_w
                        })
                    } else {
                        fs_cross.max(unit.ascent + unit.descent)
                    }
                }
                UnitKind::Break => 0.0,
            });
        }
        let (ascent, descent) = if items.is_empty() {
            empty
        } else {
            (ascent, descent)
        };
        let cross = if vertical || items.is_empty() {
            cross_base.max(growth)
        } else {
            cross_base.max(growth).max(ascent + descent)
        };
        prepared.push(PreparedLine {
            trimmed: raw
                .leading
                .into_iter()
                .map(|p| (p, start))
                .chain(raw.trailing.into_iter().map(|p| (p, cursor)))
                .collect(),
            items,
            start,
            length,
            ascent,
            descent,
            cross,
            paragraph_index,
        });
    }
    Ok(prepared)
}

pub(super) fn document_lines(
    ctx: &mut Ctx<'_, '_, '_>,
    doc: &Document,
    logical: &mut Logical,
) -> Result<Vec<PreparedLine>, String> {
    let base = ctx.input.base.resolved();
    let empty = empty_metrics(ctx, &base);
    let base_fs = ctx.input.base.font_size;
    let mut lines: Vec<PreparedLine> = Vec::new();
    let mut paragraph_index = 0usize;
    let mut first = true;
    let mut prep = |ctx: &mut Ctx<'_, '_, '_>,
                    para: &Paragraph,
                    indent: f32,
                    marker: Option<ListMarkerSpec>,
                    lines: &mut Vec<PreparedLine>|
     -> Result<(), String> {
        if !first {
            advance_logical(
                logical,
                Logical {
                    byte: 1,
                    utf16: 1,
                    grapheme: 1,
                },
            );
        }
        first = false;
        lines.extend(prepare_paragraph(
            ctx,
            para,
            indent,
            marker.as_ref(),
            logical,
            paragraph_index,
            empty,
        )?);
        paragraph_index += 1;
        Ok(())
    };
    for block in &doc.blocks {
        match block {
            Block::Paragraph(para) => prep(ctx, para, 0.0, None, &mut lines)?,
            Block::List { ordered, items } => {
                let indent = base_fs * if *ordered { 2.0 } else { 1.5 };
                for (item_index, item) in items.iter().enumerate() {
                    let empty_para = Paragraph {
                        align: None,
                        children: Vec::new(),
                    };
                    let paras: &[Paragraph] = if item.is_empty() {
                        std::slice::from_ref(&empty_para)
                    } else {
                        item
                    };
                    for (para_index, para) in paras.iter().enumerate() {
                        let marker = (para_index == 0).then_some(ListMarkerSpec {
                            ordered: *ordered,
                            number: item_index + 1,
                        });
                        prep(ctx, para, indent, marker, &mut lines)?;
                    }
                }
            }
        }
    }
    Ok(lines)
}

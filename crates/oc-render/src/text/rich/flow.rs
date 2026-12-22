use super::shaping::{Cell, CellOrBreak, Ctx, cells_for_run};
use super::style::{apply_span, binding_literal, is_cjk, resolve_len};
use super::types::{
    ATOM_CHAR_LEN, GlyphSource, Logical, PillMetrics, ResolvedStyle, RichAtom, RichMode,
    advance_logical,
};
use oc_domain::markup::{IconNode, ImageAlign, ImageNode, Inline};
use std::rc::Rc;

pub(super) enum FlowItem {
    Run {
        text: String,
        style: Rc<ResolvedStyle>,
        source: GlyphSource,
    },
    Binding {
        expression: String,
        style: Rc<ResolvedStyle>,
    },
    Break {
        style: Rc<ResolvedStyle>,
    },
    Icon {
        node: IconNode,
        style: Rc<ResolvedStyle>,
    },
    Image {
        node: ImageNode,
        style: Rc<ResolvedStyle>,
    },
}

pub(super) fn collect(
    ctx: &mut Ctx<'_, '_, '_>,
    nodes: &[Inline],
    style: &Rc<ResolvedStyle>,
    out: &mut Vec<FlowItem>,
) {
    for node in nodes {
        match node {
            Inline::Text { value } => out.push(FlowItem::Run {
                text: value.clone(),
                style: style.clone(),
                source: GlyphSource::Text,
            }),
            Inline::Binding { expression } => match ctx.input.mode {
                RichMode::Editor => out.push(FlowItem::Binding {
                    expression: expression.clone(),
                    style: style.clone(),
                }),
                RichMode::Print => {
                    let text = (ctx.res.binding)(expression)
                        .unwrap_or_else(|| binding_literal(expression));
                    out.push(FlowItem::Run {
                        text,
                        style: style.clone(),
                        source: GlyphSource::Binding {
                            expression: expression.clone(),
                        },
                    });
                }
            },
            Inline::Break => out.push(FlowItem::Break {
                style: style.clone(),
            }),
            Inline::Icon(node) => out.push(FlowItem::Icon {
                node: node.clone(),
                style: style.clone(),
            }),
            Inline::Image(node) => out.push(FlowItem::Image {
                node: node.clone(),
                style: style.clone(),
            }),
            Inline::Span {
                style: spec,
                children,
            } => {
                let child = Rc::new(apply_span(style, spec, ctx.input.base.font_size));
                collect(ctx, children, &child, out);
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum UnitKind {
    Text,
    Space,
    Break,
    Icon,
    Image,
    Binding,
}

#[derive(Clone)]
pub(super) struct Unit {
    pub(super) kind: UnitKind,
    pub(super) cells: Vec<Cell>,
    pub(super) advance: f32,
    pub(super) ascent: f32,
    pub(super) descent: f32,
    pub(super) obj_w: f32,
    pub(super) obj_h: f32,
    pub(super) style: Rc<ResolvedStyle>,
    pub(super) source: GlyphSource,
    pub(super) atom: Option<RichAtom>,
    pub(super) pill: Option<PillMetrics>,
    pub(super) emit_stops: bool,
    pub(super) log_start: Logical,
    pub(super) log_end: Logical,
    pub(super) head: String,
    pub(super) rotated: bool,
}

fn make_text_unit(
    kind: UnitKind,
    cells: Vec<Cell>,
    style: &Rc<ResolvedStyle>,
    source: &GlyphSource,
    emit_stops: bool,
    vertical: bool,
) -> Unit {
    let advance: f32 = cells.iter().map(|c| c.advance).sum();
    let shaped: f32 = cells.iter().map(|c| c.shaped_width).sum();
    let ascent = cells.iter().map(|c| c.ascent).fold(0.0f32, f32::max);
    let descent = cells.iter().map(|c| c.descent).fold(0.0f32, f32::max);
    let log_start = cells.first().map(|c| c.log_start).unwrap_or_default();
    let log_end = cells.last().map(|c| c.log_end).unwrap_or_default();
    let first = cells
        .first()
        .and_then(|c| c.text.chars().next())
        .unwrap_or('\0');
    Unit {
        kind,
        cells,
        advance,
        ascent,
        descent,
        obj_w: shaped,
        obj_h: ascent + descent,
        style: style.clone(),
        source: source.clone(),
        atom: None,
        pill: None,
        emit_stops,
        log_start,
        log_end,
        head: first.to_string(),
        rotated: vertical && kind == UnitKind::Text && !is_cjk(first),
    }
}

fn flush_word(
    word: &mut Vec<Cell>,
    units: &mut Vec<Unit>,
    style: &Rc<ResolvedStyle>,
    source: &GlyphSource,
    emit_stops: bool,
    vertical: bool,
    limit: f32,
) {
    if word.is_empty() {
        return;
    }
    let cells = std::mem::take(word);
    let advance: f32 = cells.iter().map(|c| c.advance).sum();
    if advance > limit && cells.len() > 1 {
        for cell in cells {
            units.push(make_text_unit(
                UnitKind::Text,
                vec![cell],
                style,
                source,
                emit_stops,
                vertical,
            ));
        }
    } else {
        units.push(make_text_unit(
            UnitKind::Text,
            cells,
            style,
            source,
            emit_stops,
            vertical,
        ));
    }
}

pub(super) fn units_for_run(
    ctx: &mut Ctx<'_, '_, '_>,
    text: &str,
    style: &Rc<ResolvedStyle>,
    source: &GlyphSource,
    logical: &mut Logical,
    limit: f32,
    emit_stops: bool,
) -> Result<Vec<Unit>, String> {
    let items = cells_for_run(ctx, text, style, logical)?;
    let mut units: Vec<Unit> = Vec::new();
    let mut word: Vec<Cell> = Vec::new();
    for item in items {
        match item {
            CellOrBreak::Break => {
                flush_word(
                    &mut word,
                    &mut units,
                    style,
                    source,
                    emit_stops,
                    ctx.vertical,
                    limit,
                );
                units.push(Unit {
                    kind: UnitKind::Break,
                    cells: Vec::new(),
                    advance: 0.0,
                    ascent: 0.0,
                    descent: 0.0,
                    obj_w: 0.0,
                    obj_h: 0.0,
                    style: style.clone(),
                    source: source.clone(),
                    atom: None,
                    pill: None,
                    emit_stops: false,
                    log_start: Logical::default(),
                    log_end: Logical::default(),
                    head: String::new(),
                    rotated: false,
                });
            }
            CellOrBreak::Cell(cell) if cell.space => {
                flush_word(
                    &mut word,
                    &mut units,
                    style,
                    source,
                    emit_stops,
                    ctx.vertical,
                    limit,
                );
                units.push(make_text_unit(
                    UnitKind::Space,
                    vec![cell],
                    style,
                    source,
                    emit_stops,
                    ctx.vertical,
                ));
            }
            CellOrBreak::Cell(cell) if cell.text.chars().next().is_some_and(is_cjk) => {
                flush_word(
                    &mut word,
                    &mut units,
                    style,
                    source,
                    emit_stops,
                    ctx.vertical,
                    limit,
                );
                units.push(make_text_unit(
                    UnitKind::Text,
                    vec![cell],
                    style,
                    source,
                    emit_stops,
                    ctx.vertical,
                ));
            }
            CellOrBreak::Cell(cell) => word.push(cell),
        }
    }
    flush_word(
        &mut word,
        &mut units,
        style,
        source,
        emit_stops,
        ctx.vertical,
        limit,
    );
    Ok(units)
}

fn atom_unit(
    kind: UnitKind,
    advance: f32,
    ascent: f32,
    descent: f32,
    obj_w: f32,
    obj_h: f32,
    style: &Rc<ResolvedStyle>,
    atom: RichAtom,
    log_start: Logical,
    log_end: Logical,
) -> Unit {
    Unit {
        kind,
        cells: Vec::new(),
        advance,
        ascent,
        descent,
        obj_w,
        obj_h,
        style: style.clone(),
        source: GlyphSource::Text,
        atom: Some(atom),
        pill: None,
        emit_stops: true,
        log_start,
        log_end,
        head: String::new(),
        rotated: false,
    }
}

fn icon_unit(
    ctx: &mut Ctx<'_, '_, '_>,
    node: &IconNode,
    style: &Rc<ResolvedStyle>,
    log_start: Logical,
    log_end: Logical,
) -> Unit {
    let fs = style.font_size;
    let size = node
        .size
        .as_deref()
        .and_then(|v| resolve_len(v, fs, fs, ctx.input.base.font_size))
        .unwrap_or(fs)
        .max(0.0);
    let aspect = (ctx.res.icon_aspect)(node)
        .filter(|a| *a > 0.0)
        .unwrap_or(1.0);
    let obj_h = size;
    let obj_w = obj_h * aspect;
    atom_unit(
        UnitKind::Icon,
        if ctx.vertical { obj_h } else { obj_w },
        obj_h * 0.85,
        obj_h * 0.15,
        obj_w,
        obj_h,
        style,
        RichAtom::Icon(node.clone()),
        log_start,
        log_end,
    )
}

fn image_unit(
    ctx: &mut Ctx<'_, '_, '_>,
    node: &ImageNode,
    style: &Rc<ResolvedStyle>,
    log_start: Logical,
    log_end: Logical,
) -> Unit {
    let fs = style.font_size;
    let mut w = node
        .width
        .as_deref()
        .and_then(|v| resolve_len(v, fs, ctx.input.box_width, ctx.input.base.font_size));
    let mut h = node
        .height
        .as_deref()
        .and_then(|v| resolve_len(v, fs, ctx.input.box_height, ctx.input.base.font_size));
    if w.is_none() || h.is_none() {
        if let Some((nw, nh)) = (ctx.res.image_size)(node) {
            if nw > 0.0 && nh > 0.0 {
                match (w, h) {
                    (None, None) => {
                        w = Some(nw);
                        h = Some(nh);
                    }
                    (Some(wv), None) => h = Some(wv * nh / nw),
                    (None, Some(hv)) => w = Some(hv * nw / nh),
                    _ => {}
                }
            }
        }
    }
    let obj_w = w.or(h).unwrap_or(fs).max(0.0);
    let obj_h = h.or(w).unwrap_or(fs).max(0.0);
    let ascent = match node.align {
        Some(ImageAlign::Center) => obj_h / 2.0 + fs * 0.3,
        Some(ImageAlign::Start) => obj_h.min(fs * 0.8),
        _ => obj_h,
    };
    atom_unit(
        UnitKind::Image,
        if ctx.vertical { obj_h } else { obj_w },
        ascent,
        (obj_h - ascent).max(0.0),
        obj_w,
        obj_h,
        style,
        RichAtom::Image(node.clone()),
        log_start,
        log_end,
    )
}

/// Editor binding pill: one logical atom unit; its glyphs report that unit.
fn pill_unit(
    ctx: &mut Ctx<'_, '_, '_>,
    expression: &str,
    style: &Rc<ResolvedStyle>,
    logical: &mut Logical,
) -> Result<Unit, String> {
    let label = binding_literal(expression);
    let mut tmp = *logical;
    let source = GlyphSource::Binding {
        expression: expression.to_owned(),
    };
    let parts = units_for_run(ctx, &label, style, &source, &mut tmp, f32::INFINITY, false)?;
    let log_start = *logical;
    advance_logical(logical, ATOM_CHAR_LEN);
    let log_end = *logical;
    let mut cells: Vec<Cell> = Vec::new();
    for part in parts {
        for mut cell in part.cells {
            cell.log_start = log_start;
            cell.log_end = log_end;
            cells.push(cell);
        }
    }
    let fs = style.font_size;
    let pad_x = fs * 0.35;
    let pad_y = fs * 0.12;
    let text_w: f32 = cells.iter().map(|c| c.advance).sum();
    let ascent = cells.iter().map(|c| c.ascent).fold(0.0f32, f32::max);
    let descent = cells.iter().map(|c| c.descent).fold(0.0f32, f32::max);
    let pill_w = text_w + pad_x * 2.0;
    let pill_h = ascent + descent + pad_y * 2.0;
    let mut unit = make_text_unit(UnitKind::Binding, cells, style, &source, true, false);
    unit.advance = if ctx.vertical { pill_h } else { pill_w };
    unit.ascent = ascent + pad_y;
    unit.descent = descent + pad_y;
    unit.obj_w = pill_w;
    unit.obj_h = pill_h;
    unit.atom = Some(RichAtom::Binding {
        expression: expression.to_owned(),
    });
    unit.pill = Some(PillMetrics {
        padding_x: pad_x,
        padding_y: pad_y,
        radius: pill_h / 2.0,
    });
    unit.log_start = log_start;
    unit.log_end = log_end;
    unit.rotated = false;
    Ok(unit)
}

pub(super) fn flow_units(
    ctx: &mut Ctx<'_, '_, '_>,
    flows: Vec<FlowItem>,
    logical: &mut Logical,
    limit: f32,
) -> Result<Vec<Unit>, String> {
    let mut units: Vec<Unit> = Vec::new();
    for flow in flows {
        match flow {
            FlowItem::Run {
                text,
                style,
                source,
            } => {
                units.extend(units_for_run(
                    ctx, &text, &style, &source, logical, limit, true,
                )?);
            }
            FlowItem::Binding { expression, style } => {
                units.push(pill_unit(ctx, &expression, &style, logical)?);
            }
            FlowItem::Break { style } => {
                advance_logical(
                    logical,
                    Logical {
                        byte: 1,
                        utf16: 1,
                        grapheme: 1,
                    },
                );
                units.push(Unit {
                    kind: UnitKind::Break,
                    cells: Vec::new(),
                    advance: 0.0,
                    ascent: 0.0,
                    descent: 0.0,
                    obj_w: 0.0,
                    obj_h: 0.0,
                    style,
                    source: GlyphSource::Text,
                    atom: None,
                    pill: None,
                    emit_stops: false,
                    log_start: Logical::default(),
                    log_end: Logical::default(),
                    head: String::new(),
                    rotated: false,
                });
            }
            FlowItem::Icon { node, style } => {
                let start = *logical;
                advance_logical(logical, ATOM_CHAR_LEN);
                units.push(icon_unit(ctx, &node, &style, start, *logical));
            }
            FlowItem::Image { node, style } => {
                let start = *logical;
                advance_logical(logical, ATOM_CHAR_LEN);
                units.push(image_unit(ctx, &node, &style, start, *logical));
            }
        }
    }
    Ok(units)
}

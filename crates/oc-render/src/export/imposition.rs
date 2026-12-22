//! PDF imposition: lay cards out on paper sheets (mm geometry only), then
//! compose one sheet onto a white pixmap. Port of the web exporter's
//! `exportImposition.ts` + `composeExportPage.ts`; JPEG/PDF encoding
//! stays with the caller. `entry_index` keys the card images map.

use oc_domain::project::{
    ExportPaper, ExportPaperSize, PaperDuplex, PaperOrientation, PaperPlacement,
};
use std::collections::HashMap;
use std::fmt;
use tiny_skia::{Color, Paint, PathBuilder, Pixmap, Stroke, Transform};

pub const CROP_MARK_LENGTH_MM: f64 = 3.0;
pub const CROP_MARK_OFFSET_MM: f64 = 1.0;
pub const CROP_MARK_WIDTH_MM: f64 = 0.09;
pub const MM_PER_INCH: f64 = 25.4;
const EPSILON: f64 = 1e-6;

/// Portrait (width_mm, height_mm) for the seven built-in paper sizes.
pub const PAPER_SIZES_MM: [(ExportPaperSize, f64, f64); 7] = [
    (ExportPaperSize::A3, 297.0, 420.0),
    (ExportPaperSize::A4, 210.0, 297.0),
    (ExportPaperSize::A5, 148.0, 210.0),
    (ExportPaperSize::B5, 176.0, 250.0),
    (ExportPaperSize::Letter, 215.9, 279.4),
    (ExportPaperSize::Legal, 215.9, 355.6),
    (ExportPaperSize::Tabloid, 279.4, 431.8),
];

/// Card including bleed; `key` is the caller's entry index.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SheetCard {
    pub key: usize,
    pub width_mm: f64,
    pub height_mm: f64,
    pub bleed_mm: f64,
}

impl SheetCard {
    pub const fn new(key: usize, width_mm: f64, height_mm: f64) -> Self {
        Self {
            key,
            width_mm,
            height_mm,
            bleed_mm: 0.0,
        }
    }

    pub const fn with_bleed(key: usize, width_mm: f64, height_mm: f64, bleed_mm: f64) -> Self {
        Self {
            key,
            width_mm,
            height_mm,
            bleed_mm,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placement {
    pub entry_index: usize,
    pub x_mm: f64,
    pub y_mm: f64,
    pub width_mm: f64,
    pub height_mm: f64,
    pub bleed_mm: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CropMark {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SheetPage {
    pub width_mm: f64,
    pub height_mm: f64,
    pub placements: Vec<Placement>,
    pub crop_marks: Vec<CropMark>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ImpositionError {
    PaperTooSmall,
    BacksLengthMismatch { fronts: usize, backs: usize },
    InvalidCard { key: usize },
}

impl fmt::Display for ImpositionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::PaperTooSmall => f.write_str("card grid does not fit the paper"),
            Self::BacksLengthMismatch { fronts, backs } => {
                write!(f, "backs {backs} != fronts {fronts}")
            }
            Self::InvalidCard { key } => write!(f, "invalid card dimensions for key {key}"),
        }
    }
}

impl std::error::Error for ImpositionError {}

/// Resolved sheet (width_mm, height_mm) after orientation.
pub fn resolve_paper_sheet(paper: &ExportPaper) -> (f64, f64) {
    let (width, height) = paper
        .size
        .dimensions_mm()
        .unwrap_or((paper.width, paper.height));
    if paper.orientation == PaperOrientation::Landscape {
        (height, width)
    } else {
        (width, height)
    }
}

/// How many `cell_mm` cells fit into `available_mm` with `gap_mm` between them.
pub fn fit_count(available_mm: f64, cell_mm: f64, gap_mm: f64) -> u32 {
    if !(available_mm > 0.0 && cell_mm > 0.0 && gap_mm >= 0.0) {
        return 0;
    }
    let count = ((available_mm + gap_mm + EPSILON) / (cell_mm + gap_mm)).floor();
    if count.is_finite() && count > 0.0 {
        count.min(u32::MAX as f64) as u32
    } else {
        0
    }
}

struct Grid {
    columns: u32,
    cell_width_mm: f64,
    cell_height_mm: f64,
    gap_x_mm: f64,
    gap_y_mm: f64,
    left_mm: f64,
    top_mm: f64,
}

/// Group same-size cards (first-seen order, each group starts a new page)
/// and impose them. `backs`, when given, pairs 1:1 with `fronts` and
/// produces alternating front/back pages.
pub fn impose_cards(
    paper: &ExportPaper,
    fronts: &[SheetCard],
    backs: Option<&[SheetCard]>,
) -> Result<Vec<SheetPage>, ImpositionError> {
    if let Some(backs) = backs {
        if backs.len() != fronts.len() {
            return Err(ImpositionError::BacksLengthMismatch {
                fronts: fronts.len(),
                backs: backs.len(),
            });
        }
    }
    for card in fronts.iter().chain(backs.unwrap_or(&[])) {
        let valid = card.width_mm.is_finite()
            && card.height_mm.is_finite()
            && card.width_mm > 0.0
            && card.height_mm > 0.0
            && card.bleed_mm.is_finite()
            && card.bleed_mm >= 0.0;
        if !valid {
            return Err(ImpositionError::InvalidCard { key: card.key });
        }
    }
    #[derive(PartialEq)]
    struct Group<'a> {
        key: (f64, f64, Option<(f64, f64)>),
        fronts: Vec<&'a SheetCard>,
        backs: Vec<&'a SheetCard>,
    }
    let mut groups: Vec<Group<'_>> = Vec::new();
    for (index, front) in fronts.iter().enumerate() {
        let back = backs.and_then(|backs| backs.get(index));
        let key = (
            front.width_mm,
            front.height_mm,
            back.map(|b| (b.width_mm, b.height_mm)),
        );
        let group = match groups.iter_mut().find(|group| group.key == key) {
            Some(group) => group,
            None => {
                groups.push(Group {
                    key,
                    fronts: Vec::new(),
                    backs: Vec::new(),
                });
                groups.last_mut().expect("just pushed")
            }
        };
        group.fronts.push(front);
        if let Some(back) = back {
            group.backs.push(back);
        }
    }
    let mut pages = Vec::new();
    for group in &groups {
        let backs = backs.map(|_| group.backs.as_slice());
        pages.extend(impose_same_size(paper, &group.fronts, backs)?);
    }
    Ok(pages)
}

fn impose_same_size(
    paper: &ExportPaper,
    fronts: &[&SheetCard],
    backs: Option<&[&SheetCard]>,
) -> Result<Vec<SheetPage>, ImpositionError> {
    let sheet = resolve_paper_sheet(paper);
    let all = fronts
        .iter()
        .copied()
        .chain(backs.unwrap_or(&[]).iter().copied());
    let cell_width_mm = all.clone().map(|card| card.width_mm).fold(0.0, f64::max);
    let cell_height_mm = all.map(|card| card.height_mm).fold(0.0, f64::max);
    let content_width_mm = sheet.0 - paper.margin_left - paper.margin_right;
    let content_height_mm = sheet.1 - paper.margin_top - paper.margin_bottom;
    let distributed = paper.placement == PaperPlacement::Distribute;
    let fixed_gap_x_mm = if distributed { 0.0 } else { paper.gap_x };
    let fixed_gap_y_mm = if distributed { 0.0 } else { paper.gap_y };
    let pick = |manual: u32, auto: u32| if manual > 0 { manual } else { auto };
    let columns = pick(
        paper.columns,
        fit_count(content_width_mm, cell_width_mm, fixed_gap_x_mm),
    );
    let rows = pick(
        paper.rows,
        fit_count(content_height_mm, cell_height_mm, fixed_gap_y_mm),
    );
    let one_less = |count: u32| count.saturating_sub(1) as f64;
    let grid_width_mm = columns as f64 * cell_width_mm + one_less(columns) * fixed_gap_x_mm;
    let grid_height_mm = rows as f64 * cell_height_mm + one_less(rows) * fixed_gap_y_mm;
    if columns < 1
        || rows < 1
        || grid_width_mm > content_width_mm + EPSILON
        || grid_height_mm > content_height_mm + EPSILON
    {
        return Err(ImpositionError::PaperTooSmall);
    }
    // A single row/column has no gap to spread, so it stays centered.
    let gap_x_mm = if distributed && columns > 1 {
        (content_width_mm - columns as f64 * cell_width_mm) / (columns - 1) as f64
    } else {
        fixed_gap_x_mm
    };
    let gap_y_mm = if distributed && rows > 1 {
        (content_height_mm - rows as f64 * cell_height_mm) / (rows - 1) as f64
    } else {
        fixed_gap_y_mm
    };
    let anchored = paper.placement == PaperPlacement::TopLeft;
    let offset = |anchored: bool, content: f64, cells: f64, last_gap: f64| {
        if anchored {
            0.0
        } else {
            (content - (cells + last_gap)) / 2.0
        }
    };
    let grid = Grid {
        columns,
        cell_width_mm,
        cell_height_mm,
        gap_x_mm,
        gap_y_mm,
        left_mm: paper.margin_left
            + offset(
                anchored,
                content_width_mm,
                columns as f64 * cell_width_mm,
                one_less(columns) * gap_x_mm,
            ),
        top_mm: paper.margin_top
            + offset(
                anchored,
                content_height_mm,
                rows as f64 * cell_height_mm,
                one_less(rows) * gap_y_mm,
            ),
    };
    let per_page = (columns as usize)
        .checked_mul(rows as usize)
        .ok_or(ImpositionError::PaperTooSmall)?;
    let mut pages = Vec::new();
    let mut start = 0;
    while start < fronts.len() {
        let end = (start + per_page).min(fronts.len());
        pages.push(layout_page(paper, sheet, &grid, &fronts[start..end], false));
        if let Some(backs) = backs {
            pages.push(layout_page(paper, sheet, &grid, &backs[start..end], true));
        }
        start = end;
    }
    Ok(pages)
}

fn layout_page(
    paper: &ExportPaper,
    sheet: (f64, f64),
    grid: &Grid,
    batch: &[&SheetCard],
    is_back: bool,
) -> SheetPage {
    let placements: Vec<Placement> = batch
        .iter()
        .enumerate()
        .map(|(index, card)| {
            let column = (index as u32 % grid.columns) as f64;
            let row = (index as u32 / grid.columns) as f64;
            let cell_x = grid.left_mm + column * (grid.cell_width_mm + grid.gap_x_mm);
            let cell_y = grid.top_mm + row * (grid.cell_height_mm + grid.gap_y_mm);
            // Backs mirror the whole sheet: long-edge flips X, short-edge flips Y.
            let long = is_back && paper.duplex == PaperDuplex::LongEdge;
            let short = is_back && paper.duplex == PaperDuplex::ShortEdge;
            let placed_x = if long {
                sheet.0 - cell_x - grid.cell_width_mm
            } else {
                cell_x
            };
            let placed_y = if short {
                sheet.1 - cell_y - grid.cell_height_mm
            } else {
                cell_y
            };
            Placement {
                entry_index: card.key,
                x_mm: placed_x + (grid.cell_width_mm - card.width_mm) / 2.0,
                y_mm: placed_y + (grid.cell_height_mm - card.height_mm) / 2.0,
                width_mm: card.width_mm,
                height_mm: card.height_mm,
                bleed_mm: card.bleed_mm,
            }
        })
        .collect();
    let crop_marks = if paper.crop_marks {
        placements
            .iter()
            .flat_map(crop_marks_for)
            .filter(|mark| !placements.iter().any(|card| overlaps_card(mark, card)))
            .collect()
    } else {
        Vec::new()
    };
    SheetPage {
        width_mm: sheet.0,
        height_mm: sheet.1,
        placements,
        crop_marks,
    }
}

fn crop_marks_for(card: &Placement) -> [CropMark; 8] {
    let right = card.x_mm + card.width_mm;
    let bottom = card.y_mm + card.height_mm;
    let near = CROP_MARK_OFFSET_MM;
    let far = CROP_MARK_OFFSET_MM + CROP_MARK_LENGTH_MM;
    // Marks sit outside the bleed, aligned to the trim (finished) lines.
    let trim_left = card.x_mm + card.bleed_mm;
    let trim_right = right - card.bleed_mm;
    let trim_top = card.y_mm + card.bleed_mm;
    let trim_bottom = bottom - card.bleed_mm;
    let vertical = |x: f64, y1: f64, y2: f64| CropMark {
        x1: x,
        y1,
        x2: x,
        y2,
    };
    let horizontal = |x1: f64, x2: f64, y: f64| CropMark {
        x1,
        y1: y,
        x2,
        y2: y,
    };
    [
        vertical(trim_left, card.y_mm - far, card.y_mm - near),
        vertical(trim_right, card.y_mm - far, card.y_mm - near),
        vertical(trim_left, bottom + near, bottom + far),
        vertical(trim_right, bottom + near, bottom + far),
        horizontal(card.x_mm - far, card.x_mm - near, trim_top),
        horizontal(card.x_mm - far, card.x_mm - near, trim_bottom),
        horizontal(right + near, right + far, trim_top),
        horizontal(right + near, right + far, trim_bottom),
    ]
}

fn overlaps_card(mark: &CropMark, card: &Placement) -> bool {
    mark.x1.max(mark.x2) > card.x_mm
        && mark.x1.min(mark.x2) < card.x_mm + card.width_mm
        && mark.y1.max(mark.y2) > card.y_mm
        && mark.y1.min(mark.y2) < card.y_mm + card.height_mm
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ComposeError {
    InvalidDpi,
    PixmapAllocationFailed,
}

impl fmt::Display for ComposeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidDpi => f.write_str("dpi must be positive and finite"),
            Self::PixmapAllocationFailed => f.write_str("failed to allocate export page pixmap"),
        }
    }
}

impl std::error::Error for ComposeError {}

/// Pixel size of `page` at `dpi`, each axis at least 1.
pub fn page_pixel_size(page: &SheetPage, dpi: f64) -> Result<(u32, u32), ComposeError> {
    if !dpi.is_finite() || dpi <= 0.0 {
        return Err(ComposeError::InvalidDpi);
    }
    let scale = dpi / MM_PER_INCH;
    let to_px = |mm: f64| {
        let px = (mm * scale).round();
        if !px.is_finite() || px < 1.0 {
            1
        } else if px > u32::MAX as f64 {
            u32::MAX
        } else {
            px as u32
        }
    };
    Ok((to_px(page.width_mm), to_px(page.height_mm)))
}

/// White sheet, card pixmaps scaled into their placements (missing entries
/// are skipped), then crop marks stroked on top. Caller encodes the result.
pub fn compose_export_page(
    page: &SheetPage,
    images: &HashMap<usize, Pixmap>,
    dpi: f64,
) -> Result<Pixmap, ComposeError> {
    let (width, height) = page_pixel_size(page, dpi)?;
    let scale = dpi / MM_PER_INCH;
    let mut pixmap = Pixmap::new(width, height).ok_or(ComposeError::PixmapAllocationFailed)?;
    pixmap.fill(Color::from_rgba8(255, 255, 255, 255));
    for placement in &page.placements {
        let Some(source) = images.get(&placement.entry_index) else {
            continue;
        };
        let dest_w = (placement.width_mm * scale).round() as i64;
        let dest_h = (placement.height_mm * scale).round() as i64;
        if dest_w <= 0 || dest_h <= 0 {
            continue;
        }
        draw_card_scaled(
            &mut pixmap,
            source,
            (placement.x_mm * scale).round() as i64,
            (placement.y_mm * scale).round() as i64,
            dest_w,
            dest_h,
        );
    }
    if !page.crop_marks.is_empty() {
        let mut builder = PathBuilder::new();
        for mark in &page.crop_marks {
            builder.move_to((mark.x1 * scale) as f32, (mark.y1 * scale) as f32);
            builder.line_to((mark.x2 * scale) as f32, (mark.y2 * scale) as f32);
        }
        if let Some(path) = builder.finish() {
            let mut paint = Paint::default();
            paint.set_color_rgba8(0, 0, 0, 255);
            let mut stroke = Stroke::default();
            stroke.width = (CROP_MARK_WIDTH_MM * scale).max(1.0) as f32;
            pixmap.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
        }
    }
    Ok(pixmap)
}

/// Bilinear, premultiplied source-over blit of `source` into the dest rect,
/// clipped to the destination pixmap.
fn draw_card_scaled(dst: &mut Pixmap, src: &Pixmap, dx: i64, dy: i64, dw: i64, dh: i64) {
    let src_w = src.width() as i64;
    let src_h = src.height() as i64;
    let dst_w = dst.width() as i64;
    let dst_h = dst.height() as i64;
    let (x0, y0) = (dx.max(0), dy.max(0));
    let (x1, y1) = ((dx + dw).min(dst_w), (dy + dh).min(dst_h));
    if src_w <= 0 || src_h <= 0 || x1 <= x0 || y1 <= y0 {
        return;
    }
    let src_data = src.data();
    let dst_data = dst.data_mut();
    let step_x = src_w as f32 / dw as f32;
    let step_y = src_h as f32 / dh as f32;
    for py in y0..y1 {
        let sy = ((py - dy) as f32).mul_add(step_y, 0.5) - 0.5;
        for px in x0..x1 {
            let sx = ((px - dx) as f32).mul_add(step_x, 0.5) - 0.5;
            let src_px = sample_bilinear(src_data, src_w as u32, src_h as u32, sx, sy);
            if src_px[3] <= 0.0 {
                continue;
            }
            let idx = ((py * dst_w + px) * 4) as usize;
            let inv = 1.0 - src_px[3] / 255.0;
            for channel in 0..4 {
                let i = idx + channel;
                dst_data[i] = (src_px[channel] + dst_data[i] as f32 * inv)
                    .round()
                    .clamp(0.0, 255.0) as u8;
            }
        }
    }
}

fn sample_bilinear(data: &[u8], width: u32, height: u32, x: f32, y: f32) -> [f32; 4] {
    let x = x.clamp(0.0, (width - 1) as f32);
    let y = y.clamp(0.0, (height - 1) as f32);
    let x0 = x.floor() as u32;
    let y0 = y.floor() as u32;
    let (x1, y1) = ((x0 + 1).min(width - 1), (y0 + 1).min(height - 1));
    let (fx, fy) = (x - x0 as f32, y - y0 as f32);
    let px = |xx: u32, yy: u32| {
        let i = ((yy * width + xx) * 4) as usize;
        [
            data[i] as f32,
            data[i + 1] as f32,
            data[i + 2] as f32,
            data[i + 3] as f32,
        ]
    };
    let (top_left, top_right, bottom_left, bottom_right) =
        (px(x0, y0), px(x1, y0), px(x0, y1), px(x1, y1));
    std::array::from_fn(|channel| {
        let top = top_left[channel] + (top_right[channel] - top_left[channel]) * fx;
        let bottom = bottom_left[channel] + (bottom_right[channel] - bottom_left[channel]) * fx;
        top + (bottom - top) * fy
    })
}

#[cfg(test)]
#[path = "imposition/tests.rs"]
mod tests;

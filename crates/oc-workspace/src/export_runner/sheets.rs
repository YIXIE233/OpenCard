use super::{ExportPlanEntry, ExportPlanError};
use oc_domain::project::*;
use std::{
    collections::BTreeMap,
    io::{self, Seek, Write},
};

#[derive(Clone, Debug)]
pub struct Placement {
    pub entry: usize,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug)]
pub struct Sheet {
    pub width: f64,
    pub height: f64,
    pub placements: Vec<Placement>,
    pub crop_marks: Vec<[f64; 4]>,
    pub watermark: Option<ExportWatermark>,
    pub regions: [Option<ExportRegion>; 9],
}

impl Sheet {
    pub fn crop_line_width_px(dpi: f64) -> f64 {
        (0.09 * dpi / 25.4).max(1.)
    }
}

fn marks(p: &Placement, b: f64) -> Vec<[f64; 4]> {
    let (x, y, r, d) = (p.x, p.y, p.x + p.width, p.y + p.height);
    let mut out = Vec::new();
    for a in [x + b, r - b] {
        out.extend([[a, y - 4., a, y - 1.], [a, d + 1., a, d + 4.]])
    }
    for a in [y + b, d - b] {
        out.extend([[x - 4., a, x - 1., a], [r + 1., a, r + 4., a]])
    }
    out
}

fn axis(
    available: f64,
    cell: f64,
    gap: f64,
    count: u32,
    placement: PaperPlacement,
) -> Result<(usize, f64, f64), ExportPlanError> {
    let gap = if placement == PaperPlacement::Distribute {
        0.
    } else {
        gap
    };
    let n = if count == 0 {
        ((available + gap + 1e-6) / (cell + gap)).floor() as usize
    } else {
        count as usize
    };
    if !available.is_finite() || !cell.is_finite() || cell <= 0. || n == 0 || gap < 0. {
        return Err(ExportPlanError::PaperTooSmall);
    }
    let spare = available - cell * n as f64 - gap * (n - 1) as f64;
    if spare < -1e-6 {
        return Err(ExportPlanError::PaperTooSmall);
    }
    let (offset, space) = match placement {
        PaperPlacement::Distribute if n > 1 => (0., spare / (n - 1) as f64),
        PaperPlacement::TopLeft => (0., gap),
        _ => (spare / 2., gap),
    };
    Ok((n, offset, cell + space))
}

pub(super) fn impose(
    entries: &[ExportPlanEntry],
    count: usize,
    paper: &ExportPaper,
    watermark: &ExportWatermark,
    vars: &BTreeMap<String, String>,
) -> Result<Vec<Sheet>, ExportPlanError> {
    let (mut width, mut height) = paper
        .size
        .dimensions_mm()
        .unwrap_or((paper.width, paper.height));
    if paper.orientation == PaperOrientation::Landscape {
        std::mem::swap(&mut width, &mut height)
    }
    let mut groups = Vec::<(f64, f64, Vec<usize>)>::new();
    let mut keys = BTreeMap::new();
    for (index, e) in entries[..count].iter().enumerate() {
        let (w, h) = (e.width_mm + 2. * e.bleed_mm, e.height_mm + 2. * e.bleed_mm);
        let group = *keys.entry((w.to_bits(), h.to_bits())).or_insert_with(|| {
            groups.push((w, h, vec![]));
            groups.len() - 1
        });
        groups[group].2.push(index);
    }
    let mut sheets = vec![];
    for (w, h, group) in groups {
        let (cols, left, dx) = axis(
            width - paper.margin_left - paper.margin_right,
            w,
            paper.gap_x,
            paper.columns,
            paper.placement,
        )?;
        let (rows, top, dy) = axis(
            height - paper.margin_top - paper.margin_bottom,
            h,
            paper.gap_y,
            paper.rows,
            paper.placement,
        )?;
        for batch in group.chunks(cols.saturating_mul(rows)) {
            for back in [false, true] {
                if back && entries.len() == count {
                    continue;
                }
                let mut placements = vec![];
                for (j, &entry) in batch.iter().enumerate() {
                    let mut x = paper.margin_left + left + (j % cols) as f64 * dx;
                    let mut y = paper.margin_top + top + (j / cols) as f64 * dy;
                    if back && paper.duplex == PaperDuplex::LongEdge {
                        x = width - x - w
                    }
                    if back && paper.duplex == PaperDuplex::ShortEdge {
                        y = height - y - h
                    }
                    placements.push(Placement {
                        entry: if back { entry + count } else { entry },
                        x,
                        y,
                        width: w,
                        height: h,
                    });
                }
                let crop_marks = if paper.crop_marks {
                    placements
                        .iter()
                        .flat_map(|p| marks(p, entries[p.entry].bleed_mm))
                        .filter(|&[x1, y1, x2, y2]| {
                            !placements.iter().any(|p| {
                                x2 > p.x && x1 < p.x + p.width && y2 > p.y && y1 < p.y + p.height
                            })
                        })
                        .collect()
                } else {
                    vec![]
                };
                sheets.push(Sheet {
                    width,
                    height,
                    placements,
                    crop_marks,
                    regions: paper.regions.clone(),
                    watermark: None,
                })
            }
        }
    }
    let mut values = vars.clone();
    values.insert("pages".into(), sheets.len().to_string());
    for (i, sheet) in sheets.iter_mut().enumerate() {
        values.insert("page".into(), (i + 1).to_string());
        for region in sheet.regions.iter_mut().flatten() {
            region.content = super::planner::expand(&region.content, &values, true)?;
        }
        if watermark.enabled {
            sheet.watermark = Some(ExportWatermark {
                text: super::planner::expand(&watermark.text, &values, true)?,
                ..watermark.clone()
            });
        }
    }
    Ok(sheets)
}

/// One image XObject per sheet. Retain only object offsets, not encoded pages.
pub(super) struct Pdf<'a> {
    out: &'a mut std::fs::File,
    offsets: Vec<u64>,
}
impl<'a> Pdf<'a> {
    fn object(&mut self) -> io::Result<()> {
        self.offsets.push(self.out.stream_position()?);
        writeln!(self.out, "{} 0 obj", self.offsets.len())
    }
    pub fn start(out: &'a mut std::fs::File, n: usize) -> io::Result<Self> {
        writeln!(out, "%PDF-1.4")?;
        let mut p = Self {
            out,
            offsets: vec![],
        };
        p.object()?;
        writeln!(p.out, "<< /Type /Catalog /Pages 2 0 R >>\nendobj")?;
        p.object()?;
        write!(p.out, "<< /Type /Pages /Count {n} /Kids [")?;
        for i in 0..n {
            write!(p.out, "{} 0 R ", 3 + i * 3)?
        }
        writeln!(p.out, "] >>\nendobj")?;
        Ok(p)
    }
    pub fn push(&mut self, sheet: &Sheet, bytes: &[u8], dpi: f64) -> io::Result<()> {
        let (w, h) = (sheet.width * 72. / 25.4, sheet.height * 72. / 25.4);
        let (px, py) = (
            (sheet.width * dpi / 25.4).round(),
            (sheet.height * dpi / 25.4).round(),
        );
        self.object()?;
        let i = self.offsets.len();
        writeln!(
            self.out,
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w:.3} {h:.3}]"
        )?;
        writeln!(
            self.out,
            "/Resources << /XObject << /Img {} 0 R >> >> /Contents {} 0 R >>\nendobj",
            i + 1,
            i + 2
        )?;
        self.object()?;
        writeln!(
            self.out,
            "<< /Type /XObject /Subtype /Image /Width {px} /Height {py} /ColorSpace /DeviceRGB"
        )?;
        writeln!(
            self.out,
            "/BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream",
            bytes.len()
        )?;
        self.out.write_all(bytes)?;
        writeln!(self.out, "\nendstream\nendobj")?;
        self.object()?;
        let cmd = format!("q {w:.3} 0 0 {h:.3} 0 0 cm /Img Do Q");
        writeln!(
            self.out,
            "<< /Length {} >>\nstream\n{cmd}\nendstream\nendobj",
            cmd.len()
        )
    }
    pub fn finish(self) -> io::Result<()> {
        let start = self.out.stream_position()?;
        let n = self.offsets.len() + 1;
        writeln!(self.out, "xref\n0 {n}\n0000000000 65535 f ")?;
        for offset in self.offsets {
            writeln!(self.out, "{offset:010} 00000 n ")?
        }
        writeln!(
            self.out,
            "trailer\n<< /Size {n} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF"
        )
    }
}

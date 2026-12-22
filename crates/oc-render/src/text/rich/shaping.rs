use super::types::{
    FontFace, FontRequest, Logical, ResolvedStyle, RichLayoutInput, RichResolvers, advance_logical,
};
use crate::text::WritingMode;
use harfrust::{Buffer, Font as ShapeFont, ShapeOptions, ShaperFont, shape};
use skrifa::{
    FontRef, MetadataProvider,
    instance::{LocationRef, Size},
};
use std::collections::HashMap;
use std::sync::Arc;
use unicode_segmentation::UnicodeSegmentation;

struct RawGlyph {
    glyph_id: u32,
    advance: f32,
    x_offset: f32,
    y_offset: f32,
    cluster: usize,
}

type FaceId = (usize, u32);

fn face_id(face: &FontFace) -> FaceId {
    (
        Arc::as_ptr(&face.bytes) as *const u8 as usize,
        face.face_index,
    )
}

pub(super) struct Ctx<'i, 'r, 'f> {
    pub(super) input: &'i RichLayoutInput,
    pub(super) res: &'r mut RichResolvers<'f>,
    pub(super) vertical: bool,
    pub(super) limit: f32,
    shape_fonts: HashMap<FaceId, ShapeFont>,
    metrics: HashMap<(FaceId, u32), (f32, f32)>,
}

impl Ctx<'_, '_, '_> {
    pub(super) fn face_for(
        &mut self,
        style: &ResolvedStyle,
        grapheme: &str,
    ) -> Result<FontFace, String> {
        let request = FontRequest {
            family: &style.font_family,
            size: style.font_size,
            weight: style.weight,
            italic: style.italic,
            grapheme,
        };
        (self.res.font)(&request).ok_or_else(|| {
            format!(
                "no font for grapheme {:?} in family {:?}",
                grapheme, style.font_family
            )
        })
    }

    pub(super) fn metrics(&mut self, face: &FontFace, size: f32) -> Result<(f32, f32), String> {
        let key = (face_id(face), size.to_bits());
        if let Some(hit) = self.metrics.get(&key) {
            return Ok(*hit);
        }
        let parsed =
            FontRef::from_index(&face.bytes, face.face_index).map_err(|error| error.to_string())?;
        let raw = parsed.metrics(Size::new(size.max(0.1)), LocationRef::default());
        let hit = (raw.ascent.max(0.0), (-raw.descent).max(0.0));
        self.metrics.insert(key, hit);
        Ok(hit)
    }

    fn shape_chunk(
        &mut self,
        face: &FontFace,
        text: &str,
        size: f32,
    ) -> Result<Vec<RawGlyph>, String> {
        let id = face_id(face);
        if !self.shape_fonts.contains_key(&id) {
            let source: Arc<dyn AsRef<[u8]> + Send + Sync> = Arc::new(face.bytes.clone());
            let font = ShapeFont::new(source, face.face_index)
                .ok_or_else(|| "harfrust rejected font bytes".to_string())?;
            self.shape_fonts.insert(id, font);
        }
        let font = &self.shape_fonts[&id];
        let mut shaper = ShaperFont::new(font);
        shaper.set_scale((size.max(0.1) * 64.0).round() as i32);
        let mut buffer = Buffer::new();
        buffer.push_str(text);
        buffer.guess_segment_properties();
        shape(&shaper, &mut buffer, ShapeOptions::new())
            .map_err(|error| format!("shape: {:?}", error))?;
        let infos = buffer.glyph_infos();
        let positions = buffer.glyph_positions();
        let out: Vec<RawGlyph> = infos
            .iter()
            .zip(positions.iter())
            .map(|(info, pos)| RawGlyph {
                glyph_id: info.glyph_id,
                advance: pos.x_advance as f32 / 64.0,
                x_offset: pos.x_offset as f32 / 64.0,
                y_offset: pos.y_offset as f32 / 64.0,
                cluster: info.cluster as usize,
            })
            .collect();
        Ok(out)
    }
}

#[derive(Clone)]
pub(super) struct Cell {
    pub(super) glyph_id: u32,
    pub(super) advance: f32,
    pub(super) shaped_width: f32,
    pub(super) x_offset: f32,
    pub(super) y_offset: f32,
    pub(super) ascent: f32,
    pub(super) descent: f32,
    pub(super) face: FontFace,
    pub(super) text: String,
    pub(super) space: bool,
    pub(super) log_start: Logical,
    pub(super) log_end: Logical,
}

pub(super) enum CellOrBreak {
    Cell(Cell),
    Break,
}

enum GTok {
    Break,
    G {
        byte: usize,
        text: String,
        start: Logical,
        end: Logical,
    },
}

/// Shape one styled run: grapheme-cluster fallback grouping, then harfrust
/// per contiguous same-face chunk. Also advances the logical cursor.
pub(super) fn cells_for_run(
    ctx: &mut Ctx<'_, '_, '_>,
    text: &str,
    style: &ResolvedStyle,
    logical: &mut Logical,
) -> Result<Vec<CellOrBreak>, String> {
    let mut toks: Vec<GTok> = Vec::new();
    for (byte, grapheme) in text.grapheme_indices(true) {
        let start = *logical;
        advance_logical(
            logical,
            Logical {
                byte: grapheme.len(),
                utf16: grapheme.encode_utf16().count(),
                grapheme: 1,
            },
        );
        if grapheme == "\n" || grapheme == "\r\n" {
            toks.push(GTok::Break);
        } else {
            toks.push(GTok::G {
                byte,
                text: grapheme.to_owned(),
                start,
                end: *logical,
            });
        }
    }
    let mut faces: Vec<Option<FontFace>> = Vec::with_capacity(toks.len());
    for tok in &toks {
        match tok {
            GTok::Break => faces.push(None),
            GTok::G { text, .. } => faces.push(Some(ctx.face_for(style, text)?)),
        }
    }
    let mut out: Vec<CellOrBreak> = Vec::new();
    let mut i = 0usize;
    while i < toks.len() {
        if matches!(toks[i], GTok::Break) {
            out.push(CellOrBreak::Break);
            i += 1;
            continue;
        }
        let face = faces[i].clone().expect("grapheme has a face");
        let fid = face_id(&face);
        let mut j = i + 1;
        while j < toks.len() {
            let same = matches!(&toks[j], GTok::G { .. })
                && faces[j].as_ref().is_some_and(|f| face_id(f) == fid);
            if !same {
                break;
            }
            j += 1;
        }
        let byte0 = match &toks[i] {
            GTok::G { byte, .. } => *byte,
            GTok::Break => unreachable!(),
        };
        let mut chunk = String::new();
        let mut graph_bytes: Vec<usize> = Vec::new();
        for tok in &toks[i..j] {
            if let GTok::G { byte, text, .. } = tok {
                graph_bytes.push(byte - byte0);
                chunk.push_str(text);
            }
        }
        let raw = ctx.shape_chunk(&face, &chunk, style.font_size)?;
        let (ascent, descent) = ctx.metrics(&face, style.font_size)?;
        let mut clusters: Vec<usize> = raw.iter().map(|g| g.cluster).collect();
        clusters.sort_unstable();
        clusters.dedup();
        let mut raw = raw.into_iter().peekable();
        while let Some(glyph) = raw.next() {
            let cb = glyph.cluster.min(chunk.len());
            let cend = clusters
                .get(clusters.partition_point(|&c| c <= cb))
                .copied()
                .unwrap_or(chunk.len());
            let first = graph_bytes.partition_point(|&b| b <= cb).saturating_sub(1);
            let after = graph_bytes.partition_point(|&b| b < cend);
            if after <= first {
                continue;
            }
            let mut log_start: Option<Logical> = None;
            let mut log_end: Option<Logical> = None;
            let mut chars = 0usize;
            let mut piece = String::new();
            let mut all_space = true;
            for tok in &toks[i + first..i + after] {
                if let GTok::G {
                    text, start, end, ..
                } = tok
                {
                    if log_start.is_none() {
                        log_start = Some(*start);
                    }
                    log_end = Some(*end);
                    chars += text.chars().count();
                    piece.push_str(text);
                    if !text.chars().all(|c| c.is_whitespace()) {
                        all_space = false;
                    }
                }
            }
            let (Some(ls), Some(le)) = (log_start, log_end) else {
                continue;
            };
            if raw.peek().is_some_and(|g| g.cluster == glyph.cluster) {
                chars = 0;
            }
            out.push(CellOrBreak::Cell(Cell {
                glyph_id: glyph.glyph_id,
                advance: glyph.advance + style.letter_spacing * chars as f32,
                shaped_width: glyph.advance,
                x_offset: glyph.x_offset,
                y_offset: glyph.y_offset,
                ascent,
                descent,
                face: face.clone(),
                text: piece,
                space: all_space,
                log_start: ls,
                log_end: le,
            }));
        }
        i = j;
    }
    Ok(out)
}

pub(super) fn new_ctx<'i, 'r, 'f>(
    input: &'i RichLayoutInput,
    res: &'r mut RichResolvers<'f>,
) -> Ctx<'i, 'r, 'f> {
    let vertical = input.writing_mode != WritingMode::Horizontal;
    Ctx {
        input,
        res,
        vertical,
        limit: if vertical {
            input.box_height
        } else {
            input.box_width
        },
        shape_fonts: HashMap::new(),
        metrics: HashMap::new(),
    }
}

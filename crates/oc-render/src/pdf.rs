//! Pure-Rust PDF viewer primitives built on hayro 0.10: open in-memory bytes, report page
//! count and sizes, rasterize a page at zoom*dpr, and extract searchable text.
//!
//! Text extraction reuses hayro glyph runs through a custom hayro_interpret::Device:
//! every glyph as_unicode() mapping is collected in reading order, optionally with its
//! page-space rectangle (PDF user space in points, origin bottom-left, y up). A page whose
//! extraction yields no real Unicode character is reported as scanned / image-only.

use hayro::hayro_interpret::font::{Glyph, GlyphRun, PositionedGlyph};
use hayro::hayro_interpret::hayro_cmap::BfString;
use hayro::hayro_interpret::{
    BlendMode, ClipPath, Context, Device, DrawMode, DrawProps, Image, ImageDrawProps,
    InterpreterCache, SoftMask, interpret_page,
};
use hayro::hayro_syntax::page::Page;
use hayro::hayro_syntax::{LoadPdfError, Pdf};
use hayro::kurbo::{Affine, BezPath, Rect, Shape};
use hayro::vello_cpu::color::palette::css::WHITE;
use std::fmt;

/// Largest allowed rendered page edge, in pixels.
pub const MAX_RENDER_DIMENSION_PX: u32 = 8192;
/// Largest allowed rendered page area, in pixels.
pub const MAX_RENDER_PIXELS: u64 = 20_000_000;

const LOGICAL_PX_PER_INCH: f64 = 96.0;
const POINTS_PER_INCH: f64 = 72.0;

/// Why opening, rendering, or searching a PDF failed.
#[derive(Debug, Clone, PartialEq)]
pub enum PdfError {
    /// hayro could not parse the bytes (corrupt, truncated, or an unsupported feature).
    Invalid(LoadPdfError),
    /// Zero-based page index is outside the document.
    PageOutOfRange { index: usize, page_count: usize },
    /// Zoom or device pixel ratio was not a positive finite number.
    InvalidScale { zoom: f64, dpr: f64 },
    /// The requested raster exceeds the dimension or pixel-count budget.
    TooLarge {
        width_px: u32,
        height_px: u32,
        pixel_count: u64,
    },
}

impl fmt::Display for PdfError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Invalid(e) => write!(f, "invalid PDF: {e}"),
            Self::PageOutOfRange { index, page_count } => {
                write!(f, "page {index} out of range ({page_count} pages)")
            }
            Self::InvalidScale { zoom, dpr } => write!(f, "invalid zoom {zoom} / dpr {dpr}"),
            Self::TooLarge {
                width_px,
                height_px,
                pixel_count,
            } => {
                write!(
                    f,
                    "render {width_px}x{height_px} ({pixel_count} px) exceeds limits"
                )
            }
        }
    }
}

impl std::error::Error for PdfError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Invalid(e) => Some(e),
            _ => None,
        }
    }
}

/// Page size in PDF points (1/72 inch), after page rotation.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PageSize {
    pub width_pt: f64,
    pub height_pt: f64,
}

/// Opaque-white rasterized page: tightly packed RGBA8, top row first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedPage {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

/// Axis-aligned rectangle in PDF user space (points, origin bottom-left).
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct TextRect {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
}

impl TextRect {
    fn union(self, other: Self) -> Self {
        Self {
            x0: self.x0.min(other.x0),
            y0: self.y0.min(other.y0),
            x1: self.x1.max(other.x1),
            y1: self.y1.max(other.y1),
        }
    }
}

/// One case-sensitive occurrence of a search query on one page.
#[derive(Debug, Clone, PartialEq)]
pub struct SearchHit {
    pub page_index: usize,
    /// The matched text (equal to the query unless a glyph expands to several chars).
    pub text: String,
    /// Union of the matched glyphs boxes; zero-area only for glyphs without outlines.
    pub rect: TextRect,
}

/// An opened PDF held entirely in memory.
pub struct PdfDocument {
    pdf: Pdf,
}

impl PdfDocument {
    /// Open a PDF from its complete byte content.
    pub fn open(bytes: Vec<u8>) -> Result<Self, PdfError> {
        Ok(Self {
            pdf: Pdf::new(bytes).map_err(PdfError::Invalid)?,
        })
    }

    pub fn page_count(&self) -> usize {
        self.pdf.pages().len()
    }

    fn page(&self, index: usize) -> Result<&Page<'_>, PdfError> {
        let page_count = self.page_count();
        self.pdf
            .pages()
            .get(index)
            .ok_or(PdfError::PageOutOfRange { index, page_count })
    }

    /// Rotated page size in points.
    pub fn page_size(&self, index: usize) -> Result<PageSize, PdfError> {
        let (width_pt, height_pt) = self.page(index)?.render_dimensions();
        Ok(PageSize {
            width_pt: f64::from(width_pt),
            height_pt: f64::from(height_pt),
        })
    }

    /// Rasterize one page. zoom follows the CSS convention (1.0 = 100% at 96 logical
    /// px/inch); the honoured scale is zoom * dpr * 96 / 72 points-to-pixels. Requests
    /// beyond 8192 px on either edge or 20 Mpx total are rejected, never clamped.
    pub fn render_page(&self, index: usize, zoom: f64, dpr: f64) -> Result<RenderedPage, PdfError> {
        let page = self.page(index)?;
        if !zoom.is_finite() || !dpr.is_finite() || zoom <= 0.0 || dpr <= 0.0 {
            return Err(PdfError::InvalidScale { zoom, dpr });
        }
        let scale = (zoom * dpr * (LOGICAL_PX_PER_INCH / POINTS_PER_INCH)) as f32;
        if !scale.is_finite() || scale <= 0.0 {
            return Err(PdfError::InvalidScale { zoom, dpr });
        }
        // Mirror hayro own (dimension * scale) cast truncation for the guard.
        let (width_pt, height_pt) = page.render_dimensions();
        let width_px = (width_pt * scale) as u32;
        let height_px = (height_pt * scale) as u32;
        let pixel_count = u64::from(width_px) * u64::from(height_px);
        if width_px == 0
            || height_px == 0
            || width_px > MAX_RENDER_DIMENSION_PX
            || height_px > MAX_RENDER_DIMENSION_PX
            || pixel_count > MAX_RENDER_PIXELS
        {
            return Err(PdfError::TooLarge {
                width_px,
                height_px,
                pixel_count,
            });
        }
        let pix = hayro::render(
            page,
            &hayro::RenderCache::new(),
            &Default::default(),
            &Default::default(),
            &hayro::PixmapSettings {
                x_scale: scale,
                y_scale: scale,
                bg_color: WHITE,
            },
        );
        Ok(RenderedPage {
            width: u32::from(pix.width()),
            height: u32::from(pix.height()),
            pixels: pix.data_as_u8_slice().to_vec(),
        })
    }

    /// Extracted text in reading order; glyph runs are separated by newlines and glyphs
    /// without a Unicode mapping appear as U+FFFD.
    pub fn page_text(&self, index: usize) -> Result<String, PdfError> {
        Ok(self.extract(index, false)?.text)
    }

    /// One extraction pass in reading order, with explicit line boundaries.
    pub fn page_glyphs(&self, index: usize) -> Result<Vec<GlyphText>, PdfError> {
        Ok(self.extract(index, true)?.glyphs)
    }

    /// True when the page yields at least one real Unicode character.
    pub fn has_text_layer(&self, index: usize) -> Result<bool, PdfError> {
        let text = self.extract(index, false)?.text;
        Ok(text.chars().any(|c| !c.is_whitespace() && c != '\u{fffd}'))
    }

    /// True when the page has no text layer (scanned or pure-image page).
    pub fn is_scanned_page(&self, index: usize) -> Result<bool, PdfError> {
        Ok(!self.has_text_layer(index)?)
    }

    /// All case-sensitive occurrences of query on one page (overlaps included).
    pub fn search_page(&self, index: usize, query: &str) -> Result<Vec<SearchHit>, PdfError> {
        if query.is_empty() {
            return Ok(Vec::new());
        }
        let extracted = self.extract(index, true)?;
        let mut chars: Vec<(char, Option<TextRect>)> = Vec::new();
        for glyph in &extracted.glyphs {
            chars.extend(glyph.text.chars().map(|c| (c, glyph.rect)));
        }
        let needle: Vec<char> = query.chars().collect();
        let mut hits = Vec::new();
        for start in 0..chars.len().saturating_sub(needle.len() - 1) {
            let window = &chars[start..start + needle.len()];
            if window.iter().map(|(c, _)| *c).eq(needle.iter().copied()) {
                let rect = window
                    .iter()
                    .filter_map(|(_, r)| *r)
                    .reduce(TextRect::union);
                hits.push(SearchHit {
                    page_index: index,
                    text: window.iter().map(|(c, _)| *c).collect(),
                    rect: rect.unwrap_or_default(),
                });
            }
        }
        Ok(hits)
    }

    /// All occurrences of query across the document, in page order.
    pub fn search(&self, query: &str) -> Vec<SearchHit> {
        let mut hits = Vec::new();
        for index in 0..self.page_count() {
            if let Ok(mut page_hits) = self.search_page(index, query) {
                hits.append(&mut page_hits);
            }
        }
        hits
    }

    fn extract(&self, index: usize, with_rects: bool) -> Result<ExtractedPage, PdfError> {
        let page = self.page(index)?;
        let mut device = TextDevice {
            glyphs: Vec::new(),
            with_rects,
        };
        let cache = InterpreterCache::new();
        let mut cx = Context::new(
            Affine::IDENTITY,
            Rect::new(-1e5, -1e5, 1e5, 1e5),
            &cache,
            page.xref(),
            Default::default(),
        );
        interpret_page(page, &mut cx, &mut device);
        let text = device.glyphs.iter().flat_map(|g| g.text.chars()).collect();
        Ok(ExtractedPage {
            glyphs: device.glyphs,
            text,
        })
    }
}

struct ExtractedPage {
    glyphs: Vec<GlyphText>,
    text: String,
}

pub struct GlyphText {
    pub text: String,
    pub rect: Option<TextRect>,
}

/// Device that keeps only glyphs: their Unicode text and, on request, their page-space box.
struct TextDevice {
    glyphs: Vec<GlyphText>,
    with_rects: bool,
}

impl Device<'_> for TextDevice {
    fn draw_path(&mut self, _: &BezPath, _: DrawProps<'_>, _: &DrawMode) {}

    fn push_clip_path(&mut self, _: &ClipPath) {}

    fn push_transparency_group(
        &mut self,
        _: f32,
        _: Option<SoftMask<'_>>,
        _: BlendMode,
        _: bool,
        _: bool,
    ) {
    }

    fn draw_image(&mut self, _: Image<'_, '_>, _: ImageDrawProps<'_>) {}

    fn pop_clip(&mut self) {}

    fn pop_transparency_group(&mut self) {}

    fn draw_glyph_run(&mut self, run: &GlyphRun<'_, '_>, props: DrawProps<'_>, _: &DrawMode) {
        for glyph in run.glyphs() {
            let text = match glyph.as_unicode() {
                Some(BfString::Char(c)) => c.to_string(),
                Some(BfString::String(s)) => s,
                None => '\u{fffd}'.to_string(),
            };
            let rect = if self.with_rects {
                glyph_rect(glyph, props.transform)
            } else {
                None
            };
            self.glyphs.push(GlyphText { text, rect });
        }
        self.glyphs.push(GlyphText {
            text: "\n".to_string(),
            rect: None,
        });
    }
}

fn glyph_rect(glyph: &PositionedGlyph<'_>, props_transform: Affine) -> Option<TextRect> {
    let glyph_ref: &Glyph<'_> = glyph;
    let Glyph::Outline(outline) = glyph_ref else {
        return None;
    };
    // Same composition hayro renderer uses: props * glyph * outline (1000 upem space).
    let bbox =
        (props_transform * glyph.transform()).transform_rect_bbox(outline.outline().bounding_box());
    Some(TextRect {
        x0: bbox.x0,
        y0: bbox.y0,
        x1: bbox.x1,
        y1: bbox.y1,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stream(dict: &str, data: &str) -> Vec<u8> {
        format!(
            "<< {dict} /Length {} >>\nstream\n{data}\nendstream",
            data.len()
        )
        .into_bytes()
    }

    fn build_pdf(objects: &[Vec<u8>]) -> Vec<u8> {
        let mut out = b"%PDF-1.4\n".to_vec();
        let mut offsets = vec![0u64];
        for (i, object) in objects.iter().enumerate() {
            offsets.push(out.len() as u64);
            out.extend_from_slice(format!("{} 0 obj\n", i + 1).as_bytes());
            out.extend_from_slice(object);
            out.extend_from_slice(b"\nendobj\n");
        }
        let xref_position = out.len() as u64;
        out.extend_from_slice(
            format!("xref\n0 {}\n0000000000 65535 f \n", offsets.len()).as_bytes(),
        );
        for offset in &offsets[1..] {
            out.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
        }
        let trailer = format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_position}\n%%EOF\n",
            offsets.len()
        );
        out.extend_from_slice(trailer.as_bytes());
        out
    }

    fn text_pdf(width: u16, height: u16, content: &str) -> Vec<u8> {
        let cmap = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap \
            /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def \
            /CMapName /Adobe-Identity-UCS def /CMapType 2 def \
            1 begincodespacerange <00> <FF> endcodespacerange \
            12 beginbfchar <48> <0048> <65> <0065> <6C> <006C> <6F> <006F> <20> <0020> \
            <4F> <004F> <70> <0070> <6E> <006E> <43> <0043> <61> <0061> <72> <0072> \
            <64> <0064> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end";
        build_pdf(&[
            b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_vec(),
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] \
                     /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>"
            )
            .into_bytes(),
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica \
              /Encoding /WinAnsiEncoding /ToUnicode 6 0 R >>"
                .to_vec(),
            stream("", content),
            stream("", cmap),
        ])
    }

    fn hello_doc() -> PdfDocument {
        PdfDocument::open(text_pdf(
            612,
            792,
            "BT /F1 24 Tf 72 720 Td (Hello OpenCard) Tj ET",
        ))
        .unwrap()
    }

    #[test]
    fn multi_page_search_and_ordered_glyphs_keep_page_coordinates() {
        let page = |stream| {
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] \
            /Resources << /Font << /F1 5 0 R >> >> /Contents {stream} 0 R >>"
            )
            .into_bytes()
        };
        let doc = PdfDocument::open(build_pdf(&[
            b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
            b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>".to_vec(),
            page(6),
            page(7),
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
                .to_vec(),
            stream("", "BT /F1 24 Tf 72 720 Td (Hello) Tj ET"),
            stream(
                "",
                "BT /F1 24 Tf 72 640 Td (Hello) Tj 0 -32 Td (OpenCard) Tj ET",
            ),
        ]))
        .unwrap();
        let hits = doc.search("Hello");
        assert_eq!(
            hits.iter().map(|hit| hit.page_index).collect::<Vec<_>>(),
            [0, 1]
        );
        assert!(hits[0].rect.y0 > hits[1].rect.y0);
        let glyphs = doc.page_glyphs(1).unwrap();
        assert_eq!(
            glyphs.iter().map(|g| g.text.as_str()).collect::<String>(),
            doc.page_text(1).unwrap()
        );
        assert!(glyphs.iter().any(|g| g.rect.is_some()));
    }

    #[test]
    fn opens_counts_sizes_and_renders() {
        let doc = hello_doc();
        assert_eq!(doc.page_count(), 1);
        assert_eq!(
            doc.page_size(0).unwrap(),
            PageSize {
                width_pt: 612.0,
                height_pt: 792.0
            }
        );
        let image = doc.render_page(0, 1.0, 1.0).unwrap();
        assert!((816.0 - f64::from(image.width)).abs() <= 2.0);
        assert!((1056.0 - f64::from(image.height)).abs() <= 2.0);
        assert_eq!(
            image.pixels.len(),
            image.width as usize * image.height as usize * 4
        );
        assert!(image.pixels.chunks_exact(4).all(|p| p[3] == 255));
        assert!(doc.has_text_layer(0).unwrap());
        assert!(!doc.is_scanned_page(0).unwrap());
    }

    #[test]
    fn search_finds_text_with_rect() {
        let doc = hello_doc();
        assert!(doc.page_text(0).unwrap().contains("Hello OpenCard"));
        let hits = doc.search_page(0, "OpenCard").unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].page_index, 0);
        assert_eq!(hits[0].text, "OpenCard");
        let rect = hits[0].rect;
        assert!(rect.x1 > rect.x0 && rect.y1 > rect.y0);
        assert!(rect.x0 >= 0.0 && rect.x1 <= 612.0 && rect.y0 >= 0.0 && rect.y1 <= 792.0);
        assert!(doc.search_page(0, "missing").unwrap().is_empty());
        assert!(doc.search_page(0, "").unwrap().is_empty());
        assert_eq!(doc.search("Hello").len(), 1);
    }

    #[test]
    fn empty_page_has_no_text_layer() {
        let doc = PdfDocument::open(text_pdf(200, 200, "")).unwrap();
        assert!(!doc.has_text_layer(0).unwrap());
        assert!(doc.is_scanned_page(0).unwrap());
        assert!(doc.page_text(0).unwrap().trim().is_empty());
        assert!(doc.search_page(0, "Hello").unwrap().is_empty());
    }

    #[test]
    fn rejects_invalid_inputs() {
        assert!(matches!(
            PdfDocument::open(b"not a pdf".to_vec()),
            Err(PdfError::Invalid(_))
        ));
        let doc = hello_doc();
        assert!(matches!(
            doc.render_page(9, 1.0, 1.0),
            Err(PdfError::PageOutOfRange { .. })
        ));
        for (zoom, dpr) in [(0.0, 1.0), (f64::NAN, 1.0), (1.0, f64::INFINITY)] {
            assert!(matches!(
                doc.render_page(0, zoom, dpr),
                Err(PdfError::InvalidScale { .. })
            ));
        }
        assert!(doc.page_size(3).is_err());
    }

    #[test]
    fn render_limits_reject_dimension_and_pixels() {
        let letter = hello_doc();
        assert!(matches!(
            letter.render_page(0, 100.0, 1.0),
            Err(PdfError::TooLarge { .. })
        ));
        // 2000pt square at zoom 1.875: 5000x5000 px, each edge legal, 25 Mpx is not.
        let square = PdfDocument::open(text_pdf(2000, 2000, "")).unwrap();
        assert!(matches!(
            square.render_page(0, 1.875, 1.0),
            Err(PdfError::TooLarge { .. })
        ));
        assert!(square.render_page(0, 1.0, 1.0).is_ok());
    }
}

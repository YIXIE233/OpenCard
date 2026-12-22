//! Streaming image-PDF writer (PDF 1.4): each page is one full-bleed JPEG embedded
//! verbatim via DCTDecode, exactly like the original TypeScript imagePdf.ts.
//!
//! Pages are written to the underlying writer as they are added (three objects per
//! page: page, content stream, image). Object ids 1 (catalog) and 2 (page tree) are
//! reserved up front but only serialized in finish(), once the page count is known;
//! the xref table then points back at every object. Nothing is buffered in memory.

use std::io::{self, Write};

const POINTS_PER_MM: f64 = 72.0 / 25.4;

/// Millimetres to PDF points, formatted with exactly three decimals (e.g. A4 width
/// 210 mm becomes "595.276").
fn points(mm: f64) -> String {
    format!("{:.3}", mm * POINTS_PER_MM)
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

/// Streaming writer for multi-page image PDFs: feed pages with add_page, then finish.
pub struct PdfWriter<W: Write> {
    writer: W,
    /// Byte offset of each object by id; index 0 is the free xref entry placeholder.
    offsets: Vec<u64>,
    position: u64,
    page_count: usize,
}

/// Entry point for producers which supply pages incrementally, e.g. a file
/// writer or a bounded export worker. No Seek or whole-PDF buffer is needed.
pub fn oc_pdf_stream_writer<W: Write>(sink: W) -> io::Result<PdfWriter<W>> {
    PdfWriter::new(sink)
}

impl<W: Write> PdfWriter<W> {
    /// Start a document, writing the %PDF-1.4 header immediately.
    pub fn new(mut writer: W) -> io::Result<Self> {
        writer.write_all(b"%PDF-1.4\n")?;
        Ok(Self {
            writer,
            offsets: vec![0, 0, 0],
            position: 9,
            page_count: 0,
        })
    }

    pub fn page_count(&self) -> usize {
        self.page_count
    }

    /// Compose, JPEG-encode, and release one imposed page before the next.
    pub fn add_sheet(
        &mut self,
        page: &super::imposition::SheetPage,
        images: &std::collections::HashMap<usize, tiny_skia::Pixmap>,
        dpi: f64,
    ) -> io::Result<()> {
        use super::png::{PixelSize, encode_jpeg_rgba};
        let pix =
            super::imposition::compose_export_page(page, images, dpi).map_err(io::Error::other)?;
        let size = PixelSize {
            width: pix.width(),
            height: pix.height(),
        };
        // The sheet is opaque white, so premultiplied and straight RGBA coincide.
        let jpeg = encode_jpeg_rgba(pix.data(), size, 95).map_err(io::Error::other)?;
        self.add_page(
            page.width_mm,
            page.height_mm,
            size.width,
            size.height,
            &jpeg,
        )
    }

    /// Append one page: physical size in mm, raster size in pixels, and a complete
    /// JPEG (embedded as-is; its pixel dimensions must match width_px/height_px).
    /// Invalid arguments are rejected before anything is written for this page.
    pub fn add_page(
        &mut self,
        width_mm: f64,
        height_mm: f64,
        width_px: u32,
        height_px: u32,
        jpeg: &[u8],
    ) -> io::Result<()> {
        if !width_mm.is_finite() || width_mm <= 0.0 || !height_mm.is_finite() || height_mm <= 0.0 {
            return Err(invalid("page size must be positive finite millimetres"));
        }
        if width_px == 0 || height_px == 0 {
            return Err(invalid("pixel dimensions must be positive"));
        }
        if jpeg.is_empty() {
            return Err(invalid("jpeg must not be empty"));
        }
        let page_id = 3 + self.page_count as u64 * 3;
        let width = points(width_mm);
        let height = points(height_mm);
        let content = format!("q {width} 0 0 {height} 0 0 cm /Page Do Q");

        self.begin_object(page_id)?;
        self.write_str(&format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] \
             /Resources << /XObject << /Page {} 0 R >> >> /Contents {} 0 R >>",
            page_id + 2,
            page_id + 1
        ))?;
        self.end_object()?;

        self.begin_object(page_id + 1)?;
        self.write_str(&format!(
            "<< /Length {} >>\nstream\n{content}\nendstream",
            content.len()
        ))?;
        self.end_object()?;

        self.begin_object(page_id + 2)?;
        let image_dict = format!(
            "<< /Type /XObject /Subtype /Image /Width {width_px} /Height {height_px} \
             /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
            jpeg.len()
        );
        self.write_str(&image_dict)?;
        self.write_bytes(jpeg)?;
        self.write_str("\nendstream")?;
        self.end_object()?;

        self.page_count += 1;
        Ok(())
    }

    /// Write the reserved catalog and page-tree objects, the xref table and trailer,
    /// then hand the underlying writer back.
    pub fn finish(mut self) -> io::Result<W> {
        self.begin_object(1)?;
        self.write_str("<< /Type /Catalog /Pages 2 0 R >>")?;
        self.end_object()?;

        let mut kids = String::new();
        for index in 0..self.page_count as u64 {
            kids.push_str(&format!("{} 0 R ", 3 + index * 3));
        }
        self.begin_object(2)?;
        self.write_str(&format!(
            "<< /Type /Pages /Kids [{}] /Count {} >>",
            kids.trim_end(),
            self.page_count
        ))?;
        self.end_object()?;

        let xref_position = self.position;
        let object_count = self.offsets.len();
        self.write_str(&format!("xref\n0 {object_count}\n0000000000 65535 f \n"))?;
        for offset in self.offsets[1..].to_vec() {
            self.write_str(&format!("{offset:010} 00000 n \n"))?;
        }
        let trailer = format!(
            "trailer\n<< /Size {object_count} /Root 1 0 R >>\nstartxref\n{xref_position}\n%%EOF\n"
        );
        self.write_str(&trailer)?;
        self.writer.flush()?;
        Ok(self.writer)
    }

    fn begin_object(&mut self, id: u64) -> io::Result<()> {
        let index = id as usize;
        if self.offsets.len() <= index {
            self.offsets.resize(index + 1, 0);
        }
        self.offsets[index] = self.position;
        self.write_str(&format!("{id} 0 obj\n"))
    }

    fn end_object(&mut self) -> io::Result<()> {
        self.write_str("\nendobj\n")
    }

    fn write_str(&mut self, text: &str) -> io::Result<()> {
        self.write_bytes(text.as_bytes())
    }

    fn write_bytes(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.writer.write_all(bytes)?;
        self.position += bytes.len() as u64;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pdf::PdfDocument;

    fn jpeg(width: u16, height: u16, rgb: [u8; 3]) -> Vec<u8> {
        use crate::export::png::{PixelSize, encode_jpeg_rgba};
        let [r, g, b] = rgb;
        let pixels = [r, g, b, 255].repeat(width as usize * height as usize);
        encode_jpeg_rgba(
            &pixels,
            PixelSize {
                width: width.into(),
                height: height.into(),
            },
            95,
        )
        .unwrap()
    }

    fn contains(bytes: &[u8], needle: &str) -> bool {
        bytes.windows(needle.len()).any(|w| w == needle.as_bytes())
    }

    #[test]
    fn mm_to_pt_has_three_decimals() {
        assert_eq!(points(210.0), "595.276");
        assert_eq!(points(297.0), "841.890");
        assert_eq!(points(25.4), "72.000");
        assert_eq!(points(100.0), "283.465");
    }

    #[test]
    fn roundtrip_multipage_jpegs_with_viewer() {
        let mut writer = PdfWriter::new(Vec::new()).unwrap();
        writer
            .add_page(210.0, 297.0, 16, 12, &jpeg(16, 12, [200, 30, 30]))
            .unwrap();
        writer
            .add_page(100.0, 100.0, 8, 8, &jpeg(8, 8, [30, 30, 200]))
            .unwrap();
        assert_eq!(writer.page_count(), 2);
        let bytes = writer.finish().unwrap();

        assert!(bytes.starts_with(b"%PDF-1.4\n"));
        assert!(contains(&bytes, "/DCTDecode"));
        assert!(contains(&bytes, "595.276"));
        assert!(contains(&bytes, "841.890"));
        assert!(contains(&bytes, "/Count 2"));
        assert!(contains(&bytes, "startxref"));

        let doc = PdfDocument::open(bytes).unwrap();
        assert_eq!(doc.page_count(), 2);
        let first = doc.page_size(0).unwrap();
        assert!((first.width_pt - 595.276).abs() < 0.01);
        assert!((first.height_pt - 841.890).abs() < 0.01);
        let second = doc.page_size(1).unwrap();
        assert!((second.width_pt - 283.465).abs() < 0.01);
        assert!((second.height_pt - 283.465).abs() < 0.01);

        // Image-only pages must be reported as scanned, and must still rasterize.
        assert!(doc.is_scanned_page(0).unwrap());
        assert!(doc.page_text(0).unwrap().trim().is_empty());
        let image = doc.render_page(0, 0.1, 1.0).unwrap();
        let center = ((image.height / 2 * image.width + image.width / 2) * 4) as usize;
        let (r, g, b) = (
            image.pixels[center],
            image.pixels[center + 1],
            image.pixels[center + 2],
        );
        assert!(
            r > 150 && g < 110 && b < 110,
            "center pixel was {r},{g},{b}"
        );
    }

    #[test]
    fn rejects_invalid_pages_without_writing() {
        let mut writer = PdfWriter::new(Vec::new()).unwrap();
        let data = jpeg(4, 4, [10, 20, 30]);
        for result in [
            writer.add_page(0.0, 100.0, 4, 4, &data),
            writer.add_page(100.0, f64::NAN, 4, 4, &data),
            writer.add_page(100.0, 100.0, 0, 4, &data),
            writer.add_page(100.0, 100.0, 4, 0, &data),
            writer.add_page(100.0, 100.0, 4, 4, &[]),
        ] {
            assert_eq!(result.unwrap_err().kind(), io::ErrorKind::InvalidInput);
        }
        assert_eq!(writer.page_count(), 0);
        writer.add_page(50.0, 50.0, 4, 4, &data).unwrap();
        let doc = PdfDocument::open(writer.finish().unwrap()).unwrap();
        assert_eq!(doc.page_count(), 1);
    }

    #[test]
    fn empty_document_has_zero_count() {
        let bytes = PdfWriter::new(Vec::new()).unwrap().finish().unwrap();
        assert!(contains(&bytes, "/Kids []"));
        assert!(contains(&bytes, "/Count 0"));
    }
}

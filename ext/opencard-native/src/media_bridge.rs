mod markdown;
mod minimap;
mod pdf_text;

pub use markdown::markdown_ast;
pub use minimap::OcCodeMinimapHandle;

/// Repair a broken glyf TrueType font, verify it with the isolated specimen renderer,
/// then replace the source atomically. Unsupported outlines remain untouched.
pub fn repair_font(path: &str) -> Result<String, String> {
    repair_font_to(path, path)
}

pub fn repair_font_to(path: &str, destination: &str) -> Result<String, String> {
    if crate::desktop::file_kind(std::path::Path::new(path)) != "file" {
        return Err("Expected a regular font file".into());
    }
    let source = std::fs::read(path).map_err(|error| error.to_string())?;
    let repaired = oc_render::font::repair_truetype(&source).map_err(|error| error.to_string())?;
    let mut vault = FontVault::new(1);
    let key = vault.insert(
        ScopeId("repair-verification".into()),
        Arc::<[u8]>::from(repaired.clone()),
        0,
        VariationAxes::default(),
    );
    render_specimen(&mut vault, &key, "OpenCard 字体修复验证")?;
    if std::fs::read(path).map_err(|e| e.to_string())? != source {
        return Err("Font changed during repair".into());
    }
    let digest = oc_host::StdFileService::new()
        .replace_atomic_hashed(std::path::Path::new(destination), &repaired)
        .map_err(|error| error.to_string())?;
    Ok(digest.to_hex().to_string())
}

use crate::NativeFrame;
use nsh_core::{element::ImageSrc, prelude::*};
use oc_render::{
    font::{FontKey, FontVault, ScopeId, VariationAxes, specimen::render_specimen},
    pdf::PdfDocument,
};
use serde_json::json;
use std::{collections::VecDeque, sync::Arc};

const PAGE_BUDGET: usize = 128 << 20;

struct Page {
    key: (u32, u64, u64),
    bytes: usize,
    frame: NativeFrame,
}

/// Zero-based pages, dimensions and search rectangles in PDF points.
#[class]
pub struct OcPdfHandle {
    pdf: Arc<PdfDocument>,
    pages: VecDeque<Page>,
    gate: Arc<tokio::sync::Semaphore>,
    epochs: std::collections::HashMap<(u32, bool), (u64, u64, u64)>,
}

impl OcPdfHandle {
    pub(crate) fn open(bytes: Vec<u8>) -> Result<Self, String> {
        Ok(Self {
            pdf: Arc::new(PdfDocument::open(bytes).map_err(|e| e.to_string())?),
            pages: VecDeque::new(),
            gate: Arc::new(tokio::sync::Semaphore::new(1)),
            epochs: Default::default(),
        })
    }
}

#[class]
impl OcPdfHandle {
    /// Total number of pages in the open document.
    pub fn page_count(&self) -> u32 {
        self.pdf.page_count() as u32
    }

    /// Return widthPt and heightPt for one zero-based page.
    pub fn page_size(&self, index: u32) -> Result<String, String> {
        let size = self
            .pdf
            .page_size(index as usize)
            .map_err(|e| e.to_string())?;
        Ok(json!({"widthPt":size.width_pt, "heightPt":size.height_pt}).to_string())
    }

    /// A superseded zoom request returns zero, never a stale page.
    pub async fn render(
        this: Instance<Self>,
        index: u32,
        zoom: f64,
        dpr: f64,
    ) -> Result<u32, String> {
        if !(0.25..=4.).contains(&zoom) {
            return Err("Expected zoom between 0.25 and 4".into());
        }
        let key = (index, zoom.to_bits(), dpr.to_bits());
        // A thumbnail must not cancel the visible full-size sheet. Identical
        // simultaneous requests may share the result (notably at 25% zoom).
        let lane = (index, zoom == 0.25);
        let (epoch, gate, cached) = this.with_mut(|s| {
            let epoch = s.epochs.entry(lane).or_default();
            if (epoch.1, epoch.2) != (key.1, key.2) {
                *epoch = (epoch.0 + 1, key.1, key.2);
            }
            let hit = s
                .pages
                .iter()
                .position(|p| p.key == key)
                .and_then(|i| s.pages.remove(i))
                .map(|p| {
                    let id = p.frame.id();
                    s.pages.push_front(p);
                    id
                });
            (*epoch, s.gate.clone(), hit)
        });
        if let Some(id) = cached {
            return Ok(id);
        }
        tokio::time::sleep(std::time::Duration::from_millis(64)).await;
        let permit = gate.acquire_owned().await.map_err(|e| e.to_string())?;
        let Some(pdf) =
            this.with(|s| (s.epochs.get(&lane) == Some(&epoch)).then(|| s.pdf.clone()))
        else {
            return Ok(0);
        };
        let page = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            pdf.render_page(index as usize, zoom, dpr)
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        Ok(this.with_mut(|s| {
            if s.epochs.get(&lane) != Some(&epoch) {
                return 0;
            }
            if let Some(page) = s.pages.iter().find(|p| p.key == key) {
                return page.frame.id();
            }
            let bytes = page.pixels.len();
            let frame = NativeFrame::new(ImageSrc::rgba(page.width, page.height, page.pixels));
            let id = frame.id();
            s.pages.push_front(Page { key, bytes, frame });
            let mut used: usize = s.pages.iter().map(|p| p.bytes).sum();
            while used > PAGE_BUDGET && s.pages.len() > 1 {
                used -= s.pages.pop_back().unwrap().bytes;
            }
            id
        }))
    }

    /// Negative page searches the entire document. Rectangles retain PDF's Y-up axis.
    pub async fn search(this: Instance<Self>, query: String, page: i32) -> Result<String, String> {
        let pdf = this.with(|s| s.pdf.clone());
        tokio::task::spawn_blocking(move || {
            let (hits, scanned) = if page < 0 {
                (pdf.search(&query), None)
            } else {
                let index = page as usize;
                let hits = pdf.search_page(index, &query).map_err(|e| e.to_string())?;
                let scanned = pdf.is_scanned_page(index).map_err(|e| e.to_string())?;
                (hits, Some(scanned))
            };
            let hits: Vec<_> = hits
                .into_iter()
                .map(|hit| {
                    let r = hit.rect;
                    json!({"page":hit.page_index, "text":hit.text, "rect":[r.x0,r.y0,r.x1,r.y1]})
                })
                .collect();
            Ok(json!({"scanned":scanned,"hits":hits}).to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Page text and glyphs, top-left points and normalized boxes.
    pub async fn page_text(this: Instance<Self>, page: u32) -> Result<String, String> {
        let pdf = this.with(|s| s.pdf.clone());
        tokio::task::spawn_blocking(move || pdf_text::page_text(&pdf, page as usize))
            .await
            .map_err(|e| e.to_string())?
    }

    /// Search all pages; each hit includes its snippet and line boxes.
    pub async fn search_document(this: Instance<Self>, query: String) -> Result<String, String> {
        let pdf = this.with(|s| s.pdf.clone());
        tokio::task::spawn_blocking(move || pdf_text::search_document(&pdf, &query))
            .await
            .map_err(|e| e.to_string())?
    }
}

/// Two private faces; even identical family names share no global registration.
#[class]
pub struct OcFontSpecimenHandle {
    vault: FontVault,
    keys: [Option<FontKey>; 2],
    frames: [Option<NativeFrame>; 2],
}

impl OcFontSpecimenHandle {
    pub(crate) fn new() -> Self {
        Self {
            vault: FontVault::new(2),
            keys: [None, None],
            frames: [None, None],
        }
    }

    fn load(&mut self, i: usize, bytes: Vec<u8>, face: u32) -> Result<(), String> {
        let key = self.keys.get_mut(i).ok_or("side must be 0 or 1")?;
        if let Some(old) = key.take() {
            self.vault.remove(&old);
        }
        self.frames[i] = None;
        *key = Some(self.vault.insert(
            ScopeId(format!("specimen:{i}")),
            bytes.into(),
            face,
            VariationAxes::default(),
        ));
        Ok(())
    }
}

#[class]
impl OcFontSpecimenHandle {
    /// Load one face into the left (0) or right (1) private font scope.
    pub fn open(&mut self, side: u32, path: String, face: u32) -> Result<(), String> {
        self.load(
            side as usize,
            std::fs::read(path).map_err(|e| e.to_string())?,
            face,
        )
    }

    /// Physical byte digest of the isolated specimen.
    pub fn digest(&self, side: u32) -> Result<String, String> {
        let key = self
            .keys
            .get(side as usize)
            .and_then(Option::as_ref)
            .ok_or("open a face first")?;
        Ok(key.digest.iter().map(|b| format!("{b:02x}")).collect())
    }

    /// Rasterize the sample with only the chosen face, returning a native frame id.
    pub fn render(&mut self, side: u32, sample: String) -> Result<u32, String> {
        let i = side as usize;
        let key = self
            .keys
            .get(i)
            .and_then(Option::as_ref)
            .ok_or("open a face first")?;
        let pic = render_specimen(&mut self.vault, key, &sample)?;
        let frame = NativeFrame::new(ImageSrc::rgba(pic.width, pic.height, pic.pixels));
        let id = frame.id();
        self.frames[i] = Some(frame);
        Ok(id)
    }

    /// Wrapped single-size sample with transparent background for file preview and revision diff.
    pub fn render_sample(
        &mut self,
        side: u32,
        sample: String,
        size: f64,
        width: u32,
        dark: bool,
    ) -> Result<String, String> {
        let i = side as usize;
        let key = self
            .keys
            .get(i)
            .and_then(Option::as_ref)
            .ok_or("open a face first")?;
        let pic = oc_render::font::specimen::render_sample(
            &mut self.vault,
            key,
            &sample,
            size as f32,
            width,
            dark,
        )?;
        let frame = NativeFrame::new(ImageSrc::rgba(pic.width, pic.height, pic.pixels));
        let id = frame.id();
        self.frames[i] = Some(frame);
        Ok(json!({"frame":id,"width":pic.width,"height":pic.height}).to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn raster_cache_and_text_layer() {
        use oc_render::export::{oc_pdf_stream_writer, png};
        let jpeg = png::encode_jpeg_rgba(
            &[255; 16],
            png::PixelSize {
                width: 2,
                height: 2,
            },
            95,
        )
        .unwrap();
        let mut writer = oc_pdf_stream_writer(Vec::new()).unwrap();
        writer.add_page(20., 30., 2, 2, &jpeg).unwrap();
        let handle = Instance::new(OcPdfHandle::open(writer.finish().unwrap()).unwrap());
        assert_eq!(handle.with(OcPdfHandle::page_count), 1);
        let first = OcPdfHandle::render(handle.clone(), 0, 1., 1.)
            .await
            .unwrap();
        assert_ne!(first, 0);
        assert_eq!(
            first,
            OcPdfHandle::render(handle.clone(), 0, 1., 1.)
                .await
                .unwrap()
        );
        let result = OcPdfHandle::search(handle, "纸牌".into(), 0).await.unwrap();
        assert!(result.contains("\"scanned\":true"));
    }

    #[test]
    fn same_face_in_two_scopes_has_independent_lifetime() {
        let mut f = OcFontSpecimenHandle::new();
        let data = include_bytes!("../../../assets/fonts/JetBrainsMono-numeric.ttf");
        for side in 0..2 {
            f.load(side, data.to_vec(), 0).unwrap();
        }
        assert_ne!(f.keys[0], f.keys[1]);
        let a = f.render(0, "123".into()).unwrap();
        let b = f.render(1, "123".into()).unwrap();
        assert_ne!(a, b);
        f.load(0, data.to_vec(), 0).unwrap();
        assert_eq!(b, f.frames[1].as_ref().unwrap().id());
    }
}

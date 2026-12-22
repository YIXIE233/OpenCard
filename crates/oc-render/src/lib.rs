use oc_domain::OcError;
use std::sync::Arc;

pub mod export;
pub mod font;
pub mod painter;
pub mod pdf;
pub mod scene;
pub mod silhouette;
pub mod text;
pub use painter::paint_text_block;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct FontAssetRef {
    pub scope: String,
    pub key: String,
    pub face_index: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ImageAssetRef {
    pub scope: String,
    pub key: String,
}

/// Tightly packed, top-down, straight-alpha RGBA8 pixels.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RgbaImage {
    pub width: u32,
    pub height: u32,
    pub pixels: Arc<[u8]>,
}

#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct ImageStyle {
    pub crop: Option<(f32, f32, f32, f32)>,
    pub pixelated: bool,
    pub context_tint: Option<bool>,
}

pub trait RenderResourcePort: Send + Sync {
    fn font_bytes(&self, asset: &FontAssetRef) -> Result<Arc<[u8]>, OcError>;
    fn image(&self, asset: &ImageAssetRef) -> Result<RgbaImage, OcError>;
    fn svg(&self, _asset: &ImageAssetRef) -> Result<Option<Arc<[u8]>>, OcError> {
        Ok(None)
    }
    fn resolve_binding(&self, _block_id: &str, _expression: &str) -> Option<String> {
        None
    }
    fn image_style(&self, _asset: &ImageAssetRef) -> ImageStyle {
        ImageStyle::default()
    }
    /// Override to route the six slots and grapheme fallback through the font vault.
    fn font_face(
        &self,
        scope: &str,
        request: &text::rich::FontRequest<'_>,
    ) -> Option<text::rich::FontFace> {
        let asset = FontAssetRef {
            scope: scope.into(),
            key: request.family.into(),
            face_index: 0,
        };
        self.font_bytes(&asset)
            .ok()
            .map(|bytes| text::rich::FontFace::new(bytes, asset.face_index))
    }
}

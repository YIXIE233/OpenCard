use oc_domain::OcError;
use std::sync::Arc;

pub mod font;
pub mod silhouette;
pub mod text;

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

pub trait RenderResourcePort: Send + Sync {
    fn font_bytes(&self, asset: &FontAssetRef) -> Result<Arc<[u8]>, OcError>;
    fn image(&self, asset: &ImageAssetRef) -> Result<RgbaImage, OcError>;
}

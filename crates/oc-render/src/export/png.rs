//! Single-face raster export: rounded DPI dimensions, symmetric bleed, PNG
//! alpha preservation, and white-prefilled quality-controlled JPEG.
use crate::{RenderResourcePort, painter::ViewportRenderer, scene::Proof, text::rich::RichMode};
use image::ExtendedColorType;
use image::ImageEncoder;
use image::codecs::{jpeg::JpegEncoder, png::PngEncoder};
use tiny_skia::Pixmap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PixelSize {
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FaceExportSize {
    pub width_mm: f64,
    pub height_mm: f64,
    pub bleed_mm: f64,
    pub dpi: f64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RasterExportError {
    InvalidGeometry,
    TooLarge,
    BufferSizeMismatch,
    Encode(String),
}

impl std::fmt::Display for RasterExportError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidGeometry => {
                f.write_str("face geometry and DPI must be positive finite values")
            }
            Self::TooLarge => f.write_str("raster output exceeds pixel budget"),
            Self::BufferSizeMismatch => f.write_str("RGBA buffer does not match image dimensions"),
            Self::Encode(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for RasterExportError {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FaceFormat {
    Png,
    Jpeg,
}

/// Replay into an enlarged viewport, not a transparent border around a clipped
/// image: overshooting objects and the face background must cover the bleed.
pub fn render_face(
    proof: &Proof,
    port: &dyn RenderResourcePort,
    dpi: f64,
    bleed_mm: f64,
    slots: bool,
) -> Result<Pixmap, RasterExportError> {
    raster_face(proof, port, dpi, bleed_mm, slots, false)
}

fn raster_face(
    proof: &Proof,
    port: &dyn RenderResourcePort,
    dpi: f64,
    bleed_mm: f64,
    slots: bool,
    white: bool,
) -> Result<Pixmap, RasterExportError> {
    let size = face_pixel_size(FaceExportSize {
        width_mm: proof.scene.width,
        height_mm: proof.scene.height,
        bleed_mm,
        dpi,
    })?;
    let painter = ViewportRenderer::new(dpi, 1.0)
        .map_err(|_| RasterExportError::InvalidGeometry)?
        .with_bleed(bleed_mm as f32)
        .with_white_prefill(white)
        .with_editor_overlays(slots);
    let frozen;
    let proof = if proof.mode != RichMode::Print || proof.text.is_empty() {
        frozen = proof
            .clone()
            .prepare_text(port, RichMode::Print)
            .map_err(RasterExportError::Encode)?;
        &frozen
    } else {
        proof
    };
    let mut image = Pixmap::new(size.width, size.height).ok_or(RasterExportError::TooLarge)?;
    for y in (0..size.height).step_by(512) {
        for x in (0..size.width).step_by(512) {
            let (w, h) = ((size.width - x).min(512), (size.height - y).min(512));
            let tile = painter
                .render_tile(proof, port, "project", x, y, w, h, &[])
                .map_err(|err| RasterExportError::Encode(err.into()))?
                .composite()
                .ok_or(RasterExportError::TooLarge)?;
            for (dy, row) in tile.data().chunks_exact(w as usize * 4).enumerate() {
                let start = ((y as usize + dy) * size.width as usize + x as usize) * 4;
                image.data_mut()[start..start + row.len()].copy_from_slice(row);
            }
        }
    }
    Ok(image)
}

pub fn export_face(
    proof: &Proof,
    port: &dyn RenderResourcePort,
    dpi: f64,
    bleed_mm: f64,
    slots: bool,
    format: FaceFormat,
) -> Result<Vec<u8>, RasterExportError> {
    let pix = raster_face(
        proof,
        port,
        dpi,
        bleed_mm,
        slots,
        format == FaceFormat::Jpeg,
    )?;
    let size = PixelSize {
        width: pix.width(),
        height: pix.height(),
    };
    let rgba = pixmap_rgba(&pix);
    match format {
        FaceFormat::Png => encode_png_rgba(&rgba, size),
        FaceFormat::Jpeg => encode_jpeg_rgba(&rgba, size, 95),
    }
}

pub fn face_pixel_size(size: FaceExportSize) -> Result<PixelSize, RasterExportError> {
    if !size.width_mm.is_finite()
        || !size.height_mm.is_finite()
        || !size.bleed_mm.is_finite()
        || !size.dpi.is_finite()
        || size.width_mm <= 0.0
        || size.height_mm <= 0.0
        || size.bleed_mm < 0.0
        || size.dpi <= 0.0
    {
        return Err(RasterExportError::InvalidGeometry);
    }
    let factor = size.dpi / 25.4;
    let width = ((size.width_mm + 2.0 * size.bleed_mm) * factor).round();
    let height = ((size.height_mm + 2.0 * size.bleed_mm) * factor).round();
    if width < 1.0
        || height < 1.0
        || width > 8192.0
        || height > 8192.0
        || width * height > 20_000_000.0
    {
        return Err(RasterExportError::TooLarge);
    }
    Ok(PixelSize {
        width: width as u32,
        height: height as u32,
    })
}

/// Adds pixel bleed around an RGBA image. Transparent is preserved for PNG;
/// JPEG callers request opaque white before encoding.
pub fn add_bleed(
    pixels: &[u8],
    width: u32,
    height: u32,
    bleed_px: u32,
    white_prefill: bool,
) -> Result<(PixelSize, Vec<u8>), RasterExportError> {
    let required = u64::from(width) * u64::from(height) * 4;
    if required != pixels.len() as u64 || width == 0 || height == 0 {
        return Err(RasterExportError::BufferSizeMismatch);
    }
    let out_w = width
        .checked_add(bleed_px.saturating_mul(2))
        .ok_or(RasterExportError::TooLarge)?;
    let out_h = height
        .checked_add(bleed_px.saturating_mul(2))
        .ok_or(RasterExportError::TooLarge)?;
    if out_w > 8192 || out_h > 8192 || u64::from(out_w) * u64::from(out_h) > 20_000_000 {
        return Err(RasterExportError::TooLarge);
    }
    let fill = if white_prefill {
        [255, 255, 255, 255]
    } else {
        [0, 0, 0, 0]
    };
    let mut output = vec![0u8; out_w as usize * out_h as usize * 4];
    if white_prefill {
        for px in output.chunks_exact_mut(4) {
            px.copy_from_slice(&fill);
        }
    }
    for y in 0..height {
        let src = y as usize * width as usize * 4;
        let dst = ((y + bleed_px) as usize * out_w as usize + bleed_px as usize) * 4;
        output[dst..dst + width as usize * 4]
            .copy_from_slice(&pixels[src..src + width as usize * 4]);
    }
    Ok((
        PixelSize {
            width: out_w,
            height: out_h,
        },
        output,
    ))
}

/// Converts a premultiplied tiny-skia pixmap to straight-alpha RGBA8.
pub fn pixmap_rgba(pixmap: &Pixmap) -> Vec<u8> {
    let mut rgba = Vec::with_capacity(pixmap.data().len());
    for px in pixmap.pixels() {
        let alpha = px.alpha();
        if alpha == 0 {
            rgba.extend_from_slice(&[0, 0, 0, 0]);
        } else {
            let unpremul = |channel: u8| {
                ((u16::from(channel) * 255 + u16::from(alpha) / 2) / u16::from(alpha)).min(255)
                    as u8
            };
            rgba.extend_from_slice(&[
                unpremul(px.red()),
                unpremul(px.green()),
                unpremul(px.blue()),
                alpha,
            ]);
        }
    }
    rgba
}

pub fn encode_png_rgba(pixels: &[u8], size: PixelSize) -> Result<Vec<u8>, RasterExportError> {
    if pixels.len() != size.width as usize * size.height as usize * 4 {
        return Err(RasterExportError::BufferSizeMismatch);
    }
    let mut output = Vec::new();
    PngEncoder::new(&mut output)
        .write_image(pixels, size.width, size.height, ExtendedColorType::Rgba8)
        .map_err(|error| RasterExportError::Encode(error.to_string()))?;
    Ok(output)
}

pub fn encode_jpeg_rgba(
    pixels: &[u8],
    size: PixelSize,
    quality: u8,
) -> Result<Vec<u8>, RasterExportError> {
    if pixels.len() != size.width as usize * size.height as usize * 4 {
        return Err(RasterExportError::BufferSizeMismatch);
    }
    let mut rgb = Vec::with_capacity(size.width as usize * size.height as usize * 3);
    for px in pixels.chunks_exact(4) {
        let a = u16::from(px[3]);
        let blend = |channel: u8| ((u16::from(channel) * a + 255 * (255 - a) + 127) / 255) as u8;
        rgb.extend_from_slice(&[blend(px[0]), blend(px[1]), blend(px[2])]);
    }
    let mut output = Vec::new();
    JpegEncoder::new_with_quality(&mut output, quality.clamp(1, 100))
        .encode(&rgb, size.width, size.height, ExtendedColorType::Rgb8)
        .map_err(|error| RasterExportError::Encode(error.to_string()))?;
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dimensions_include_bleed_and_round_to_nearest_px() {
        let size = face_pixel_size(FaceExportSize {
            width_mm: 63.0,
            height_mm: 88.0,
            bleed_mm: 3.0,
            dpi: 300.0,
        })
        .unwrap();
        assert_eq!(
            size,
            PixelSize {
                width: 815,
                height: 1110
            }
        );
    }

    #[test]
    fn bleed_copies_center_and_keeps_transparent_or_white_border() {
        let source = [10, 20, 30, 255];
        let (size, clear) = add_bleed(&source, 1, 1, 1, false).unwrap();
        let (white_size, white) = add_bleed(&source, 1, 1, 1, true).unwrap();
        assert_eq!(
            size,
            PixelSize {
                width: 3,
                height: 3
            }
        );
        assert_eq!(white_size, size);
        assert_eq!(&clear[16..20], &source);
        assert_eq!(&clear[0..4], &[0, 0, 0, 0]);
        assert_eq!(&white[0..4], &[255, 255, 255, 255]);
    }

    #[test]
    fn encoders_round_trip_dimensions() {
        let size = PixelSize {
            width: 2,
            height: 2,
        };
        let rgba = [200, 40, 20, 255].repeat(4);
        let png = encode_png_rgba(&rgba, size).unwrap();
        let jpeg = encode_jpeg_rgba(&rgba, size, 95).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        assert!(jpeg.starts_with(&[0xff, 0xd8]));
    }
}

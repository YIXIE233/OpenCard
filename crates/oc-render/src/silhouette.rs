use crate::RgbaImage;
use lru::LruCache;
use std::num::NonZeroUsize;
use std::sync::Arc;

pub const SHADOW_BLUR_MAX_DEVICE_PIXELS: f32 = 16.0;
const OUTLINE_MAX_STAMPS: usize = 128;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct MaskKey {
    digest: [u8; 32],
    width: u32,
    height: u32,
    radius: u32,
    sx: u32,
    sy: u32,
}

#[derive(Debug)]
pub struct RingMaskCache {
    masks: LruCache<MaskKey, Arc<[u8]>>,
}

impl RingMaskCache {
    pub fn new(capacity: usize) -> Self {
        Self {
            masks: LruCache::new(NonZeroUsize::new(capacity.max(1)).unwrap()),
        }
    }

    pub fn len(&self) -> usize {
        self.masks.len()
    }
}

pub fn oc_ring_outline(
    source: &RgbaImage,
    radius: f32,
    sx: f32,
    sy: f32,
    color: [u8; 4],
    cache: &mut RingMaskCache,
) -> Result<RgbaImage, String> {
    validate_image(source)?;
    if radius <= 0.0 || !radius.is_finite() {
        return Err("outline radius must be finite and positive".into());
    }
    let sx = sx.abs().max(0.0001);
    let sy = sy.abs().max(0.0001);
    let key = mask_key(source, radius, sx, sy);
    let mask = if let Some(mask) = cache.masks.get(&key) {
        mask.clone()
    } else {
        let mask: Arc<[u8]> = Arc::from(ring_alpha(source, radius, sx, sy)?);
        cache.masks.put(key, mask.clone());
        mask
    };
    let pad_x = (radius * sx).ceil() as u32 + 2;
    let pad_y = (radius * sy).ceil() as u32 + 2;
    let width = source.width + pad_x * 2;
    let height = source.height + pad_y * 2;
    Ok(tint_mask(width, height, &mask, color))
}

pub fn oc_silhouette_shadow(
    source: &RgbaImage,
    blur: f32,
    offset_x: f32,
    offset_y: f32,
    sx: f32,
    sy: f32,
    color: [u8; 4],
) -> Result<RgbaImage, String> {
    validate_image(source)?;
    if blur <= 0.0 || !blur.is_finite() {
        return Err("shadow blur must be finite and positive".into());
    }
    let sx = sx.abs().max(0.0001);
    let sy = sy.abs().max(0.0001);
    let blur_px = blur * (sx * sy).sqrt();
    let downscale = (SHADOW_BLUR_MAX_DEVICE_PIXELS / blur_px).min(1.0);
    let pad_x = (blur * 1.5 * sx).ceil() as u32 + (offset_x.abs() * sx).ceil() as u32;
    let pad_y = (blur * 1.5 * sy).ceil() as u32 + (offset_y.abs() * sy).ceil() as u32;
    let width = source.width + pad_x * 2;
    let height = source.height + pad_y * 2;
    let small_w = ((width as f32 * downscale).ceil() as u32).max(1);
    let small_h = ((height as f32 * downscale).ceil() as u32).max(1);
    let mut full = vec![0.0; (width * height) as usize];
    draw_source_alpha(
        source,
        &mut full,
        width,
        height,
        pad_x as f32 + offset_x * sx,
        pad_y as f32 + offset_y * sy,
    );
    let mut alpha = downsample(&full, width, height, small_w, small_h, downscale);
    let sigma = blur_px * 0.5 * downscale;
    let radius = (sigma * 1.732).ceil().max(1.0) as usize;
    for _ in 0..3 {
        alpha = box_blur(&alpha, small_w as usize, small_h as usize, radius);
    }
    let mut full = vec![0; (width * height) as usize];
    for y in 0..height {
        for x in 0..width {
            let source_x = (x as f32 + 0.5) * downscale - 0.5;
            let source_y = (y as f32 + 0.5) * downscale - 0.5;
            full[(y * width + x) as usize] =
                sample_grid(&alpha, small_w, small_h, source_x, source_y);
        }
    }
    Ok(tint_mask(width, height, &full, color))
}

fn ring_alpha(source: &RgbaImage, radius: f32, sx: f32, sy: f32) -> Result<Vec<u8>, String> {
    let pad_x = (radius * sx).ceil() as u32 + 2;
    let pad_y = (radius * sy).ceil() as u32 + 2;
    let width = source.width + pad_x * 2;
    let height = source.height + pad_y * 2;
    let Some((min_x, min_y, max_x, max_y)) = alpha_bounds(source) else {
        return Ok(vec![0; (width * height) as usize]);
    };
    let stamps = (std::f32::consts::TAU * radius * sx.max(sy))
        .ceil()
        .clamp(8.0, OUTLINE_MAX_STAMPS as f32) as usize;
    let mut out = vec![0.0f32; (width * height) as usize];
    for stamp in 0..stamps {
        let angle = std::f32::consts::TAU * stamp as f32 / stamps as f32;
        let dx = radius * sx * angle.cos();
        let dy = radius * sy * angle.sin();
        let left = (min_x as f32 + pad_x as f32 + dx - 1.0).floor().max(0.0) as u32;
        let right = (max_x as f32 + pad_x as f32 + dx + 1.0)
            .ceil()
            .min(width.saturating_sub(1) as f32) as u32;
        let top = (min_y as f32 + pad_y as f32 + dy - 1.0).floor().max(0.0) as u32;
        let bottom = (max_y as f32 + pad_y as f32 + dy + 1.0)
            .ceil()
            .min(height.saturating_sub(1) as f32) as u32;
        for y in top..=bottom {
            for x in left..=right {
                let source_x = x as f32 - pad_x as f32 - dx;
                let source_y = y as f32 - pad_y as f32 - dy;
                let alpha = sample_source_alpha(source, source_x, source_y);
                let index = (y * width + x) as usize;
                out[index] = out[index] + alpha * (1.0 - out[index]);
            }
        }
    }
    Ok(out.into_iter().map(to_byte).collect())
}

fn alpha_bounds(source: &RgbaImage) -> Option<(u32, u32, u32, u32)> {
    let mut min_x = source.width;
    let mut min_y = source.height;
    let mut max_x = 0;
    let mut max_y = 0;
    let mut found = false;
    for y in 0..source.height {
        for x in 0..source.width {
            if alpha_at(source, x, y) > 0.0 {
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x);
                max_y = max_y.max(y);
                found = true;
            }
        }
    }
    found.then_some((min_x, min_y, max_x, max_y))
}

fn sample_source_alpha(source: &RgbaImage, x: f32, y: f32) -> f32 {
    sample_bilinear(x, y, source.width, source.height, |px, py| {
        alpha_at(source, px, py)
    })
}

fn sample_grid(data: &[f32], width: u32, height: u32, x: f32, y: f32) -> u8 {
    to_byte(sample_bilinear(x, y, width, height, |px, py| {
        data[(py * width + px) as usize]
    }))
}

fn draw_source_alpha(
    source: &RgbaImage,
    target: &mut [f32],
    width: u32,
    height: u32,
    left: f32,
    top: f32,
) {
    for y in 0..source.height {
        for x in 0..source.width {
            let alpha = alpha_at(source, x, y);
            let px = left + x as f32;
            let py = top + y as f32;
            let ix = px.floor() as i32;
            let iy = py.floor() as i32;
            for (dx, wx) in [(0, 1.0 - (px - px.floor())), (1, px - px.floor())] {
                for (dy, wy) in [(0, 1.0 - (py - py.floor())), (1, py - py.floor())] {
                    let tx = ix + dx;
                    let ty = iy + dy;
                    if tx >= 0 && ty >= 0 && tx < width as i32 && ty < height as i32 {
                        let index = (ty as u32 * width + tx as u32) as usize;
                        let coverage = alpha * wx * wy;
                        target[index] += coverage * (1.0 - target[index]);
                    }
                }
            }
        }
    }
}

fn downsample(
    full: &[f32],
    width: u32,
    height: u32,
    small_w: u32,
    small_h: u32,
    scale: f32,
) -> Vec<f32> {
    let mut small = vec![0.0; (small_w * small_h) as usize];
    for y in 0..small_h {
        let y0 = (y as f32 / scale).floor() as u32;
        let y1 = (((y + 1) as f32 / scale).ceil() as u32).min(height);
        for x in 0..small_w {
            let x0 = (x as f32 / scale).floor() as u32;
            let x1 = (((x + 1) as f32 / scale).ceil() as u32).min(width);
            let mut sum = 0.0;
            let mut count = 0usize;
            for py in y0.min(height)..y1.max(y0 + 1).min(height) {
                for px in x0.min(width)..x1.max(x0 + 1).min(width) {
                    sum += full[(py * width + px) as usize];
                    count += 1;
                }
            }
            small[(y * small_w + x) as usize] = if count == 0 { 0.0 } else { sum / count as f32 };
        }
    }
    small
}

fn sample_bilinear(
    x: f32,
    y: f32,
    width: u32,
    height: u32,
    mut get: impl FnMut(u32, u32) -> f32,
) -> f32 {
    let x0 = x.floor();
    let y0 = y.floor();
    let fx = x - x0;
    let fy = y - y0;
    let sample = |px: i32, py: i32, get: &mut dyn FnMut(u32, u32) -> f32| {
        if px < 0 || py < 0 || px as u32 >= width || py as u32 >= height {
            0.0
        } else {
            get(px as u32, py as u32)
        }
    };
    let a = sample(x0 as i32, y0 as i32, &mut get);
    let b = sample(x0 as i32 + 1, y0 as i32, &mut get);
    let c = sample(x0 as i32, y0 as i32 + 1, &mut get);
    let d = sample(x0 as i32 + 1, y0 as i32 + 1, &mut get);
    a * (1.0 - fx) * (1.0 - fy) + b * fx * (1.0 - fy) + c * (1.0 - fx) * fy + d * fx * fy
}

fn box_blur(input: &[f32], width: usize, height: usize, radius: usize) -> Vec<f32> {
    let span = radius.saturating_mul(2).saturating_add(1);
    let mut horizontal = vec![0.0; input.len()];
    let mut output = vec![0.0; input.len()];
    for y in 0..height {
        let mut sum = 0.0;
        for x in 0..=radius.min(width.saturating_sub(1)) {
            sum += input[y * width + x];
        }
        for x in 0..width {
            horizontal[y * width + x] = sum / span as f32;
            if x + radius + 1 < width {
                sum += input[y * width + x + radius + 1];
            }
            if x >= radius {
                sum -= input[y * width + x - radius];
            }
        }
    }
    for x in 0..width {
        let mut sum = 0.0;
        for y in 0..=radius.min(height.saturating_sub(1)) {
            sum += horizontal[y * width + x];
        }
        for y in 0..height {
            output[y * width + x] = sum / span as f32;
            if y + radius + 1 < height {
                sum += horizontal[(y + radius + 1) * width + x];
            }
            if y >= radius {
                sum -= horizontal[(y - radius) * width + x];
            }
        }
    }
    output
}

fn mask_key(source: &RgbaImage, radius: f32, sx: f32, sy: f32) -> MaskKey {
    let mut alpha = Vec::with_capacity((source.width * source.height) as usize);
    for pixel in source.pixels.chunks_exact(4) {
        alpha.push(pixel[3]);
    }
    MaskKey {
        digest: *blake3::hash(&alpha).as_bytes(),
        width: source.width,
        height: source.height,
        radius: radius.to_bits(),
        sx: sx.to_bits(),
        sy: sy.to_bits(),
    }
}

fn alpha_at(image: &RgbaImage, x: u32, y: u32) -> f32 {
    if x >= image.width || y >= image.height {
        return 0.0;
    }
    image.pixels[((y * image.width + x) * 4 + 3) as usize] as f32 / 255.0
}

fn tint_mask(width: u32, height: u32, mask: &[u8], color: [u8; 4]) -> RgbaImage {
    let mut pixels = vec![0; mask.len() * 4];
    for (index, alpha) in mask.iter().enumerate() {
        let alpha = (*alpha as u16 * color[3] as u16 / 255) as u8;
        pixels[index * 4] = color[0];
        pixels[index * 4 + 1] = color[1];
        pixels[index * 4 + 2] = color[2];
        pixels[index * 4 + 3] = alpha;
    }
    RgbaImage {
        width,
        height,
        pixels: Arc::from(pixels),
    }
}

fn validate_image(image: &RgbaImage) -> Result<(), String> {
    let expected = image.width as usize * image.height as usize * 4;
    if image.pixels.len() != expected {
        return Err("RGBA image byte length does not match dimensions".into());
    }
    Ok(())
}

fn to_byte(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image(width: u32, height: u32, x: u32, y: u32, alpha: u8) -> RgbaImage {
        let mut pixels = vec![0; (width * height * 4) as usize];
        let at = ((y * width + x) * 4) as usize;
        pixels[at..at + 4].copy_from_slice(&[255, 255, 255, alpha]);
        RgbaImage {
            width,
            height,
            pixels: Arc::from(pixels),
        }
    }

    #[test]
    fn ring_preserves_soft_alpha_and_has_a_round_dot_footprint() {
        let source = image(1, 1, 0, 0, 64);
        let mut cache = RingMaskCache::new(4);
        let outline =
            oc_ring_outline(&source, 8.0, 1.0, 1.0, [20, 30, 40, 255], &mut cache).unwrap();
        let max_alpha = outline
            .pixels
            .chunks_exact(4)
            .map(|pixel| pixel[3])
            .max()
            .unwrap();
        assert!((0.23..=0.35).contains(&(max_alpha as f32 / 255.0)));
        let at = |x: u32, y: u32| outline.pixels[((y * outline.width + x) * 4 + 3) as usize];
        let center_x = outline.width / 2;
        let center_y = outline.height / 2;
        assert!(at(center_x, center_y - 8) > 0);
        assert!(at(center_x - 8, center_y) > 0);
        assert_eq!(at(0, 0), 0);
        assert_eq!(cache.len(), 1);
        let _ = oc_ring_outline(&source, 8.0, 1.0, 1.0, [200, 1, 2, 255], &mut cache).unwrap();
        assert_eq!(cache.len(), 1);
    }

    #[test]
    fn shadow_is_soft_tinted_and_capped_for_large_blurs() {
        let mut pixels = vec![0; 32 * 32 * 4];
        for pixel in pixels.chunks_exact_mut(4) {
            pixel.copy_from_slice(&[255, 255, 255, 255]);
        }
        let source = RgbaImage {
            width: 32,
            height: 32,
            pixels: Arc::from(pixels),
        };
        let shadow =
            oc_silhouette_shadow(&source, 80.0, 2.0, -1.0, 1.0, 1.0, [10, 20, 30, 200]).unwrap();
        assert!(shadow.width > source.width && shadow.height > source.height);
        let max_alpha = shadow
            .pixels
            .chunks_exact(4)
            .map(|pixel| pixel[3])
            .max()
            .unwrap();
        assert!(max_alpha > 0 && max_alpha <= 200);
        assert_eq!(&shadow.pixels[0..3], &[10, 20, 30]);
    }
}

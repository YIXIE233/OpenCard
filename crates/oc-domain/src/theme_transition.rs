//! Exact CSS color transition lanes plus pure color sampling used by phase images.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TransitionLane { Continuous, HalfwaySnap }

pub const CONTINUOUS_COLOR_TOKENS: [&str; 34] = [
    "--oc-scrollbar-thumb", "--oc-scrollbar-thumb-hover", "--oc-bg-base", "--oc-bg-surface",
    "--oc-bg-block", "--oc-bg-raised", "--oc-bg-hover", "--oc-bg-active", "--oc-bg-selected",
    "--oc-bg-input", "--oc-bg-accent", "--oc-bg-accent-hover", "--oc-bg-accent-subtle",
    "--oc-bg-danger-subtle", "--oc-bg-warning-subtle", "--oc-bg-success-subtle", "--oc-bg-glass",
    "--oc-bg-modal-backdrop", "--oc-border-default", "--oc-border-muted", "--oc-border-strong",
    "--oc-border-accent", "--oc-diff-added-border", "--oc-diff-removed-border", "--oc-diff-changed-border",
    "--oc-diff-divider", "--oc-accent", "--oc-accent-neighbor", "--oc-accent-glow", "--oc-danger",
    "--oc-inline-key-highlight", "--oc-inline-key-lowlight", "--oc-color-channel-handle-border-color",
    "--oc-data-grid-bg-inherited",
];

pub const HALFWAY_SNAP_COLOR_TOKENS: [&str; 33] = [
    "--oc-accent-fg", "--oc-fg-default", "--oc-fg-muted", "--oc-fg-subtle", "--oc-fg-disabled",
    "--oc-fg-accent", "--oc-fg-success", "--oc-fg-warning", "--oc-fg-danger", "--oc-icon-default",
    "--oc-icon-muted", "--oc-icon-accent", "--oc-icon-success", "--oc-icon-warning", "--oc-icon-danger",
    "--oc-icon-file-opencard", "--oc-icon-file-json", "--oc-icon-file-markdown", "--oc-icon-file-typescript",
    "--oc-icon-file-javascript", "--oc-icon-file-vue", "--oc-icon-file-html", "--oc-icon-file-css",
    "--oc-icon-file-image", "--oc-icon-file-config", "--oc-icon-folder", "--oc-icon-block-text",
    "--oc-icon-block-markdown", "--oc-icon-block-image", "--oc-icon-block-qrcode", "--oc-icon-block-shape",
    "--oc-icon-block-simple-container", "--oc-icon-block-flow-container",
];

pub fn transition_lane(token: &str) -> Option<TransitionLane> {
    if CONTINUOUS_COLOR_TOKENS.contains(&token) { Some(TransitionLane::Continuous) }
    else if HALFWAY_SNAP_COLOR_TOKENS.contains(&token) { Some(TransitionLane::HalfwaySnap) }
    else { None }
}

fn bezier(a: f64, b: f64, t: f64) -> f64 {
    3.0 * (1.0 - t).powi(2) * t * a + 3.0 * (1.0 - t) * t.powi(2) * b + t.powi(3)
}

fn ease_cubic_bezier(x: f64, x1: f64, y1: f64, x2: f64, y2: f64) -> f64 {
    let (mut low, mut high) = (0.0, 1.0);
    for _ in 0..32 {
        let t = (low + high) * 0.5;
        if bezier(x1, x2, t) < x { low = t; } else { high = t; }
    }
    bezier(y1, y2, (low + high) * 0.5)
}

/// 48 inclusive samples for the baseline `cubic-bezier(0.2, 0, 0, 1)` transition.
pub fn sample_transition_colors(from: [u8; 4], to: [u8; 4]) -> [[u8; 4]; 48] {
    std::array::from_fn(|index| {
        let t = ease_cubic_bezier(index as f64 / 47.0, 0.2, 0.0, 0.0, 1.0);
        std::array::from_fn(|channel| {
            (from[channel] as f64 + (to[channel] as f64 - from[channel] as f64) * t)
                .round().clamp(0.0, 255.0) as u8
        })
    })
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct OklabColor { pub l: f64, pub a: f64, pub b: f64 }

fn srgb_to_linear(channel: f64) -> f64 {
    let value = channel.clamp(0.0, 1.0);
    if value <= 0.04045 { value / 12.92 } else { ((value + 0.055) / 1.055).powf(2.4) }
}

fn linear_to_srgb(channel: f64) -> u8 {
    let value = if channel <= 0.0031308 { channel * 12.92 }
        else { 1.055 * channel.max(0.0).powf(1.0 / 2.4) - 0.055 };
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

pub fn rgb_to_oklab(rgb: [u8; 3]) -> OklabColor {
    let r = srgb_to_linear(rgb[0] as f64 / 255.0);
    let g = srgb_to_linear(rgb[1] as f64 / 255.0);
    let b = srgb_to_linear(rgb[2] as f64 / 255.0);
    let l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b).cbrt();
    let m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b).cbrt();
    let s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b).cbrt();
    OklabColor { l: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s }
}

pub fn oklab_to_rgb(color: OklabColor) -> [u8; 3] {
    let l = color.l + 0.3963377774 * color.a + 0.2158037573 * color.b;
    let m = color.l - 0.1055613458 * color.a - 0.0638541728 * color.b;
    let s = color.l - 0.0894841775 * color.a - 1.2914855480 * color.b;
    let l = l * l * l;
    let m = m * m * m;
    let s = s * s * s;
    [
        linear_to_srgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        linear_to_srgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        linear_to_srgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    ]
}

pub fn cyclic_oklab_palette(stops: &[OklabColor]) -> [[u8; 4]; 256] {
    std::array::from_fn(|index| {
        let rgb = if stops.is_empty() { [0, 0, 0] } else if stops.len() == 1 {
            oklab_to_rgb(stops[0])
        } else {
            let position = index as f64 * stops.len() as f64 / 256.0;
            let left = position.floor() as usize % stops.len();
            let right = (left + 1) % stops.len();
            let amount = position.fract();
            let first = stops[left];
            let second = stops[right];
            oklab_to_rgb(OklabColor {
                l: first.l + (second.l - first.l) * amount,
                a: first.a + (second.a - first.a) * amount,
                b: first.b + (second.b - first.b) * amount,
            })
        };
        [rgb[0], rgb[1], rgb[2], 255]
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PhasePixel { pub r: u8, pub g: u8, pub b: u8, pub alpha: u8 }

pub fn sample_phase_pixel(luma: f32, phase: f32, brightness: f32, span: f32,
    palette: &[[u8; 4]; 256]) -> PhasePixel
{
    let coordinate = (luma * span - phase).rem_euclid(1.0);
    let color = palette[((coordinate * 256.0).floor() as usize).min(255)];
    let gain = if brightness.is_finite() { brightness.clamp(0.72, 1.18) } else { 1.0 };
    let alpha_unit = luma.clamp(0.0, 1.0);
    let alpha = if alpha_unit <= 0.02 { 0.0 } else if alpha_unit >= 0.98 { 1.0 }
        else { let t = (alpha_unit - 0.02) / 0.96; t * t * (3.0 - 2.0 * t) };
    PhasePixel { r: (color[0] as f32 * gain).round().clamp(0.0, 255.0) as u8,
        g: (color[1] as f32 * gain).round().clamp(0.0, 255.0) as u8,
        b: (color[2] as f32 * gain).round().clamp(0.0, 255.0) as u8,
        alpha: (alpha * 255.0).round() as u8 }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn css_transition_sets_are_disjoint_and_have_exact_sizes() {
        assert_eq!(CONTINUOUS_COLOR_TOKENS.len(), 34);
        assert_eq!(HALFWAY_SNAP_COLOR_TOKENS.len(), 33);
        for token in CONTINUOUS_COLOR_TOKENS { assert_eq!(transition_lane(token), Some(TransitionLane::Continuous)); }
        for token in HALFWAY_SNAP_COLOR_TOKENS { assert_eq!(transition_lane(token), Some(TransitionLane::HalfwaySnap)); }
    }
    #[test]
    fn transition_sampling_has_exact_endpoints() {
        let values = sample_transition_colors([0, 10, 20, 255], [255, 240, 230, 0]);
        assert_eq!(values[0], [0, 10, 20, 255]);
        assert_eq!(values[47], [255, 240, 230, 0]);
    }
    #[test]
    fn oklab_palette_is_cyclic_and_phase_alpha_is_antialiased() {
        let stops = [rgb_to_oklab([255, 0, 0]), rgb_to_oklab([0, 0, 255])];
        let palette = cyclic_oklab_palette(&stops);
        assert_eq!(palette.len(), 256);
        assert_eq!(oklab_to_rgb(rgb_to_oklab([50, 120, 200])), [50, 120, 200]);
        assert_eq!(sample_phase_pixel(0.0, 0.0, 1.0, 1.0, &palette).alpha, 0);
        assert_eq!(sample_phase_pixel(1.0, 0.0, 1.0, 1.0, &palette).alpha, 255);
    }
}

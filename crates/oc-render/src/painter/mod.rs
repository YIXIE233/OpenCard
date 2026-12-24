//! Deterministic tiny-skia painting shared by the viewport and print exporters.
mod image;
pub use image::render_svg;
pub mod ocstate;
mod shape;
mod text_block;
pub mod viewport;

use oc_domain::card::{CardBlock, CardStoredValue};
use tiny_skia::{Color, GradientStop, LinearGradient, Paint, Point, SpreadMode, Transform};

pub use text_block::{layout_text_block, paint_text_block};
pub use viewport::{RenderTile, ViewportRenderer};

pub(crate) fn field<'a>(block: &'a CardBlock, key: &str) -> &'a str {
    match block.fields.get(key) {
        Some(CardStoredValue::String(value)) => value,
        _ => "",
    }
}

pub(crate) fn length(expr: &str, span: f32, default: f32) -> f32 {
    let value = oc_domain::geometry::evaluate_render_length(expr, span as f64, default as f64);
    if value.is_finite() {
        value as f32
    } else {
        default
    }
}

pub(crate) fn color(value: &str) -> Option<Color> {
    let value = value.trim();
    if !value.is_ascii() || value.eq_ignore_ascii_case("transparent") {
        return None;
    }
    let c = value.parse::<svgtypes::Color>().ok()?;
    Some(Color::from_rgba8(c.red, c.green, c.blue, c.alpha))
}

fn paint_style(value: &str, w: f32, h: f32) -> Option<Paint<'static>> {
    let mut paint = Paint::default();
    if let Some(solid) = color(value) {
        paint.set_color(solid);
        return Some(paint);
    }
    let source = value.trim().to_ascii_lowercase();
    let body = source.strip_prefix("linear-gradient(")?.strip_suffix(')')?;
    let mut depth = 0i32;
    let mut parts: Vec<_> = body
        .split(|c| {
            match c {
                '(' => depth += 1,
                ')' => depth -= 1,
                _ => {}
            }
            c == ',' && depth == 0
        })
        .map(str::trim)
        .collect();
    let first = *parts.first()?;
    let angle = match first {
        "to right" => Some(90.0),
        "to left" => Some(270.0),
        "to top" => Some(0.0),
        "to bottom" => Some(180.0),
        _ => first.trim_end_matches("deg").parse::<f32>().ok(),
    };
    if angle.is_some() {
        parts.remove(0);
    }
    if parts.len() < 2 {
        return None;
    }
    let (sy, sx) = (angle.unwrap_or(180.0) - 90.0).to_radians().sin_cos();
    let half = (w * sx.abs() + h * sy.abs()) * 0.5;
    let point = |d: f32| Point::from_xy(w * 0.5 + d * sx, h * 0.5 + d * sy);
    let stops = parts
        .iter()
        .enumerate()
        .filter_map(|(i, part)| {
            let (name, pos) = part
                .rsplit_once(' ')
                .and_then(|(s, v)| Some((s, v.strip_suffix('%')?.parse::<f32>().ok()? / 100.0)))
                .unwrap_or((part, i as f32 / (parts.len() - 1) as f32));
            let c = if name == "transparent" {
                Color::TRANSPARENT
            } else {
                color(name)?
            };
            Some(GradientStop::new(pos.clamp(0.0, 1.0), c))
        })
        .collect();
    paint.shader = LinearGradient::new(
        point(-half),
        point(half),
        stops,
        SpreadMode::Pad,
        Transform::identity(),
    )?;
    Some(paint)
}

pub(crate) fn matrix(m: [f64; 6], sx: f32, sy: f32, ox: f32, oy: f32) -> Transform {
    Transform::from_row(
        (m[0] as f32) * sx,
        (m[1] as f32) * sy,
        (m[2] as f32) * sx,
        (m[3] as f32) * sy,
        (m[4] as f32) * sx + ox,
        (m[5] as f32) * sy + oy,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn css_hex_color_channels() {
        assert_eq!(
            color("#abc").unwrap(),
            Color::from_rgba8(170, 187, 204, 255)
        );
        assert_eq!(color("#1234").unwrap(), Color::from_rgba8(17, 34, 51, 68));
        assert_eq!(color("transparent"), None);
    }

    #[test]
    fn affine_matrix_preserves_rotation_and_axis_scale() {
        let t = matrix([0.0, 1.0, -1.0, 0.0, 10.0, 20.0], 2.0, 3.0, 5.0, 7.0);
        assert_eq!(
            (t.sx, t.ky, t.kx, t.sy, t.tx, t.ty),
            (0.0, 3.0, -2.0, 0.0, 25.0, 67.0)
        );
    }
}

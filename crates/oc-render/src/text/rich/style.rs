use super::types::{ResolvedStyle, ShadowPaint, StrokePaint};
use crate::font::vault::FontWeight;
use oc_domain::markup::InlineStyleSpec;

pub(super) fn resolve_len(value: &str, em: f32, percent_base: f32, rem: f32) -> Option<f32> {
    let s = value.trim();
    let mut end = 0usize;
    let bytes = s.as_bytes();
    if bytes.first() == Some(&b'-') {
        end = 1;
    }
    while end < bytes.len() && (bytes[end].is_ascii_digit() || bytes[end] == b'.') {
        end += 1;
    }
    if end == 0 || (end == 1 && bytes[0] == b'-') {
        return None;
    }
    let n: f32 = s[..end].parse().ok()?;
    Some(match s[end..].trim().to_ascii_lowercase().as_str() {
        "em" => n * em,
        "rem" => n * rem,
        "%" => n * percent_base / 100.0,
        "pt" => n * 25.4 / 72.0,
        "cm" => n * 10.0,
        "in" => n * 25.4,
        _ => n,
    })
}

fn abs_len(value: &str, em: f32, rem: f32) -> f32 {
    resolve_len(value, em, 0.0, rem).unwrap_or(0.0)
}

/// TS applySpan cascade. Markup flags are presence-only (bold: bool), so a
/// span can only switch a flag on; every other field overrides when present.
pub(super) fn apply_span(
    parent: &ResolvedStyle,
    spec: &InlineStyleSpec,
    base_size: f32,
) -> ResolvedStyle {
    let mut style = parent.clone();
    if spec.bold {
        style.weight = FontWeight::Bold;
    }
    if spec.italic {
        style.italic = true;
    }
    if spec.underline {
        style.underline = true;
    }
    if spec.strikethrough {
        style.strikethrough = true;
    }
    if let Some(v) = &spec.color {
        style.color = v.clone();
    }
    if let Some(v) = &spec.background_color {
        style.background_color = Some(v.clone());
    }
    if let Some(v) = &spec.font_family {
        style.font_family = v.clone();
    }
    if let Some(v) = &spec.fill_source {
        style.fill_source = Some(v.clone());
    }
    if let Some(v) = &spec.font_size {
        if let Some(size) = resolve_len(v, parent.font_size, parent.font_size, base_size) {
            if size > 0.0 {
                style.font_size = size;
            }
        }
    }
    if let Some(v) = &spec.letter_spacing {
        style.letter_spacing = abs_len(v, parent.font_size, base_size);
    }
    if let Some(stroke) = &spec.stroke {
        style.stroke = Some(StrokePaint {
            color: stroke.color.clone(),
            width: abs_len(&stroke.width, parent.font_size, base_size),
        });
    }
    if let Some(shadow) = &spec.shadow {
        style.shadow = Some(ShadowPaint {
            color: shadow.color.clone(),
            offset_x: abs_len(&shadow.offset_x, parent.font_size, base_size),
            offset_y: abs_len(&shadow.offset_y, parent.font_size, base_size),
            blur: abs_len(&shadow.blur, parent.font_size, base_size),
        });
    }
    style
}

pub(super) fn is_cjk(character: char) -> bool {
    matches!(character as u32, 0x2e80..=0x9fff | 0xf900..=0xfaff | 0x20000..=0x3134f)
}

pub(super) fn is_rtl_strong(character: char) -> bool {
    matches!(character as u32, 0x0590..=0x08ff | 0xfb1d..=0xfdff | 0xfe70..=0xfeff)
}

pub(super) fn binding_literal(expression: &str) -> String {
    let mut out = String::from("{{");
    out.push_str(expression);
    out.push_str("}}");
    out
}

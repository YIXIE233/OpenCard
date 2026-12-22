use super::super::{Alignment, Stops, WritingMode};
use crate::font::vault::{FontKey, FontWeight};
use oc_domain::markup::{IconNode, ImageNode};
use std::path::PathBuf;
use std::sync::Arc;

/// A resident font face: bytes plus selector, exactly what the painter needs
/// to build a skrifa face. `FontFace::bytes` is a cheap `Arc` clone.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FontFace {
    pub bytes: Arc<[u8]>,
    pub face_index: u32,
    pub key: Option<FontKey>,
    pub path: Option<PathBuf>,
}

impl FontFace {
    pub fn new(bytes: Arc<[u8]>, face_index: u32) -> Self {
        Self {
            bytes,
            face_index,
            key: None,
            path: None,
        }
    }
    pub fn from_path(path: impl Into<PathBuf>, bytes: Arc<[u8]>, face_index: u32) -> Self {
        Self {
            bytes,
            face_index,
            key: None,
            path: Some(path.into()),
        }
    }
    pub fn with_key(mut self, key: FontKey) -> Self {
        self.key = Some(key);
        self
    }
}

/// What the painter font resolver is asked for, once per grapheme cluster.
#[derive(Clone, Copy, Debug)]
pub struct FontRequest<'a> {
    pub family: &'a str,
    pub size: f32,
    pub weight: FontWeight,
    pub italic: bool,
    pub grapheme: &'a str,
}

/// Print: bindings resolve to text. Editor: bindings render as pill chips.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RichMode {
    #[default]
    Print,
    Editor,
}

/// External services the painter supplies. All closures are FnMut so a
/// resolver may borrow a font vault / asset store mutably.
pub struct RichResolvers<'a> {
    /// Face for one grapheme under a resolved style; None fails the layout.
    pub font: Box<dyn FnMut(&FontRequest<'_>) -> Option<FontFace> + 'a>,
    /// Print-mode binding text; None lays out the literal binding braces.
    pub binding: Box<dyn FnMut(&str) -> Option<String> + 'a>,
    /// Cropped icon aspect ratio (width / height); None means square.
    pub icon_aspect: Box<dyn FnMut(&IconNode) -> Option<f32> + 'a>,
    /// Intrinsic image size in layout units; used to keep aspect when one or
    /// both of the @img w/h is missing. None falls back to the TS rules.
    pub image_size: Box<dyn FnMut(&ImageNode) -> Option<(f32, f32)> + 'a>,
}

impl<'a> RichResolvers<'a> {
    pub fn new<F, B, I, M>(font: F, binding: B, icon_aspect: I, image_size: M) -> Self
    where
        F: FnMut(&FontRequest<'_>) -> Option<FontFace> + 'a,
        B: FnMut(&str) -> Option<String> + 'a,
        I: FnMut(&IconNode) -> Option<f32> + 'a,
        M: FnMut(&ImageNode) -> Option<(f32, f32)> + 'a,
    {
        Self {
            font: Box::new(font),
            binding: Box::new(binding),
            icon_aspect: Box::new(icon_aspect),
            image_size: Box::new(image_size),
        }
    }

    /// Font resolver only; bindings print literally, assets are square/TS-sized.
    pub fn with_font<F>(font: F) -> Self
    where
        F: FnMut(&FontRequest<'_>) -> Option<FontFace> + 'a,
    {
        Self::new(font, |_| None, |_| None, |_| None)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct StrokePaint {
    pub color: String,
    pub width: f32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShadowPaint {
    pub color: String,
    pub offset_x: f32,
    pub offset_y: f32,
    pub blur: f32,
}

/// Fully cascaded style of a run/glyph/atom. Lengths are layout units (mm at
/// card scale). `fill_source` is passed through raw: the painter resolves it
/// (project icon tile / pattern) in block-local coordinates.
#[derive(Clone, Debug, PartialEq)]
pub struct ResolvedStyle {
    pub font_family: String,
    pub font_size: f32,
    pub weight: FontWeight,
    pub italic: bool,
    pub underline: bool,
    pub strikethrough: bool,
    pub color: String,
    pub background_color: Option<String>,
    pub letter_spacing: f32,
    pub fill_source: Option<String>,
    pub stroke: Option<StrokePaint>,
    pub shadow: Option<ShadowPaint>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RichBaseStyle {
    pub font_family: String,
    pub font_size: f32,
    pub weight: FontWeight,
    pub color: String,
    pub letter_spacing: f32,
}

impl RichBaseStyle {
    pub fn new(font_family: impl Into<String>, font_size: f32, color: impl Into<String>) -> Self {
        Self {
            font_family: font_family.into(),
            font_size,
            weight: FontWeight::Normal,
            color: color.into(),
            letter_spacing: 0.0,
        }
    }
    pub(super) fn resolved(&self) -> ResolvedStyle {
        ResolvedStyle {
            font_family: self.font_family.clone(),
            font_size: self.font_size,
            weight: self.weight,
            italic: false,
            underline: false,
            strikethrough: false,
            color: self.color.clone(),
            background_color: None,
            letter_spacing: self.letter_spacing,
            fill_source: None,
            stroke: None,
            shadow: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct RichLayoutInput {
    pub box_width: f32,
    pub box_height: f32,
    pub base: RichBaseStyle,
    pub text_align: Alignment,
    pub vertical_align: Alignment,
    pub writing_mode: WritingMode,
    /// Absolute line cross size; None means base.font_size * 1.2.
    pub line_height: Option<f32>,
    pub mode: RichMode,
}

impl RichLayoutInput {
    pub fn new(base: RichBaseStyle, box_width: f32, box_height: f32) -> Self {
        Self {
            box_width,
            box_height,
            base,
            text_align: Alignment::Start,
            vertical_align: Alignment::Start,
            writing_mode: WritingMode::Horizontal,
            line_height: None,
            mode: RichMode::Print,
        }
    }
    pub(super) fn line_cross_base(&self) -> f32 {
        self.line_height.unwrap_or(self.base.font_size * 1.2)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum GlyphSource {
    Text,
    Binding { expression: String },
    Marker { ordered: bool, number: usize },
}

/// One shaped glyph. Rect math follows the plain layout: for angle_rad == 0,
/// baseline_y - y is the ascent above the baseline; for PI/2 the painter
/// rotates around the rect centre, pre-rotation box (height, width).
/// advance includes letter spacing; x_offset/y_offset are harfrust placement
/// offsets at the glyph origin. Cluster fields are logical positions (see
/// module docs): start and exclusive end.
#[derive(Clone, Debug, PartialEq)]
pub struct PositionedGlyph {
    pub glyph_id: u32,
    pub cluster_text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub baseline_y: f32,
    pub angle_rad: f32,
    pub advance: f32,
    pub x_offset: f32,
    pub y_offset: f32,
    pub ascent: f32,
    pub descent: f32,
    pub font: FontFace,
    pub style: ResolvedStyle,
    pub source: GlyphSource,
    pub cluster_byte: usize,
    pub cluster_utf16: usize,
    pub cluster_grapheme: usize,
    pub cluster_end_byte: usize,
    pub cluster_end_utf16: usize,
    pub cluster_end_grapheme: usize,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RichAtom {
    Binding { expression: String },
    Icon(IconNode),
    Image(ImageNode),
}

/// Editor binding-pill geometry around its glyphs (capsule radius = h / 2).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PillMetrics {
    pub padding_x: f32,
    pub padding_y: f32,
    pub radius: f32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PositionedAtom {
    pub atom: RichAtom,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub baseline_y: f32,
    pub angle_rad: f32,
    pub style: ResolvedStyle,
    /// Some only for editor-mode binding pills.
    pub pill: Option<PillMetrics>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RichLine {
    pub index: usize,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub baseline_y: f32,
    pub paragraph_index: usize,
    pub glyph_start: usize,
    pub glyph_end: usize,
    pub atom_start: usize,
    pub atom_end: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RichLayoutResult {
    pub lines: Vec<RichLine>,
    pub glyphs: Vec<PositionedGlyph>,
    pub atoms: Vec<PositionedAtom>,
    pub content_width: f32,
    pub content_height: f32,
    pub stops: Stops,
}

/// One paragraph laid out at origin (0, 0) with paragraph-local logical
/// positions: the unit the paragraph cache stores for dirty-edit redraws.
pub type RichParagraphLayout = RichLayoutResult;

/// A list-marker request for layout_rich_paragraph_with_marker.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ListMarkerSpec {
    pub ordered: bool,
    pub number: usize,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct LogicalPos {
    pub byte: usize,
    pub utf16: usize,
    pub grapheme: usize,
}

pub(super) type Logical = LogicalPos;

pub(super) const ATOM_CHAR_LEN: Logical = Logical {
    byte: 3,
    utf16: 1,
    grapheme: 1,
};

pub(super) fn advance_logical(pos: &mut Logical, by: Logical) {
    pos.byte += by.byte;
    pos.utf16 += by.utf16;
    pos.grapheme += by.grapheme;
}

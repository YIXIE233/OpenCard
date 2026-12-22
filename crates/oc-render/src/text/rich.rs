//! Rich Card-Markup layout for the painter: positioned glyphs and atoms.
//!
//! Consumes an oc_domain::markup::Document (alias CardMarkupDoc) and emits,
//! in box coordinates, one PositionedGlyph per shaped glyph (with the exact
//! FontFace the painter should rasterize it from), one PositionedAtom per
//! binding pill / icon / image, lines, and bidirectional Stops. Painting
//! (backgrounds, stroke/shadow silhouettes, decorations, pill paint, fills)
//! stays with the painter; this module only lays out.
//!
//! Logical position space (Stops): a synthetic plain string per document.
//! Text contributes its graphemes, a resolved/printed binding contributes its
//! display text, an editor binding pill / icon / image contributes one atom
//! unit (U+FFFC: 3 UTF-8 bytes, 1 UTF-16 unit, 1 grapheme), and breaks or
//! paragraph separators contribute a newline. Byte/UTF-16/grapheme stops
//! therefore round-trip across atoms and marks; list markers emit no stops,
//! while trimmed whitespace and blank lines retain logical caret positions.
//!
//! Shaping: every styled run is segmented into grapheme clusters. Consecutive
//! clusters the font resolver assigns the same face are shaped together with
//! harfrust, so ligatures/joins/contextual forms survive inside a run; a face
//! change is the only forced shaping break. Whitespace glyphs emit stops but
//! no PositionedGlyph. Single-direction RTL runs are reversed into visual
//! order; mixed-direction bidi reordering is out of scope (as in plain layout).
//! Vertical writing modes mirror the TS layout: CJK upright, other text
//! rotated PI/2 around its glyph rect centre.

mod flow;
mod layout;
mod place;
mod shaping;
mod style;
mod types;

#[cfg(test)]
mod tests;

use layout::{document_lines, empty_metrics, prepare_paragraph};
use oc_domain::markup::{Document, Paragraph};
use place::place_lines;
use shaping::new_ctx;
use types::Logical;

pub use oc_domain::markup::Document as CardMarkupDoc;
pub use types::{
    FontFace, FontRequest, GlyphSource, ListMarkerSpec, LogicalPos, PillMetrics, PositionedAtom,
    PositionedGlyph, ResolvedStyle, RichAtom, RichBaseStyle, RichLayoutInput, RichLayoutResult,
    RichLine, RichMode, RichParagraphLayout, RichResolvers, ShadowPaint, StrokePaint,
};

/// Lay out a whole markup document. See the module docs for the output and
/// logical-position conventions the painter consumes.
pub fn layout_rich_document(
    doc: &Document,
    input: &RichLayoutInput,
    resolvers: &mut RichResolvers<'_>,
) -> Result<RichLayoutResult, String> {
    let mut ctx = new_ctx(input, resolvers);
    let mut logical = Logical::default();
    let lines = document_lines(&mut ctx, doc, &mut logical)?;
    Ok(place_lines(lines, input))
}

/// Lay out one paragraph at the origin, for paragraph-level caching.
pub fn layout_rich_paragraph(
    para: &Paragraph,
    input: &RichLayoutInput,
    resolvers: &mut RichResolvers<'_>,
) -> Result<RichParagraphLayout, String> {
    layout_rich_paragraph_with_marker(para, None, input, resolvers)
}

/// Paragraph layout with an optional generated list marker on its first line.
pub fn layout_rich_paragraph_with_marker(
    para: &Paragraph,
    marker: Option<ListMarkerSpec>,
    input: &RichLayoutInput,
    resolvers: &mut RichResolvers<'_>,
) -> Result<RichParagraphLayout, String> {
    let mut ctx = new_ctx(input, resolvers);
    let base = input.base.resolved();
    let empty = empty_metrics(&mut ctx, &base);
    let indent = marker.map_or(0.0, |m| {
        input.base.font_size * if m.ordered { 2.0 } else { 1.5 }
    });
    let mut logical = Logical::default();
    let lines = prepare_paragraph(
        &mut ctx,
        para,
        indent,
        marker.as_ref(),
        &mut logical,
        0,
        empty,
    )?;
    Ok(place_lines(lines, input))
}

use super::style::{apply_span, resolve_len};
use super::*;
use crate::font::vault::FontWeight;
use oc_domain::markup::{
    Block, Document, IconNode, ImageAlign, ImageNode, Inline, InlineStyleSpec, Paragraph,
};
use std::rc::Rc;
use std::sync::Arc;

fn test_face() -> Option<FontFace> {
    let bytes = std::fs::read("C:/Windows/Fonts/msyh.ttc")
        .ok()
        .or_else(|| std::fs::read("C:/Windows/Fonts/arial.ttf").ok())?;
    Some(FontFace::new(Arc::from(bytes.into_boxed_slice()), 0))
}

fn test_input() -> RichLayoutInput {
    RichLayoutInput::new(RichBaseStyle::new("Arial", 10.0, "#000000"), 200.0, 100.0)
}

fn text(value: &str) -> Inline {
    Inline::Text {
        value: value.into(),
    }
}

fn para_doc(children: Vec<Inline>) -> Document {
    Document {
        source: String::new(),
        blocks: vec![Block::Paragraph(Paragraph {
            align: None,
            children,
        })],
    }
}

fn icon(size: Option<&str>) -> Inline {
    Inline::Icon(IconNode {
        key: "star".into(),
        pkg: None,
        version: None,
        scope: None,
        size: size.map(str::to_owned),
    })
}

#[test]
fn resolve_len_units() {
    assert_eq!(resolve_len("2em", 10.0, 100.0, 20.0), Some(20.0));
    assert_eq!(resolve_len("1rem", 10.0, 100.0, 20.0), Some(20.0));
    assert_eq!(resolve_len("50%", 10.0, 100.0, 20.0), Some(50.0));
    assert!((resolve_len("1in", 10.0, 100.0, 20.0).unwrap() - 25.4).abs() < 0.01);
    assert_eq!(resolve_len("10mm", 10.0, 100.0, 20.0), Some(10.0));
    assert_eq!(resolve_len("abc", 10.0, 100.0, 20.0), None);
}

#[test]
fn blank_lines_and_trimmed_spaces_keep_every_logical_boundary() {
    let Some(face) = test_face() else {
        return;
    };
    let mut res = RichResolvers::with_font(|_| Some(face.clone()));
    let doc = para_doc(vec![
        text(" a  "),
        Inline::Break,
        Inline::Break,
        text("b "),
        Inline::Break,
    ]);
    let layout = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    assert_eq!(layout.lines.len(), 4);
    for offset in 0..=9 {
        assert_eq!(layout.stops.grapheme_to_byte(offset), Some(offset));
        assert_eq!(layout.stops.byte_to_grapheme(offset), Some(offset));
    }
}

#[test]
fn apply_span_cascade() {
    let parent = RichBaseStyle::new("Base", 10.0, "#111111").resolved();
    let spec = InlineStyleSpec {
        bold: true,
        color: Some("#ff0000".into()),
        background_color: Some("#00ff00".into()),
        fill_source: Some("tile:1".into()),
        font_size: Some("2em".into()),
        letter_spacing: Some("0.5mm".into()),
        stroke: Some(oc_domain::markup::TextStroke {
            color: "#000000".into(),
            width: "0.5mm".into(),
        }),
        shadow: Some(oc_domain::markup::TextShadow {
            color: "#333333".into(),
            offset_x: "1mm".into(),
            offset_y: "1mm".into(),
            blur: "2mm".into(),
        }),
        ..Default::default()
    };
    let out = apply_span(&parent, &spec, 10.0);
    assert_eq!(out.weight, FontWeight::Bold);
    assert_eq!(out.font_size, 20.0);
    assert_eq!(out.color, "#ff0000");
    assert_eq!(out.background_color.as_deref(), Some("#00ff00"));
    assert_eq!(out.fill_source.as_deref(), Some("tile:1"));
    assert_eq!(out.letter_spacing, 0.5);
    assert_eq!(out.stroke.as_ref().unwrap().width, 0.5);
    assert_eq!(out.shadow.as_ref().unwrap().blur, 2.0);
    assert!(!out.italic);
}

#[test]
fn icon_atom_metrics_without_font() {
    let doc = para_doc(vec![icon(Some("2em"))]);
    let mut res = RichResolvers::new(|_| None, |_| None, |_| Some(2.0), |_| None);
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    assert!(out.glyphs.is_empty());
    let atom = &out.atoms[0];
    assert!(matches!(atom.atom, RichAtom::Icon(_)));
    assert!((atom.width - 40.0).abs() < 0.01);
    assert!((atom.height - 20.0).abs() < 0.01);
    assert!((atom.baseline_y - atom.y - 17.0).abs() < 0.01);
}

#[test]
fn image_center_align_baseline_without_font() {
    let doc = para_doc(vec![Inline::Image(ImageNode {
        src: "a.png".into(),
        width: Some("10mm".into()),
        height: Some("10mm".into()),
        fit: None,
        align: Some(ImageAlign::Center),
    })]);
    let mut res = RichResolvers::with_font(|_| None);
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    let atom = &out.atoms[0];
    assert!((atom.width - 10.0).abs() < 0.01 && (atom.height - 10.0).abs() < 0.01);
    assert!((atom.baseline_y - atom.y - 8.0).abs() < 0.01);
}

#[test]
fn stops_round_trip_across_icon_atom() {
    let Some(face) = test_face() else { return };
    let doc = para_doc(vec![text("A"), icon(None), text("Z")]);
    let mut res = RichResolvers::with_font(move |_| Some(face.clone()));
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    assert_eq!(out.stops.byte_to_utf16(4), Some(2));
    assert_eq!(out.stops.utf16_to_byte(2), Some(4));
    assert_eq!(out.stops.grapheme_to_byte(2), Some(4));
}

#[test]
fn combining_mark_is_one_grapheme_stop() {
    let Some(face) = test_face() else { return };
    let doc = para_doc(vec![text("e\u{301}x")]);
    let mut res = RichResolvers::with_font(move |_| Some(face.clone()));
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    assert_eq!(out.stops.grapheme_to_byte(1), Some(3));
}

#[test]
fn bold_span_reaches_font_resolver() {
    let Some(face) = test_face() else { return };
    let seen = Rc::new(std::cell::RefCell::new(Vec::new()));
    let sink = seen.clone();
    let mut res = RichResolvers::with_font(move |req: &FontRequest<'_>| {
        sink.borrow_mut().push(req.weight);
        Some(face.clone())
    });
    let doc = para_doc(vec![Inline::Span {
        style: InlineStyleSpec {
            bold: true,
            ..Default::default()
        },
        children: vec![text("B")],
    }]);
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    assert!(!out.glyphs.is_empty());
    assert!(seen.borrow().iter().any(|w| matches!(w, FontWeight::Bold)));
}

#[test]
fn nested_span_style_reaches_glyphs() {
    let Some(face) = test_face() else { return };
    let doc = para_doc(vec![Inline::Span {
        style: InlineStyleSpec {
            background_color: Some("#123456".into()),
            fill_source: Some("tile:9".into()),
            stroke: Some(oc_domain::markup::TextStroke {
                color: "#000000".into(),
                width: "0.5mm".into(),
            }),
            ..Default::default()
        },
        children: vec![Inline::Span {
            style: InlineStyleSpec {
                italic: true,
                ..Default::default()
            },
            children: vec![text("Hi")],
        }],
    }]);
    let mut res = RichResolvers::with_font(move |_| Some(face.clone()));
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    let g = &out.glyphs[0];
    assert!(g.style.italic);
    assert_eq!(g.style.background_color.as_deref(), Some("#123456"));
    assert_eq!(g.style.fill_source.as_deref(), Some("tile:9"));
    assert_eq!(g.style.stroke.as_ref().unwrap().width, 0.5);
}

#[test]
fn ordered_list_emits_numbered_markers() {
    let Some(face) = test_face() else { return };
    let item = |t: &str| {
        vec![Paragraph {
            align: None,
            children: vec![text(t)],
        }]
    };
    let doc = Document {
        source: String::new(),
        blocks: vec![Block::List {
            ordered: true,
            items: vec![item("one"), item("two")],
        }],
    };
    let mut res = RichResolvers::with_font(move |_| Some(face.clone()));
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    assert!(
        out.glyphs
            .iter()
            .any(|g| matches!(g.source, GlyphSource::Marker { number: 1, .. }))
    );
    assert!(
        out.glyphs
            .iter()
            .any(|g| matches!(g.source, GlyphSource::Marker { number: 2, .. }))
    );
}

#[test]
fn paragraph_end_align_pushes_text_right() {
    let Some(face) = test_face() else { return };
    let doc = Document {
        source: String::new(),
        blocks: vec![Block::Paragraph(Paragraph {
            align: Some(oc_domain::markup::Alignment::End),
            children: vec![text("A")],
        })],
    };
    let mut res = RichResolvers::with_font(move |_| Some(face.clone()));
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    assert!(out.glyphs[0].x > 100.0, "x={}", out.glyphs[0].x);
}

#[test]
fn editor_binding_is_pill_print_binding_is_text() {
    let Some(face) = test_face() else { return };
    let doc = para_doc(vec![
        text("x"),
        Inline::Binding {
            expression: "name".into(),
        },
        text("y"),
    ]);
    let mut editor = test_input();
    editor.mode = RichMode::Editor;
    let mut res = RichResolvers::with_font(|_| Some(face.clone()));
    let out = layout_rich_document(&doc, &editor, &mut res).unwrap();
    drop(res);
    assert!(
        out.atoms
            .iter()
            .any(|a| matches!(a.atom, RichAtom::Binding { .. }) && a.pill.is_some())
    );
    assert!(
        out.glyphs
            .iter()
            .any(|g| matches!(g.source, GlyphSource::Binding { .. }))
    );
    assert_eq!(out.stops.grapheme_to_byte(2), Some(4));
    let mut res = RichResolvers::new(
        move |_| Some(face.clone()),
        |_| Some("Bob".to_string()),
        |_| None,
        |_| None,
    );
    let out = layout_rich_document(&doc, &test_input(), &mut res).unwrap();
    assert!(out.atoms.is_empty());
    let joined: String = out.glyphs.iter().map(|g| g.cluster_text.as_str()).collect();
    assert!(joined.contains("Bob"), "joined={joined}");
}

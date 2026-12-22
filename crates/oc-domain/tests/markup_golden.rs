use oc_domain::markup::{
    Alignment, Block, DiagCode, IconNode, IconScope, ImageAlign, ImageFit, ImageNode, Inline,
    InlineStyleSpec, Paragraph, TextShadow, TextStroke, parse_card_markup, serialize_card_markup,
};
use oc_domain::source::{NodeId, NodeKind, Source};

const CORPUS: &str = include_str!("fixtures/markup_golden.json");

fn member(source: &Source, object: NodeId, key: &str) -> NodeId {
    source
        .child(object, key)
        .unwrap()
        .unwrap_or_else(|| panic!("missing {key}"))
}

fn text(source: &Source, object: NodeId, key: &str) -> String {
    source
        .string_value(member(source, object, key))
        .unwrap()
        .to_owned()
}

fn optional_text(source: &Source, object: NodeId, key: &str) -> Option<String> {
    source
        .child(object, key)
        .unwrap()
        .and_then(|id| source.string_value(id).map(str::to_owned))
}

fn boolean(source: &Source, object: NodeId, key: &str) -> bool {
    matches!(
        source.node(member(source, object, key)).unwrap().kind,
        NodeKind::Bool(true)
    )
}

fn array(source: &Source, id: NodeId) -> Vec<NodeId> {
    source.node(id).unwrap().as_array().unwrap().to_vec()
}

fn items(source: &Source, object: NodeId, key: &str) -> Vec<NodeId> {
    array(source, member(source, object, key))
}

fn expected_blocks(source: &Source, id: NodeId) -> Vec<Block> {
    array(source, id)
        .into_iter()
        .map(|item| expected_block(source, item))
        .collect()
}

fn coalesce_text_runs(blocks: &mut [Block]) {
    for block in blocks {
        match block {
            Block::Paragraph(paragraph) => coalesce_inline_runs(&mut paragraph.children),
            Block::List { items, .. } => {
                for item in items {
                    for paragraph in item {
                        coalesce_inline_runs(&mut paragraph.children);
                    }
                }
            }
        }
    }
}

fn coalesce_inline_runs(nodes: &mut Vec<Inline>) {
    let mut index = 1;
    while index < nodes.len() {
        if let (Inline::Text { value: previous }, Inline::Text { value: next }) =
            (&nodes[index - 1], &nodes[index])
        {
            let merged = format!("{previous}{next}");
            nodes[index - 1] = Inline::Text { value: merged };
            nodes.remove(index);
        } else {
            if let Inline::Span { children, .. } = &mut nodes[index] {
                coalesce_inline_runs(children);
            }
            index += 1;
        }
    }
    if let Some(Inline::Span { children, .. }) = nodes.first_mut() {
        coalesce_inline_runs(children);
    }
}

fn expected_block(source: &Source, id: NodeId) -> Block {
    match text(source, id, "type").as_str() {
        "paragraph" => Block::Paragraph(Paragraph {
            align: optional_text(source, id, "align").and_then(|value| match value.as_str() {
                "start" => Some(Alignment::Start),
                "center" => Some(Alignment::Center),
                "end" => Some(Alignment::End),
                "justify" => Some(Alignment::Justify),
                _ => None,
            }),
            children: expected_inlines(source, member(source, id, "children")),
        }),
        "list" => Block::List {
            ordered: boolean(source, id, "ordered"),
            items: items(source, id, "items")
                .into_iter()
                .map(|item| {
                    expected_blocks(source, item)
                        .into_iter()
                        .map(|block| match block {
                            Block::Paragraph(paragraph) => paragraph,
                            Block::List { .. } => panic!("golden list item contains nested list"),
                        })
                        .collect()
                })
                .collect(),
        },
        other => panic!("unknown block type {other}"),
    }
}

fn expected_inlines(source: &Source, id: NodeId) -> Vec<Inline> {
    array(source, id)
        .into_iter()
        .map(|item| expected_inline(source, item))
        .collect()
}

fn expected_inline(source: &Source, id: NodeId) -> Inline {
    match text(source, id, "type").as_str() {
        "text" => Inline::Text {
            value: text(source, id, "value"),
        },
        "binding" => Inline::Binding {
            expression: text(source, id, "expression"),
        },
        "br" => Inline::Break,
        "icon" => Inline::Icon(IconNode {
            key: text(source, id, "key"),
            pkg: optional_text(source, id, "pkg"),
            version: optional_text(source, id, "version"),
            scope: optional_text(source, id, "scope").and_then(|scope| match scope.as_str() {
                "current" => Some(IconScope::Current),
                "host" => Some(IconScope::Host),
                "package" => Some(IconScope::Package),
                _ => None,
            }),
            size: optional_text(source, id, "size"),
        }),
        "img" => Inline::Image(ImageNode {
            src: text(source, id, "src"),
            width: optional_text(source, id, "width"),
            height: optional_text(source, id, "height"),
            fit: optional_text(source, id, "fit").and_then(|fit| match fit.as_str() {
                "contain" => Some(ImageFit::Contain),
                "cover" => Some(ImageFit::Cover),
                "fill" => Some(ImageFit::Fill),
                _ => None,
            }),
            align: optional_text(source, id, "align").and_then(|align| match align.as_str() {
                "start" => Some(ImageAlign::Start),
                "center" => Some(ImageAlign::Center),
                "end" => Some(ImageAlign::End),
                _ => None,
            }),
        }),
        "span" => {
            let style_id = member(source, id, "style");
            let stroke = source
                .child(style_id, "stroke")
                .unwrap()
                .map(|stroke| TextStroke {
                    color: text(source, stroke, "color"),
                    width: text(source, stroke, "width"),
                });
            let shadow = source
                .child(style_id, "shadow")
                .unwrap()
                .map(|shadow| TextShadow {
                    color: text(source, shadow, "color"),
                    offset_x: text(source, shadow, "offsetX"),
                    offset_y: text(source, shadow, "offsetY"),
                    blur: text(source, shadow, "blur"),
                });
            let style = InlineStyleSpec {
                bold: optional_bool(source, style_id, "bold"),
                italic: optional_bool(source, style_id, "italic"),
                underline: optional_bool(source, style_id, "underline"),
                strikethrough: optional_bool(source, style_id, "strikethrough"),
                color: optional_text(source, style_id, "color"),
                background_color: optional_text(source, style_id, "backgroundColor"),
                font_size: optional_text(source, style_id, "fontSize"),
                font_family: optional_text(source, style_id, "fontFamily"),
                letter_spacing: optional_text(source, style_id, "letterSpacing"),
                fill_source: optional_text(source, style_id, "fillSource"),
                stroke,
                shadow,
            };
            Inline::Span {
                style,
                children: expected_inlines(source, member(source, id, "children")),
            }
        }
        other => panic!("unknown inline type {other}"),
    }
}

fn optional_bool(source: &Source, object: NodeId, key: &str) -> bool {
    source
        .child(object, key)
        .unwrap()
        .is_some_and(|id| matches!(source.node(id).unwrap().kind, NodeKind::Bool(true)))
}

fn expected_diagnostic_codes(source: &Source, id: NodeId) -> Vec<String> {
    array(source, id)
        .into_iter()
        .map(|diagnostic| text(source, diagnostic, "code"))
        .collect()
}

#[test]
fn gate2_120_case_markup_golden_corpus() {
    let corpus = Source::from_str(CORPUS).unwrap();
    let cases = array(&corpus, corpus.root());
    assert_eq!(cases.len(), 120);
    let mut valid_count = 0;
    let mut invalid_count = 0;

    for (index, case) in cases.into_iter().enumerate() {
        let document = member(&corpus, case, "document");
        let source_text = text(&corpus, document, "source");
        let expected = expected_blocks(&corpus, member(&corpus, document, "blocks"));
        let result = parse_card_markup(&source_text);
        assert_eq!(
            result.document.blocks, expected,
            "case {index}: AST for {source_text:?}"
        );
        assert_eq!(
            result.valid,
            boolean(&corpus, case, "valid"),
            "case {index}: validity"
        );

        let diagnostic_id = member(&corpus, case, "diagnostics");
        let expected_codes = expected_diagnostic_codes(&corpus, diagnostic_id);
        let actual_codes: Vec<_> = result
            .diagnostics
            .iter()
            .map(|diag| diag.code.as_str().to_owned())
            .collect();
        assert_eq!(
            actual_codes, expected_codes,
            "case {index}: diagnostic codes for {source_text:?}"
        );
        let expected_diagnostics = array(&corpus, diagnostic_id);
        assert_eq!(
            result.diagnostics.len(),
            expected_diagnostics.len(),
            "case {index}: diagnostic count"
        );
        for (actual, wanted) in result.diagnostics.iter().zip(expected_diagnostics) {
            assert_eq!(
                actual.offset,
                corpus
                    .number_f64(member(&corpus, wanted, "offset"))
                    .unwrap() as usize,
                "case {index}: diagnostic offset"
            );
            assert_eq!(
                actual.message,
                text(&corpus, wanted, "message"),
                "case {index}: diagnostic message"
            );
            let code = text(&corpus, wanted, "code");
            assert!(matches!(
                (actual.code, code.as_str()),
                (DiagCode::UnclosedTag, "unclosed-tag")
                    | (DiagCode::InvalidArgument, "invalid-argument")
                    | (DiagCode::InvalidStructure, "invalid-structure")
            ));
        }

        let canonical = text(&corpus, case, "canonical");
        let serialized = serialize_card_markup(&result.document);
        assert_eq!(
            serialized, canonical,
            "case {index}: canonical output for {source_text:?}"
        );
        let reparsed = parse_card_markup(&serialized);
        assert_eq!(
            reparsed.document.blocks,
            expected_blocks(&corpus, member(&corpus, case, "reparsed")),
            "case {index}: canonical AST"
        );

        if result.valid {
            valid_count += 1;
            assert!(
                reparsed.valid,
                "case {index}: canonical serialization became invalid"
            );
            let mut original_ast = result.document.blocks.clone();
            let mut reparsed_ast = reparsed.document.blocks.clone();
            coalesce_text_runs(&mut original_ast);
            coalesce_text_runs(&mut reparsed_ast);
            assert_eq!(
                reparsed_ast, original_ast,
                "case {index}: normalized AST round-trip"
            );
            assert_eq!(
                serialize_card_markup(&reparsed.document),
                serialized,
                "case {index}: serializer is not idempotent"
            );
        } else {
            invalid_count += 1;
        }
    }
    assert_eq!((valid_count, invalid_count), (80, 40));
}

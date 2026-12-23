use pulldown_cmark::{CodeBlockKind, Event, Options, Parser, Tag, TagEnd};
use serde_json::{Value, json};

fn inline(text: &str, nodes: &mut Vec<Value>) {
    let mut rest = text;
    while let Some((before, tail)) = rest.split_once("[[") {
        let Some((raw, after)) = tail.split_once("]]") else {
            break;
        };
        let (scope, key) = raw
            .split_once("#icon:")
            .map(|(pkg, key)| (Some(pkg), key))
            .unwrap_or((None, raw.strip_prefix("icon:").unwrap_or_default()));
        if !before.is_empty() {
            nodes.push(json!({"type":"text","text":before}));
        }
        if key.trim().is_empty() || key.contains(['[', ']', '\n']) {
            nodes.push(json!({"type":"text","text":format!("[[{raw}]]")}));
        } else {
            let body = key.trim();
            let (path, options) = body.split_once('|').unwrap_or((body, ""));
            let (series, icon_key) = path.split_once('/').unwrap_or(("", path));
            let package_key = scope.unwrap_or(series);
            let legacy = scope
                .map(|pkg| format!("{pkg}#icon:{path}"))
                .unwrap_or_else(|| path.to_string());
            let mut icon = json!({"type":"icon","key":legacy,"seriesKey":series,
                "packageKey":package_key,"iconKey":icon_key});
            for option in options.split('|') {
                if let Some((name, value)) = option.split_once('=') {
                    match name.trim() {
                        "size" => icon["size"] = json!(value.trim()),
                        "tint" if matches!(value.trim(), "context" | "original") => {
                            icon["tint"] = json!(value.trim())
                        }
                        _ => {}
                    }
                }
            }
            nodes.push(icon);
        }
        rest = after;
    }
    if !rest.is_empty() {
        nodes.push(json!({"type":"text","text":rest}));
    }
}

fn node(tag: Tag<'_>) -> Value {
    match tag {
        Tag::Heading { level, .. } => json!({"type":"heading","level":level as u8}),
        Tag::Link {
            dest_url, title, ..
        } => json!({"type":"link","url":dest_url.as_ref(),"title":title.as_ref()}),
        Tag::Image {
            dest_url, title, ..
        } => {
            json!({"type":"image","source":dest_url.as_ref(),"url":dest_url.as_ref(),"alt":"","title":title.as_ref()})
        }
        Tag::CodeBlock(CodeBlockKind::Fenced(info)) => {
            json!({"type":"codeBlock","language":info.split_whitespace().next().unwrap_or("")})
        }
        Tag::List(start) => json!({"type":"list","start":start}),
        Tag::Table(align) => {
            json!({"type":"table","align":align.iter().map(|a| format!("{a:?}")).collect::<Vec<_>>()})
        }
        other => json!({"type": match other {
            Tag::Paragraph => "paragraph",
            Tag::BlockQuote(_) => "blockquote",
            Tag::CodeBlock(_) => "codeBlock",
            Tag::Item => "item",
            Tag::Strong => "strong",
            Tag::Emphasis => "emphasis",
            Tag::Strikethrough => "strike",
            Tag::TableHead => "tableHead",
            Tag::TableRow => "row",
            Tag::TableCell => "cell",
            _ => "group",
        }}),
    }
}

fn image_attributes(input: &str) -> Option<(usize, Vec<(String, String)>)> {
    let leading = input.len() - input.trim_start().len();
    let trimmed = &input[leading..];
    let body = trimmed.strip_prefix('{')?;
    let close = body.find('}')?;
    let attributes = body[..close]
        .split_ascii_whitespace()
        .filter_map(|item| item.split_once('='))
        .filter(|(name, _)| matches!(*name, "width" | "height" | "fit" | "align"))
        .map(|(name, value)| (name.to_owned(), value.trim_matches(['"', '\'']).to_owned()))
        .collect::<Vec<_>>();
    if attributes.is_empty() {
        return None;
    }
    Some((leading + close + 2, attributes))
}

fn text_value(nodes: &[Value]) -> String {
    nodes
        .iter()
        .map(|node| {
            if node["type"] == "text" {
                node["text"].as_str().unwrap_or("").to_owned()
            } else {
                text_value(
                    node["children"]
                        .as_array()
                        .map(Vec::as_slice)
                        .unwrap_or_default(),
                )
            }
        })
        .collect()
}

/// Coalesce pulldown's separate bracket tokens before scanning text runs.
/// Raw HTML is never interpreted, and verbatim code never resolves project icons.
pub fn markdown_ast(source: &str) -> String {
    let options = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH;
    let mut stack = Vec::new();
    let mut children = Vec::new();
    let mut text = String::new();
    let mut code = false;
    for event in Parser::new_ext(source, options) {
        if let Event::Text(s) = &event {
            if code {
                children.push(json!({"type":"text","text":s.as_ref()}));
            } else {
                let mut raw = s.as_ref().to_owned();
                if children.last().is_some_and(|node| node["type"] == "image")
                    && let Some((consumed, attributes)) = image_attributes(&raw)
                {
                    if let Some(image) = children.last_mut() {
                        for (name, value) in attributes {
                            image[name] = json!(value);
                        }
                    }
                    raw.drain(..consumed);
                }
                text.push_str(&raw);
            }
            continue;
        }
        inline(&text, &mut children);
        text.clear();
        match event {
            Event::Start(tag) => {
                code |= matches!(tag, Tag::CodeBlock(_));
                stack.push((node(tag), std::mem::take(&mut children)));
            }
            Event::End(tag) => {
                if let Some((mut parent, siblings)) = stack.pop() {
                    if parent["type"] == "image" {
                        parent["alt"] = json!(text_value(&children));
                    } else if parent["type"] == "codeBlock" {
                        parent["text"] = json!(text_value(&children));
                    }
                    parent["children"] = Value::Array(children);
                    if tag == TagEnd::CodeBlock {
                        code = false;
                    }
                    children = siblings;
                    children.push(parent);
                }
            }
            Event::Code(s) => children.push(json!({"type":"code","text":s.as_ref()})),
            Event::Html(s) | Event::InlineHtml(s) => {
                children.push(json!({"type":"text","text":s.as_ref()}))
            }
            Event::SoftBreak | Event::HardBreak => children.push(json!({"type":"break"})),
            Event::Rule => children.push(json!({"type":"rule"})),
            _ => {}
        }
    }
    inline(&text, &mut children);
    Value::Array(children).to_string()
}

#[test]
fn icons_are_inline_not_code_or_html() {
    let src = "**牌 [[icon:set:star]]**\n~~end~~ \x60[[icon:a]]\x60\n\n~~~\n[[icon:b]]\n~~~\n\nx|y\n---|---\na|b";
    let ast = markdown_ast(src);
    assert_eq!(ast.matches("\"type\":\"icon\"").count(), 1);
    for s in [
        "set:star",
        "break",
        "strong",
        "strike",
        "table",
        "[[icon:a]]",
        "[[icon:b]]",
    ] {
        assert!(ast.contains(s), "{ast}");
    }
}

#[test]
fn image_attributes_code_language_and_package_icon_metadata_are_preserved() {
    let ast = markdown_ast(concat!(
        "![alt](a.png){width=120px height=80px fit=cover align=center}\n\n",
        "```rust\nlet n = 2;\n```\n\n[[icon:pkg/star|size=20|tint=context]]",
        "\n\n[[alice/cards@1.2.0#icon:shapes/star]]"
    ));
    for part in [
        "\"url\":\"a.png\"",
        "\"key\":\"pkg/star\"",
        "\"packageKey\":\"alice/cards@1.2.0\"",
        "\"seriesKey\":\"shapes\"",
        "\"width\":\"120px\"",
        "\"height\":\"80px\"",
        "\"fit\":\"cover\"",
        "\"align\":\"center\"",
        "\"language\":\"rust\"",
        "\"packageKey\":\"pkg\"",
        "\"iconKey\":\"star\"",
        "\"size\":\"20\"",
        "\"tint\":\"context\"",
    ] {
        assert!(ast.contains(part), "missing {part} in {ast}");
    }
}

#[test]
fn task_list_markers_remain_literal_markdown_text() {
    let ast = markdown_ast("- [ ] pending\n- [x] done");
    assert!(!ast.contains("\"type\":\"task\""), "{ast}");
    assert!(ast.contains("[ ]"), "{ast}");
    assert!(ast.contains("[x]"), "{ast}");
}

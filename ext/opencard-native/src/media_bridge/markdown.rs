use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde_json::{Value, json};

fn inline(text: &str, nodes: &mut Vec<Value>) {
    let mut rest = text;
    while let Some((before, tail)) = rest.split_once("[[icon:") {
        let Some((key, after)) = tail.split_once("]]") else {
            break;
        };
        if !before.is_empty() {
            nodes.push(json!({"type":"text","text":before}));
        }
        if key.trim().is_empty() || key.contains(['[', ']', '\n']) {
            nodes.push(json!({"type":"text","text":format!("[[icon:{key}]]")}));
        } else {
            nodes.push(json!({"type":"icon","key":key.trim()}));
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
        Tag::Link { dest_url, title, .. } => json!({"type":"link","url":dest_url.as_ref(),"title":title.as_ref()}),
        Tag::Image { dest_url, title, .. } => json!({"type":"image","url":dest_url.as_ref(),"title":title.as_ref()}),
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

/// Coalesce pulldown's separate bracket tokens before scanning text runs.
/// Raw HTML is never interpreted, and verbatim code never resolves project icons.
pub fn markdown_ast(source: &str) -> String {
    let options = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    let mut stack = Vec::new();
    let mut children = Vec::new();
    let mut text = String::new();
    let mut code = false;
    for event in Parser::new_ext(source, options) {
        if let Event::Text(s) = &event {
            if code {
                children.push(json!({"type":"text","text":s.as_ref()}));
            } else {
                text.push_str(s);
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
                if tag == TagEnd::CodeBlock {
                    code = false;
                }
                if let Some((mut parent, siblings)) = stack.pop() {
                    parent["children"] = Value::Array(children);
                    children = siblings;
                    children.push(parent);
                }
            }
            Event::Code(s) => children.push(json!({"type":"code","text":s.as_ref()})),
            Event::Html(s) | Event::InlineHtml(s) => children.push(json!({"type":"text","text":s.as_ref()})),
            Event::SoftBreak | Event::HardBreak => children.push(json!({"type":"break"})),
            Event::Rule => children.push(json!({"type":"rule"})),
            Event::TaskListMarker(checked) => children.push(json!({"type":"task","checked":checked})),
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
    for s in ["set:star", "break", "strong", "strike", "table", "[[icon:a]]", "[[icon:b]]"] {
        assert!(ast.contains(s), "{ast}");
    }
}

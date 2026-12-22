use super::*;
use markup::{Block, Inline, Paragraph};

/// Insert temporary text boundaries, then split *style spans*, not DSL strings.
/// This keeps the non-selected part of a textured span textured and prevents
/// a parent fill or nested foreground from winning over the new solid mark.
pub(super) fn mark(
    source: &str,
    bookmark: SelectionBookmark,
    style: &InlineStyleSpec,
) -> Result<String, String> {
    let mut markers = ('\u{e000}'..='\u{f8ff}').filter(|c| !source.contains(*c));
    let mut next = || markers.next().ok_or("no free selection boundary");
    let (start, end) = (next()?, next()?);
    let mut text = source.to_string();
    text.insert(bookmark.end, end);
    text.insert(bookmark.start, start);
    let mut parsed = markup::parse_card_markup(&text);
    if !parsed.valid {
        return Err("selection crosses invalid markup".into());
    }
    let mut edit = Mark {
        start,
        end,
        phase: 0,
        style,
    };
    for block in &mut parsed.document.blocks {
        match block {
            Block::Paragraph(p) => edit.apply(p),
            Block::List { items, .. } => {
                for p in items.iter_mut().flatten() {
                    edit.apply(p)
                }
            }
        }
    }
    if edit.phase != 2 {
        return Err("selection boundary inside an atomic tag".into());
    }
    let result = markup::serialize_card_markup(&parsed.document);
    if result.contains([start, end]) || !markup::parse_card_markup(&result).valid {
        return Err("invalid mark".into());
    }
    Ok(result)
}

struct Mark<'a> {
    start: char,
    end: char,
    phase: usize,
    style: &'a InlineStyleSpec,
}
impl Mark<'_> {
    fn split(&mut self, children: Vec<Inline>) -> [Vec<Inline>; 3] {
        let mut groups: [Vec<Inline>; 3] = Default::default();
        for child in children {
            match child {
                Inline::Text { value } => {
                    let mut rest = value.as_str();
                    while let Some((before, after)) = rest.split_once([self.start, self.end]) {
                        if !before.is_empty() {
                            groups[self.phase].push(Inline::Text {
                                value: before.into(),
                            })
                        }
                        self.phase = if rest[before.len()..].starts_with(self.start) {
                            1
                        } else {
                            2
                        };
                        rest = after;
                    }
                    if !rest.is_empty() {
                        groups[self.phase].push(Inline::Text { value: rest.into() })
                    }
                }
                Inline::Span { style, children } => {
                    for (phase, children) in self.split(children).into_iter().enumerate() {
                        if children.is_empty() {
                            continue;
                        }
                        let mut style = style.clone();
                        if phase == 1 {
                            if self.style.color.is_some() {
                                style.fill_source = None;
                                style.color = None
                            }
                            if self.style.background_color.is_some() {
                                style.background_color = None
                            }
                        }
                        if style == InlineStyleSpec::default() {
                            groups[phase].extend(children)
                        } else {
                            groups[phase].push(Inline::Span { style, children })
                        }
                    }
                }
                atom => groups[self.phase].push(atom),
            }
        }
        groups
    }
    fn apply(&mut self, p: &mut Paragraph) {
        let [mut before, mut selected, after] = self.split(std::mem::take(&mut p.children));
        if let [Inline::Span { style, .. }] = selected.as_mut_slice() {
            if let Some(color) = &self.style.color {
                style.color = Some(color.clone())
            }
            if let Some(bg) = &self.style.background_color {
                style.background_color = Some(bg.clone())
            }
            before.extend(selected)
        } else if !selected.is_empty() {
            before.push(Inline::Span {
                style: self.style.clone(),
                children: selected,
            });
        }
        before.extend(after);
        p.children = before;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn solid_clears_only_selected_fill_background_preserves_stroke() {
        let text = "@style(fill=pattern,stroke=black 1pt){hello}";
        let mut editor = RichTextSessionController::new(text);
        let start = text.find("hello").unwrap();
        editor.set_selection(start, start + 5);
        editor.preview_color("red", true);
        editor.set_selection(0, 0);
        editor.commit_preview().unwrap();
        assert_eq!(
            editor.source(),
            "@style(bg=red,fill=pattern,stroke=black 1pt){hello}"
        );
        editor.undo();
        editor.set_selection(start, start + 5);
        editor.preview_color("blue", false);
        editor.commit_preview().unwrap();
        assert_eq!(
            editor.source(),
            "@style(color=blue,stroke=black 1pt){hello}"
        );
        editor.undo();
        editor.set_selection(start + 1, start + 4);
        editor.preview_color("green", false);
        editor.commit_preview().unwrap();
        assert_eq!(editor.source().matches("fill=pattern").count(), 2);
        assert!(
            editor
                .source()
                .contains("@style(color=green,stroke=black 1pt){ell}")
        );
    }
}

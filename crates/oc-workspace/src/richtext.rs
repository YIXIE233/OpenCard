mod mark;
use oc_domain::markup::{self, Document, InlineStyleSpec};
use std::ops::Range;

pub type CardMarkupDoc = Document;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SelectionBookmark {
    pub start: usize,
    pub end: usize,
    pub valid: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct EphemeralPreviewOverlay {
    pub style: Option<InlineStyleSpec>,
    pub bookmark: Option<SelectionBookmark>,
    pub preedit: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ImeState {
    Idle,
    Composing {
        ticket: u64,
        bookmark: SelectionBookmark,
        baseline: String,
    },
    Ending {
        ticket: u64,
    },
    Flush {
        ticket: u64,
        bookmark: SelectionBookmark,
        baseline: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EditorMode {
    Rich,
    Source,
}

#[derive(Clone, Debug)]
pub struct RichTextSessionController {
    initial_source: String,
    source: String,
    parsed: CardMarkupDoc,
    diagnostics: Vec<markup::Diagnostic>,
    selection: SelectionBookmark,
    overlay: EphemeralPreviewOverlay,
    ime: ImeState,
    mode: EditorMode,
    history: Vec<String>,
    redo: Vec<String>,
}

impl RichTextSessionController {
    pub fn new(source: impl Into<String>) -> Self {
        let source = source.into();
        let parsed = markup::parse_card_markup(&source);
        Self {
            initial_source: source.clone(),
            source,
            parsed: parsed.document,
            diagnostics: parsed.diagnostics,
            selection: SelectionBookmark::default(),
            overlay: EphemeralPreviewOverlay::default(),
            ime: ImeState::Idle,
            mode: EditorMode::Rich,
            history: Vec::new(),
            redo: Vec::new(),
        }
    }

    pub fn source(&self) -> &str {
        &self.source
    }
    pub fn document(&self) -> &CardMarkupDoc {
        &self.parsed
    }
    pub fn mode(&self) -> EditorMode {
        self.mode
    }
    pub fn ime_state(&self) -> &ImeState {
        &self.ime
    }
    pub fn overlay(&self) -> &EphemeralPreviewOverlay {
        &self.overlay
    }
    pub fn history_len(&self) -> usize {
        self.history.len()
    }
    pub fn diagnostics(&self) -> &[markup::Diagnostic] {
        &self.diagnostics
    }
    pub fn selection(&self) -> SelectionBookmark {
        self.selection
    }
    pub fn shortcuts_enabled(&self) -> bool {
        matches!(self.ime, ImeState::Idle)
    }
    pub fn set_selection(&mut self, start: usize, end: usize) -> bool {
        if start > end
            || end > self.source.len()
            || !self.source.is_char_boundary(start)
            || !self.source.is_char_boundary(end)
        {
            self.selection.valid = false;
            return false;
        }
        self.selection = SelectionBookmark {
            start,
            end,
            valid: true,
        };
        true
    }

    pub fn set_source_text(&mut self, next: String) -> bool {
        if self.mode != EditorMode::Source || !self.shortcuts_enabled() || next == self.source {
            return false;
        }
        self.clear_preview();
        self.history.push(self.source.clone());
        self.redo.clear();
        self.source = next;
        self.refresh();
        self.selection.valid = false;
        true
    }

    /// Byte range in the DSL. Map an open picker's bookmark across disjoint
    /// edits; deletion through the selection permanently cancels that preview.
    pub fn edit_text(&mut self, range: Range<usize>, text: &str) -> Result<bool, String> {
        if self.mode != EditorMode::Rich || !self.shortcuts_enabled() {
            return Ok(false);
        }
        let escaped = markup::escape_markup_text(text);
        if !self.replace_range(range.clone(), &escaped)? {
            return Ok(false);
        }
        if let Some(b) = &mut self.overlay.bookmark {
            let delta = escaped.len() as isize - range.len() as isize;
            if range.end <= b.start {
                b.start = b.start.saturating_add_signed(delta);
                b.end = b.end.saturating_add_signed(delta);
            } else if range.start < b.end {
                if range.is_empty() {
                    b.end += escaped.len()
                } else {
                    b.valid = false
                }
            }
        }
        let caret = range.start + escaped.len();
        self.set_selection(caret, caret);
        Ok(true)
    }

    pub fn preview_color(&mut self, color: impl Into<String>, background: bool) {
        if self.mode != EditorMode::Rich || !self.shortcuts_enabled() {
            return;
        }
        self.overlay.bookmark.get_or_insert(self.selection);
        let color = color.into();
        self.overlay.style = Some(InlineStyleSpec {
            color: (!background).then_some(color.clone()),
            background_color: background.then_some(color),
            ..InlineStyleSpec::default()
        });
    }

    pub fn clear_preview(&mut self) {
        self.overlay.style = None;
        self.overlay.bookmark = None;
    }

    pub fn commit_preview(&mut self) -> Result<bool, String> {
        let Some(style) = self.overlay.style.clone() else {
            return Ok(false);
        };
        let Some(bookmark) = self.overlay.bookmark.filter(|b| b.valid && b.start < b.end) else {
            return Ok(false);
        };
        if bookmark.end > self.source.len()
            || !self.source.is_char_boundary(bookmark.start)
            || !self.source.is_char_boundary(bookmark.end)
        {
            return Ok(false);
        }
        let marked = mark::mark(&self.source, bookmark, &style)?;
        let changed = self.replace_range(0..self.source.len(), &marked)?;
        self.clear_preview();
        self.selection.valid = false;
        Ok(changed)
    }

    pub fn begin_composition(&mut self, ticket: u64) -> bool {
        if self.mode != EditorMode::Rich || !self.shortcuts_enabled() || !self.selection.valid {
            return false;
        }
        self.ime = ImeState::Composing {
            ticket,
            bookmark: self.selection,
            baseline: self.source.clone(),
        };
        self.clear_preview();
        true
    }

    pub fn update_composition(&mut self, ticket: u64, preedit: impl Into<String>) -> bool {
        if !matches!(self.ime, ImeState::Composing { ticket: current, .. } if current == ticket) {
            return false;
        }
        self.overlay.preedit = Some(preedit.into());
        true
    }

    /// The final change may precede compositionend. The latter only acknowledges
    /// this ticket and never replays its text.
    pub fn composition_change(&mut self, ticket: u64, text: &str) -> Result<bool, String> {
        if !matches!(self.ime,ImeState::Composing{ticket:t,..}|ImeState::Flush{ticket:t,..} if t==ticket)
        {
            return Ok(false);
        }
        let changed = self.end_composition(ticket, Some(text))?;
        self.ime = ImeState::Ending { ticket };
        Ok(changed)
    }

    pub fn end_composition(
        &mut self,
        ticket: u64,
        committed: Option<&str>,
    ) -> Result<bool, String> {
        let (bookmark, baseline) = match &self.ime {
            ImeState::Ending { ticket: t } if *t == ticket => {
                self.ime = ImeState::Idle;
                return Ok(false);
            }
            ImeState::Composing {
                ticket: t,
                bookmark,
                baseline,
            }
            | ImeState::Flush {
                ticket: t,
                bookmark,
                baseline,
            } if *t == ticket => (*bookmark, baseline.clone()),
            _ => return Ok(false),
        };
        self.ime = ImeState::Ending { ticket };
        let changed = if self.source == baseline {
            if let Some(text) = committed.filter(|text| !text.is_empty()) {
                if bookmark.valid && bookmark.end <= self.source.len() {
                    let replacement = markup::escape_markup_text(text);
                    let changed = self.replace_range(bookmark.start..bookmark.end, &replacement)?;
                    let caret = bookmark.start + replacement.len();
                    self.set_selection(caret, caret);
                    changed
                } else {
                    false
                }
            } else {
                false
            }
        } else {
            false
        };
        self.overlay.preedit = None;
        self.ime = ImeState::Idle;
        Ok(changed)
    }

    pub fn flush(&mut self) -> Result<String, String> {
        if let ImeState::Composing {
            ticket,
            bookmark,
            baseline,
        } = self.ime.clone()
        {
            self.ime = ImeState::Flush {
                ticket,
                bookmark,
                baseline,
            };
        }
        if !self.shortcuts_enabled() {
            return Err("awaiting commitComposition acknowledgement".into());
        }
        self.clear_preview();
        self.mode = EditorMode::Source;
        let output = if self.source == self.initial_source {
            self.initial_source.clone()
        } else {
            self.source.clone()
        };
        self.ime = ImeState::Idle;
        Ok(output)
    }

    pub fn switch_to_rich(&mut self) -> bool {
        if !self.shortcuts_enabled() || !self.diagnostics.is_empty() {
            return false;
        }
        self.mode = EditorMode::Rich;
        true
    }

    pub fn binding_query(&self, cursor: usize) -> Option<&str> {
        if !self.shortcuts_enabled() {
            return None;
        }
        let prefix = self.source.get(..cursor)?;
        let start = prefix.rfind("{{")?;
        if prefix[start + 2..].contains("}}") {
            return None;
        }
        Some(&prefix[start + 2..])
    }

    pub fn icon_query(&self, cursor: usize) -> Option<&str> {
        if !self.shortcuts_enabled() {
            return None;
        }
        let prefix = self.source.get(..cursor)?;
        let start = prefix.rfind("@icon(")? + "@icon(".len();
        let query = &prefix[start..];
        (!query.contains(')')).then_some(query)
    }

    pub fn undo(&mut self) -> bool {
        if !self.shortcuts_enabled() {
            return false;
        }
        self.clear_preview();
        let Some(previous) = self.history.pop() else {
            return false;
        };
        self.redo.push(self.source.clone());
        self.source = previous;
        self.refresh();
        self.selection.valid = false;
        true
    }

    pub fn redo(&mut self) -> bool {
        if !self.shortcuts_enabled() {
            return false;
        }
        self.clear_preview();
        let Some(next) = self.redo.pop() else {
            return false;
        };
        self.history.push(self.source.clone());
        self.source = next;
        self.refresh();
        self.selection.valid = false;
        true
    }

    fn replace_range(&mut self, range: Range<usize>, replacement: &str) -> Result<bool, String> {
        if range.start > range.end
            || range.end > self.source.len()
            || !self.source.is_char_boundary(range.start)
            || !self.source.is_char_boundary(range.end)
        {
            self.selection.valid = false;
            return Err("selection range is no longer valid".into());
        }
        if &self.source[range.clone()] == replacement {
            return Ok(false);
        }
        self.history.push(self.source.clone());
        self.redo.clear();
        self.source.replace_range(range.clone(), replacement);
        self.refresh();
        if self.selection.valid
            && self.selection.start >= range.start
            && self.selection.end <= range.end
        {
            self.selection = SelectionBookmark {
                start: range.start,
                end: range.start + replacement.len(),
                valid: true,
            };
        } else if range.start < self.selection.end && range.end > self.selection.start {
            self.selection.valid = false;
        }
        Ok(true)
    }

    fn refresh(&mut self) {
        let parsed = markup::parse_card_markup(&self.source);
        self.parsed = parsed.document;
        self.diagnostics = parsed.diagnostics;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_is_ephemeral_and_commit_is_one_history_edit() {
        let mut editor = RichTextSessionController::new("hello");
        editor.set_selection(0, 5);
        editor.preview_color("red", false);
        editor.preview_color("blue", false);
        assert_eq!(editor.history_len(), 0);
        editor.commit_preview().unwrap();
        assert_eq!(editor.history_len(), 1);
        assert_eq!(editor.source(), "@style(color=blue){hello}");
        assert!(editor.undo());
        assert_eq!(editor.source(), "hello");
    }

    #[test]
    fn ime_ticket_commits_once_and_untouched_source_flushes_verbatim() {
        let mut editor = RichTextSessionController::new("e\\@x\r\n");
        assert_eq!(editor.flush().unwrap(), "e\\@x\r\n");
        assert!(editor.switch_to_rich());
        editor.set_selection(0, 0);
        assert!(editor.begin_composition(3));
        assert!(editor.update_composition(3, "你"));
        assert!(editor.end_composition(3, Some("你")).unwrap());
        assert!(!editor.end_composition(3, Some("你")).unwrap());
        assert_eq!(editor.history_len(), 1);
        assert_eq!(editor.source(), "你e\\@x\r\n");
    }

    #[test]
    fn deletion_invalidates_selection_and_autocomplete_queries_work() {
        let mut editor = RichTextSessionController::new("hello {{card.name}} @icon(ar");
        editor.set_selection(6, 18);
        editor.flush().unwrap();
        editor.set_source_text("hello @icon(ar".into());
        assert!(!editor.selection.valid);
        assert_eq!(editor.binding_query(8), None);
        assert_eq!(editor.icon_query(editor.source().len()), Some("ar"));
    }

    #[test]
    fn bookmark_maps_across_insert_and_invalidates_on_delete() {
        let mut editor = RichTextSessionController::new("hello");
        editor.set_selection(1, 4);
        editor.preview_color("red", false);
        editor.edit_text(0..0, "甲").unwrap();
        editor.commit_preview().unwrap();
        assert_eq!(editor.source(), "甲h@style(color=red){ell}o");
        editor.undo();
        editor.set_selection(4, 7);
        editor.preview_color("blue", true);
        editor.edit_text(4..7, "").unwrap();
        assert!(!editor.commit_preview().unwrap());
        assert_eq!(editor.source(), "甲ho");
    }

    #[test]
    fn ime_flush_waits_for_ack_and_never_commits_preedit() {
        let mut e = RichTextSessionController::new("");
        e.set_selection(0, 0);
        assert!(e.begin_composition(1));
        e.update_composition(1, "ren");
        assert!(e.flush().is_err());
        assert!(matches!(e.ime_state(), ImeState::Flush { ticket: 1, .. }));
        assert_eq!(e.source(), "");
        assert!(e.composition_change(1, "人").unwrap());
        assert!(matches!(e.ime_state(), ImeState::Ending { ticket: 1 }));
        assert!(!e.end_composition(1, Some("人")).unwrap());
        assert!(e.begin_composition(2));
        assert!(!e.end_composition(1, None).unwrap());
        assert!(e.end_composition(2, Some("人")).unwrap());
        assert!(e.begin_composition(3));
        assert!(!e.end_composition(3, None).unwrap());
        assert_eq!(e.history_len(), 2);
        assert_eq!(e.flush().unwrap(), "人人");
        assert!(!e.begin_composition(4));
        assert!(e.set_source_text("@style(b){".into()));
        assert!(!e.switch_to_rich());
        assert!(!e.diagnostics().is_empty());
        assert_eq!(e.flush().unwrap(), "@style(b){");
    }
}

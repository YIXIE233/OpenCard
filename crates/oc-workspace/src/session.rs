use crate::ReadDependency;
use crate::address::{ResourceFamily, TextAddress};
use oc_domain::source::{Source, SourceError, Splice};
use oc_domain::{Ack, DocRev, EditOp, FieldAddr, Intent, OcError, SessionId};
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    path::PathBuf,
    time::{Duration, Instant},
};

pub const HISTORY_BUDGET_BYTES: usize = 32 * 1024 * 1024;
pub const HISTORY_COALESCE_WINDOW: Duration = Duration::from_millis(300);

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SelectionSnapshot {
    pub anchor: usize,
    pub head: usize,
}

#[derive(Clone, Debug)]
pub struct HistoryEntry {
    pub family: ResourceFamily,
    pub target: String,
    pub patches: Vec<Splice>,
    pub before_selection: SelectionSnapshot,
    pub after_selection: SelectionSnapshot,
    pub timestamp: Instant,
}

impl HistoryEntry {
    fn memory_bytes(&self) -> usize {
        std::mem::size_of::<Self>()
            + self.target.len()
            + self
                .patches
                .iter()
                .map(|patch| {
                    std::mem::size_of::<Splice>() + patch.removed.len() + patch.replacement.len()
                })
                .sum::<usize>()
    }
}

#[derive(Clone, Debug)]
pub struct ContentHistory {
    undo: VecDeque<HistoryEntry>,
    redo: Vec<HistoryEntry>,
    bytes: usize,
    budget: usize,
    saved_rev: Option<DocRev>,
    saved_hash: Option<blake3::Hash>,
    pending: BTreeMap<DocRev, blake3::Hash>,
    self_writes: HashMap<PathBuf, [u8; 32]>,
    coalesce_allowed: bool,
}

impl Default for ContentHistory {
    fn default() -> Self {
        Self {
            undo: Default::default(),
            redo: vec![],
            budget: HISTORY_BUDGET_BYTES,
            bytes: 0,
            saved_rev: None,
            saved_hash: None,
            pending: Default::default(),
            self_writes: Default::default(),
            coalesce_allowed: false,
        }
    }
}

impl ContentHistory {
    pub fn with_budget(budget: usize) -> Self {
        Self {
            budget,
            ..Self::default()
        }
    }

    pub fn saved_rev(&self) -> Option<DocRev> {
        self.saved_rev
    }
    pub fn memory_bytes(&self) -> usize {
        self.bytes
    }
    pub fn undo_len(&self) -> usize {
        self.undo.len()
    }
    pub fn redo_len(&self) -> usize {
        self.redo.len()
    }

    pub fn record(&mut self, entry: HistoryEntry) {
        self.bytes -= self.redo.drain(..).map(|e| e.memory_bytes()).sum::<usize>();
        let coalesce = self.coalesce_allowed
            && self.undo.back().is_some_and(|last| {
                last.family == entry.family
                    && last.target == entry.target
                    && entry.timestamp.saturating_duration_since(last.timestamp)
                        <= HISTORY_COALESCE_WINDOW
            });
        if coalesce {
            let previous = self.undo.back_mut().expect("checked history entry");
            self.bytes +=
                entry.memory_bytes() - std::mem::size_of::<HistoryEntry>() - entry.target.len();
            previous.patches.extend(entry.patches);
            previous.after_selection = entry.after_selection;
            previous.timestamp = entry.timestamp;
        } else {
            self.bytes += entry.memory_bytes();
            self.undo.push_back(entry);
        }
        self.coalesce_allowed = true;
        while self.bytes > self.budget {
            self.bytes -= self.undo.pop_front().unwrap().memory_bytes();
        }
    }

    pub fn snapshot(&mut self, rev: DocRev, source: &Source) {
        self.pending.insert(rev, blake3::hash(source.as_bytes()));
        self.break_coalescing();
    }

    pub fn mark_saved(&mut self, rev: DocRev, bytes: &[u8]) -> Result<(), OcError> {
        let snapshot = self
            .pending
            .get(&rev)
            .ok_or_else(|| failure("unknown saved revision"))?;
        if *snapshot != blake3::hash(bytes) {
            return Err(failure("saved bytes do not match revision snapshot"));
        }
        if self.saved_rev.is_some_and(|saved| saved > rev) {
            return Err(failure("out-of-order save acknowledgement"));
        }
        self.saved_rev = Some(rev);
        self.saved_hash = Some(*snapshot);
        self.pending.retain(|k, _| *k > rev);
        Ok(())
    }

    fn break_coalescing(&mut self) {
        self.coalesce_allowed = false;
    }

    pub fn is_dirty(&self, source: &Source) -> bool {
        self.saved_hash != Some(blake3::hash(source.as_bytes()))
    }

    pub fn remember_self_write(&mut self, path: PathBuf, bytes: &[u8]) {
        self.self_writes
            .insert(path, *blake3::hash(bytes).as_bytes());
    }

    pub fn consume_self_write_echo(&mut self, path: &PathBuf, bytes: &[u8]) -> bool {
        let Some(expected) = self.self_writes.get(path) else {
            return false;
        };
        if expected == blake3::hash(bytes).as_bytes() {
            self.self_writes.remove(path);
            true
        } else {
            false
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Overlay {
    pub hover_color: Option<String>,
    pub ime_preedit: Option<String>,
    pub drag_transform: Option<[f64; 6]>,
    pub focused_grid_row: Option<String>,
}

/// Immutable export/save snapshot. Transient `Overlay` is deliberately absent.
#[derive(Clone, Debug)]
pub struct CommittedFreeze {
    pub revision: DocRev,
    pub(crate) sources: BTreeMap<String, Source>,
}

impl CommittedFreeze {
    pub fn sources(&self) -> &BTreeMap<String, Source> {
        &self.sources
    }
    pub fn new(revision: DocRev, sources: BTreeMap<String, Source>) -> Self {
        Self { revision, sources }
    }
}

#[derive(Clone, Debug)]
pub struct Session {
    pub id: SessionId,
    pub epoch: u64,
    pub target: TextAddress,
    pub(crate) committed: Source,
    pub(crate) revision: DocRev,
    pub history: ContentHistory,
    pub overlay: Overlay,
    selection: SelectionSnapshot,
    changes: Vec<ReadDependency>,
}

impl Session {
    pub fn new(id: SessionId, epoch: u64, target: TextAddress, source: Source) -> Self {
        let mut history = ContentHistory::with_budget(HISTORY_BUDGET_BYTES);
        history.snapshot(DocRev(0), &source);
        history
            .mark_saved(DocRev(0), source.as_bytes())
            .expect("initial snapshot is saved");
        Self {
            id,
            epoch,
            target,
            committed: source,
            revision: DocRev(0),
            history,
            overlay: Overlay::default(),
            selection: SelectionSnapshot::default(),
            changes: vec![],
        }
    }

    pub fn set_selection(&mut self, selection: SelectionSnapshot) {
        self.selection = selection;
    }
    pub fn selection(&self) -> SelectionSnapshot {
        self.selection
    }
    pub fn is_dirty(&self) -> bool {
        self.history.is_dirty(&self.committed)
    }

    pub fn mark_saved(&mut self, rev: DocRev, bytes: &[u8]) -> Result<(), OcError> {
        if rev == self.revision {
            self.history.snapshot(rev, &self.committed);
        }
        self.history.mark_saved(rev, bytes)
    }

    pub fn revision(&self) -> DocRev {
        self.revision
    }
    pub fn source(&self) -> &Source {
        &self.committed
    }
    /// Pass to the fragment cache after each new revision. Unstructured edits,
    /// undo and redo conservatively re-evaluate reads scoped to this source.
    pub fn last_changes(&self) -> &[ReadDependency] {
        &self.changes
    }
    pub(crate) fn record_changes(&mut self, changes: Vec<ReadDependency>) {
        self.changes = changes;
    }
    fn changed_source(&mut self) {
        self.changes = vec![
            ReadDependency::Source(self.target.path.clone()),
            ReadDependency::Resource(self.target.path.clone()),
        ];
    }
    pub fn abort_save(&mut self, rev: DocRev) {
        self.history.pending.remove(&rev);
    }

    /// Captures the exact revision submitted to an asynchronous save and
    /// prevents edits after this point from joining its undo group.
    pub fn begin_save(&mut self) -> (DocRev, Vec<u8>) {
        self.history.snapshot(self.revision, &self.committed);
        (self.revision, self.committed.as_bytes().to_vec())
    }

    pub fn freeze(&self) -> CommittedFreeze {
        CommittedFreeze::new(
            self.revision,
            [(self.target.path.clone(), self.committed.clone())].into(),
        )
    }

    pub fn dispatch(&mut self, intent: Intent) -> Ack {
        if intent.session_id != self.id
            || intent.session_epoch != self.epoch
            || intent.base_rev != self.revision
        {
            return Ack::Conflict(failure("session or base revision is stale"));
        }
        if intent.field.source != self.target.path {
            return Ack::Conflict(failure("field address targets a different source"));
        }
        let splice = match field_splice(&self.committed, &intent.field, intent.op) {
            Ok(Some(patch)) => patch,
            Ok(None) => {
                return Ack::Committed {
                    new_rev: self.revision,
                };
            }
            Err(error) => return Ack::Conflict(failure(error.to_string())),
        };
        let next = match self.committed.apply_splice(&splice) {
            Ok(source) => source,
            Err(error) => return Ack::Conflict(failure(error.to_string())),
        };
        self.apply_transaction(
            next,
            vec![splice],
            format!("{:?}", intent.field.segments),
            true,
        );
        Ack::Committed {
            new_rev: self.revision,
        }
    }

    pub(crate) fn apply_transaction(
        &mut self,
        next: Source,
        patches: Vec<Splice>,
        target: String,
        merge: bool,
    ) {
        if next.same_bytes(&self.committed) {
            return;
        }
        if !merge {
            self.history.break_coalescing();
        }
        let before = self.selection;
        for splice in &patches {
            self.selection = map_selection(self.selection, splice);
        }
        self.committed = next;
        self.changed_source();
        self.revision = DocRev(self.revision.0 + 1);
        self.history.record(HistoryEntry {
            family: self.target.family,
            target,
            patches,
            before_selection: before,
            after_selection: self.selection,
            timestamp: Instant::now(),
        });
        if !merge {
            self.history.break_coalescing();
        }
    }

    pub fn undo(&mut self) -> Result<bool, OcError> {
        self.history.break_coalescing();
        let Some(entry) = self.history.undo.back() else {
            return Ok(false);
        };
        let mut next = self.committed.clone();
        for patch in entry.patches.iter().rev() {
            next = next.apply_splice(&patch.inverse()).map_err(failure)?;
        }
        self.selection = entry.before_selection;
        let entry = self.history.undo.pop_back().unwrap();
        self.history.redo.push(entry);
        self.committed = next;
        self.changed_source();
        self.revision = DocRev(self.revision.0 + 1);
        Ok(true)
    }

    pub fn redo(&mut self) -> Result<bool, OcError> {
        self.history.break_coalescing();
        let Some(entry) = self.history.redo.last() else {
            return Ok(false);
        };
        let mut next = self.committed.clone();
        for patch in &entry.patches {
            next = next.apply_splice(patch).map_err(failure)?;
        }
        self.selection = entry.after_selection;
        let entry = self.history.redo.pop().unwrap();
        self.history.undo.push_back(entry);
        self.committed = next;
        self.changed_source();
        self.revision = DocRev(self.revision.0 + 1);
        Ok(true)
    }
}

fn map_selection(selection: SelectionSnapshot, patch: &Splice) -> SelectionSnapshot {
    fn map(position: usize, patch: &Splice) -> usize {
        if position <= patch.span.start {
            position
        } else if position >= patch.span.end {
            position.saturating_add_signed(patch.len_delta())
        } else {
            patch.span.start + patch.replacement.len()
        }
    }
    SelectionSnapshot {
        anchor: map(selection.anchor, patch),
        head: map(selection.head, patch),
    }
}

pub(crate) fn field_splice(
    source: &Source,
    field: &FieldAddr,
    op: EditOp,
) -> Result<Option<Splice>, SourceError> {
    let Some((last, parents)) = field.segments.split_last() else {
        return match op {
            EditOp::SetJson(token) => source.replace_value_text(source.root(), &token).map(Some),
            EditOp::SetNull => source.replace_value_null(source.root()).map(Some),
            EditOp::Reset => Err(SourceError::NotObject(source.root().0)),
        };
    };
    let mut object = source.root();
    for segment in parents {
        object = if source.node(object)?.as_array().is_some() {
            segment
                .parse::<usize>()
                .ok()
                .and_then(|i| source.item(object, i).ok().flatten())
        } else {
            source.child(object, segment)?
        }
        .ok_or_else(|| SourceError::KeyNotFound(segment.clone()))?;
    }
    if let Some(items) = source.node(object)?.as_array() {
        let index = last
            .parse::<usize>()
            .map_err(|_| SourceError::KeyNotFound(last.clone()))?;
        let node = *items
            .get(index)
            .ok_or_else(|| SourceError::KeyNotFound(last.clone()))?;
        return match op {
            EditOp::SetJson(token) => source.replace_value_text(node, &token),
            EditOp::SetNull => source.replace_value_null(node),
            EditOp::Reset => {
                let mut range = source.span(node)?;
                if index + 1 < items.len() {
                    range.end = source.span(items[index + 1])?.start;
                } else if index > 0 {
                    range.start = source.span(items[index - 1])?.end;
                }
                Splice::capture(source.as_bytes(), range.start, range.end, vec![])
            }
        }
        .map(Some);
    }
    match op {
        EditOp::Reset => match source.member(object, last)? {
            Some(_) => source.delete_member(object, last).map(Some),
            None => Ok(None),
        },
        EditOp::SetNull => match source.member(object, last)? {
            Some(member) => source.replace_value(member.value, b"null").map(Some),
            None => source.insert_member(object, last, b"null").map(Some),
        },
        EditOp::SetJson(value) => match source.member(object, last)? {
            Some(member) => source
                .replace_value(member.value, value.as_bytes())
                .map(Some),
            None => source
                .insert_member(object, last, value.as_bytes())
                .map(Some),
        },
    }
}

fn failure(message: impl std::fmt::Display) -> OcError {
    OcError {
        code: "oc-workspace/session",
        message: message.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn intent(session: &Session, rev: DocRev, value: &str) -> Intent {
        Intent {
            session_id: session.id.clone(),
            session_epoch: session.epoch,
            base_rev: rev,
            client_seq: 1,
            field: FieldAddr {
                source: session.target.path.clone(),
                segments: vec!["title".into()],
            },
            op: EditOp::SetJson(value.into()),
        }
    }

    #[test]
    fn dispatch_checks_base_revision_and_history_can_undo_to_saved_content() {
        let source = Source::from_str("{\"title\":\"A\"}").unwrap();
        let mut session = Session::new(
            SessionId("s".into()),
            7,
            TextAddress::parse("a.ocdocument").unwrap(),
            source,
        );
        let saved = session.committed.as_bytes().to_vec();
        session.mark_saved(DocRev(0), &saved).unwrap();
        assert_eq!(
            session.dispatch(intent(&session, DocRev(0), "\"B\"")),
            Ack::Committed { new_rev: DocRev(1) }
        );
        assert!(session.is_dirty());
        assert!(matches!(
            session.dispatch(intent(&session, DocRev(0), "\"C\"")),
            Ack::Conflict(_)
        ));
        assert!(session.undo().unwrap());
        assert!(!session.is_dirty());
    }

    #[test]
    fn same_target_edits_coalesce_but_oversized_history_respects_budget() {
        let source = Source::from_str("{\"title\":\"A\"}").unwrap();
        let mut session = Session::new(
            SessionId("s".into()),
            1,
            TextAddress::parse("a.ocdocument").unwrap(),
            source,
        );
        session.dispatch(intent(&session, DocRev(0), "\"B\""));
        session.dispatch(intent(&session, session.revision, "\"C\""));
        assert_eq!(session.history.undo_len(), 1);
        session.undo().unwrap();
        assert_eq!(session.committed.as_bytes(), b"{\"title\":\"A\"}");

        let mut history = ContentHistory::with_budget(2);
        let patch = Splice::capture(b"a", 0, 1, b"long".to_vec()).unwrap();
        history.record(HistoryEntry {
            family: ResourceFamily::File,
            target: "file.txt".into(),
            patches: vec![patch],
            before_selection: SelectionSnapshot::default(),
            after_selection: SelectionSnapshot::default(),
            timestamp: Instant::now(),
        });
        assert_eq!(history.memory_bytes(), 0);
        assert_eq!(history.undo_len(), 0);
    }

    #[test]
    fn saving_old_revision_does_not_clean_later_edit_and_echo_hash_is_exact() {
        let source = Source::from_str("{\"title\":\"A\"}").unwrap();
        let mut session = Session::new(
            SessionId("s".into()),
            1,
            TextAddress::parse("a.ocdocument").unwrap(),
            source,
        );
        session.dispatch(intent(&session, DocRev(0), "\"B\""));
        let (rev_b, bytes_b) = session.begin_save();
        session.dispatch(intent(&session, rev_b, "\"C\""));
        session.mark_saved(rev_b, &bytes_b).unwrap();
        assert!(session.is_dirty());
        assert!(session.undo().unwrap());
        assert!(!session.is_dirty());
        assert_eq!(session.committed.as_bytes(), bytes_b);
        let path = PathBuf::from("a.ocdocument");
        session.history.remember_self_write(path.clone(), &bytes_b);
        assert!(!session.history.consume_self_write_echo(&path, b"external"));
        assert!(session.history.consume_self_write_echo(&path, &bytes_b));
        assert!(!session.history.consume_self_write_echo(&path, &bytes_b));
    }

    #[test]
    fn freeze_contains_source_but_not_overlay() {
        let source = Source::from_str("{}").unwrap();
        let mut session = Session::new(
            SessionId("s".into()),
            1,
            TextAddress::parse("a.ocdocument").unwrap(),
            source,
        );
        session.overlay.hover_color = Some("red".into());
        let freeze = session.freeze();
        assert_eq!(freeze.sources["a.ocdocument"].as_bytes(), b"{}");
    }
}

//! Document sessions: open/close/info, structured intents, undo/redo,
//! save, field reads, and registry-validated config read/write.

use super::OcWorkspaceSession;
use oc_domain::{Ack, DocRev, EditOp, FieldAddr, Intent, SessionId};
use oc_workspace::{AddressAdapter, CommittedFreeze, ResourceFamily, Session, TextAddress};
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

pub(super) fn detached(session: &Session) -> bool {
    session.target.path.starts_with("draft://") || Path::new(&session.target.path).is_absolute()
}

// Dialogs return drive/UNC paths, whereas project roots on Windows use verbatim paths.
fn editor_path(path: &Path) -> String {
    let value = path.to_string_lossy().replace('\\', "/");
    if let Some(unc) = value.strip_prefix("//?/UNC/") {
        return format!("//{unc}");
    }
    value.strip_prefix("//?/").unwrap_or(&value).to_owned()
}

fn entry_suffix<'a>(mut path: &'a str, prefix: &str) -> Option<&'a str> {
    for component in prefix.split('/') {
        let (head, tail) = path.split_once('/').unwrap_or((path, ""));
        if head != component && !(cfg!(windows) && head.to_lowercase() == component.to_lowercase()) {
            return None;
        }
        path = tail;
    }
    Some(path)
}

// Match the original JSON.stringify(..., null, 2) ordering and lack of trailing LF.
pub(super) fn blank_card(filename: &str) -> Result<String, String> {
    let stem = crate::desktop::leaf(filename)?
        .strip_suffix(".ocdocument")
        .filter(|s| !s.is_empty())
        .ok_or("Expected an OpenCard filename")?;
    let name = json!(stem);
    let card = Uuid::new_v4();
    let front = Uuid::new_v4();
    let back = Uuid::new_v4();
    Ok(format!(r##"{{
  "type": "card-document",
  "id": "card-document-{card}",
  "name": {name},
  "version": "1.0.0",
  "width": "63",
  "height": "88",
  "faces": {{
    "front": {{
      "type": "card-face",
      "id": "card-face-{front}",
      "background": "#FFFFFF",
      "children": []
    }},
    "back": {{
      "type": "card-face",
      "id": "card-face-{back}",
      "background": "#FFFFFF",
      "children": []
    }}
  }},
  "instances": []
}}"##))
}

impl OcWorkspaceSession {
    /// Mint the next bridge session id (s1, s2, ...).
    fn mint_session_id(&mut self) -> String {
        let id = format!("s{}", self.next_session);
        self.next_session += 1;
        id
    }

    pub(super) fn create_card_draft_sync(&mut self, name: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        let source = oc_domain::source::Source::from_str(&blank_card(name)?).map_err(|e| format!("{e:?}"))?;
        let mut target = TextAddress::parse(name).map_err(|e| e.to_string())?;
        let id = self.mint_session_id();
        target.path = format!("draft://{}/{name}", Uuid::new_v4());
        let session = Session::new(SessionId(id.clone()), 0, target, source);
        let info = session_info_json(&session);
        self.sessions.insert(id, session);
        Ok(info)
    }

    pub(super) fn save_card_as_sync(&mut self, id: &str, path: &str) -> Result<(), String> {
        self.flush_pending_reliable();
        let file = Path::new(path);
        let adapter = if file.is_absolute() { None } else { Some(self.project_ref()?.adapter.clone()) };
        let target = if let Some(adapter) = &adapter {
            adapter.resolve(path).map_err(|e| e.to_string())?
        } else {
            let name = file.file_name().and_then(|s| s.to_str()).ok_or("Invalid file name")?;
            let mut target = TextAddress::parse(name).map_err(|e| e.to_string())?;
            target.path = path.to_string();
            target
        };
        let current = self.sessions.get(id).ok_or("Session closed")?;
        if current.target.family != ResourceFamily::Card || target.family != ResourceFamily::Card {
            return Err("Expected an OpenCard document".into());
        }
        let full_path = |p: &str| self.project.as_ref().map_or_else(|| Path::new(p).to_owned(), |proj| proj.root.join(p));
        let destination = full_path(path);
        let canonical = destination.canonicalize().ok();
        for other in self.sessions.values().filter(|s| s.id.0 != id && !s.target.path.starts_with("draft://")) {
            let existing = full_path(&other.target.path);
            if existing == destination || canonical.is_some() && existing.canonicalize().ok() == canonical {
                return Err("Destination already has an open editor".into());
            }
        }
        let session = self.sessions.get_mut(id).ok_or("Session closed")?;
        let (rev, bytes) = session.begin_save();
        let written = if let Some(adapter) = adapter {
            let freeze = CommittedFreeze::new(rev, [(path.to_owned(), session.source().clone())].into());
            adapter.write_freeze(&freeze, path).map_err(|e| e.to_string())
        } else {
            crate::desktop::write(file, &bytes)
        };
        if let Err(error) = written {
            session.abort_save(rev);
            return Err(error);
        }
        session.mark_saved(rev, &bytes).map_err(|e| e.to_string())?;
        session.target = target;
        Ok(())
    }

    pub(super) fn rename_project_entry_sync(&mut self, path: &str, name: &str) -> Result<String, String> {
        let name = crate::desktop::leaf(name)?;
        let next = path.rsplit_once('/').map_or_else(|| name.to_owned(), |(dir, _)| format!("{dir}/{name}"));
        self.move_project_entry_sync(path, &next)
    }

    pub(super) fn move_project_entry_sync(&mut self, path: &str, next: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        let project = self.project_ref()?;
        if path == next || next.starts_with(&format!("{path}/")) {
            return Err("Cannot move an entry into itself".into());
        }
        for value in [path, &next] {
            let lower = value.to_ascii_lowercase();
            if lower == ".opencard" || lower.starts_with(".opencard/") && !lower.starts_with(".opencard/packages/") {
                return Err("Protected project file".into());
            }
        }
        let source = project.adapter.entry_path(path).map_err(|e| e.to_string())?;
        let destination = project.adapter.entry_path(&next).map_err(|e| e.to_string())?;
        if destination.try_exists().map_err(|e| e.to_string())? {
            return Err("Name already in use".into());
        }
        let source_key = editor_path(&source);
        let destination_key = editor_path(&destination);
        // Resolve all addresses before the move. A failed rename must not retarget any writer.
        let mut moves = Vec::new();
        let mut retired = Vec::new();
        for session in self.sessions.values().filter(|s| !s.target.path.starts_with("draft://")) {
            let old = editor_path(&project.root.join(&session.target.path));
            let Some(suffix) = entry_suffix(&old, &source_key) else {
                if entry_suffix(&old, &destination_key).is_some() {
                    return Err("Destination already has an open editor".into());
                }
                continue;
            };
            let relative = if suffix.is_empty() { next.to_owned() } else { format!("{next}/{suffix}") };
            let mut target = project.adapter.resolve(&relative).map_err(|e| e.to_string())?;
            // A plain text session stores a JSON string internally. Reusing it as a JSON
            // document would change the on-disk encoding on the next edit and save.
            if target.family != session.target.family || target.kind != session.target.kind
                || target.plain_text() != session.target.plain_text()
            {
                if session.is_dirty() {
                    return Err("Save edits before changing the document type".into());
                }
                retired.push(session.id.0.clone());
                continue;
            }
            if detached(session) && target.family == ResourceFamily::Card {
                target.path = editor_path(&project.root.join(&relative));
            }
            moves.push((session.id.0.clone(), target));
        }
        std::fs::rename(source, destination).map_err(|e| e.to_string())?;
        for id in &retired {
            self.sessions.remove(id);
        }
        for (id, target) in moves {
            if let Some(session) = self.sessions.get_mut(&id) {
                session.target = target;
            }
        }
        Ok(json!(retired).to_string())
    }

    /// Open a document through the project AddressAdapter.
    pub(super) fn open_document_sync(&mut self, path: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        TextAddress::parse(path).map_err(|e| e.to_string())?;
        if let Some(session) = self.sessions.values().find(|s| s.target.path == path) {
            return Ok(session_info_json(session));
        }
        let (adapter, epoch) = {
            let project = self.project_ref()?;
            (project.adapter.clone(), project.epoch)
        };
        let session_id = self.mint_session_id();
        let session = adapter.open(path, SessionId(session_id.clone()), epoch).map_err(|e| e.to_string())?;
        let info = session_info_json(&session);
        self.sessions.insert(session_id, session);
        Ok(info)
    }

    /// Drop a session; dirty state is discarded by explicit caller choice.
    pub(super) fn close_document_sync(&mut self, session_id: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        match self.sessions.remove(session_id) {
            Some(_) => Ok(json!({ "sessionId": session_id, "closed": true }).to_string()),
            None => Err(format!("Unknown session: {session_id}")),
        }
    }

    /// Describe a live session without transferring its document text.
    pub(super) fn document_info_sync(&mut self, session_id: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        let session = self.sessions.get(session_id).ok_or_else(|| format!("Unknown session: {session_id}"))?;
        Ok(session_info_json(session))
    }

    /// Dispatch one intent JSON through the single-writer session.
    pub(super) fn dispatch_intent_sync(&mut self, intent_json: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        let value: Value = serde_json::from_str(intent_json).map_err(|e| format!("invalid intent JSON: {e}"))?;
        let intent = parse_intent(&value)?;
        let mut intent = intent;
        intent.field.source = self
            .sessions
            .get(&intent.session_id.0)
            .ok_or_else(|| format!("Unknown session: {}", intent.session_id.0))?
            .target
            .path
            .clone();
        let session = self
            .sessions
            .get_mut(&intent.session_id.0)
            .ok_or_else(|| format!("Unknown session: {}", intent.session_id.0))?;
        let ack = session.dispatch(intent);
        Ok(ack_to_json(&ack))
    }

    /// Undo the newest history entry in a session.
    pub(super) fn undo_document_sync(&mut self, session_id: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        let session = self.sessions.get_mut(session_id).ok_or_else(|| format!("Unknown session: {session_id}"))?;
        let changed = session.undo().map_err(|e| e.to_string())?;
        Ok(mutation_json(session_id, changed, session))
    }

    /// Redo the newest undone history entry in a session.
    pub(super) fn redo_document_sync(&mut self, session_id: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        let session = self.sessions.get_mut(session_id).ok_or_else(|| format!("Unknown session: {session_id}"))?;
        let changed = session.redo().map_err(|e| e.to_string())?;
        Ok(mutation_json(session_id, changed, session))
    }

    /// Save a session through the adapter; false when nothing was dirty.
    pub(super) fn save_document_sync(&mut self, session_id: &str) -> Result<bool, String> {
        self.flush_pending_reliable();
        let session = self.sessions.get(session_id).ok_or("Session closed")?;
        if session.target.path.starts_with("draft://") {
            return Err("Choose a destination for the draft".into());
        }
        if Path::new(&session.target.path).is_absolute() {
            if !session.is_dirty() {
                return Ok(false);
            }
            let path = session.target.path.clone();
            self.save_card_as_sync(session_id, &path)?;
            return Ok(true);
        }
        let adapter = self.project_ref()?.adapter.clone();
        save_with_adapter(&adapter, self.sessions.get_mut(session_id), session_id)
    }

    /// Read one addressed field token from a session source.
    pub(super) fn read_field_sync(&mut self, session_id: &str, segments_json: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        let segments: Vec<String> =
            serde_json::from_str(segments_json).map_err(|e| format!("invalid segments JSON: {e}"))?;
        if segments.is_empty() {
            return Err("field address cannot be the document root".into());
        }
        let session = self.sessions.get(session_id).ok_or_else(|| format!("Unknown session: {session_id}"))?;
        let token = read_field_token(session, &segments)?;
        Ok(json!({ "sessionId": session_id, "valueJson": token }).to_string())
    }

    /// Read a structured file through the adapter (icons aggregate).
    pub(super) fn read_text_sync(&mut self, path: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        config_address(path)?;
        self.project_ref()?.adapter.read_text(path).map_err(|e| e.to_string())
    }

    /// Let AddressAdapter validate and atomically persist the registry.
    /// In particular a new export profile need not exist before this call.
    pub(super) fn write_text_sync(&mut self, path: &str, text: &str) -> Result<(), String> {
        self.flush_pending_reliable();
        config_address(path)?;
        if self.sessions.values().any(|s| s.target.path == path) {
            return Err("config already has a writer; dispatch through the open session".into());
        }
        let source = oc_domain::source::Source::from_str(text).map_err(|e| format!("{e:?}"))?;
        let freeze = oc_workspace::CommittedFreeze::new(DocRev(0), [(path.to_owned(), source)].into());
        let project = self.project_mut()?;
        project.adapter.write_freeze(&freeze, path).map_err(|e| e.to_string())?;
        project.env = oc_workspace::ProjectResourceEnv::open(&project.root).map_err(|e| e.to_string())?;
        project.package_epoch += 1;
        Ok(())
    }
}

fn config_address(path: &str) -> Result<(), String> {
    use oc_workspace::ResourceFamily::*;
    match TextAddress::parse(path).map_err(|e| e.to_string())?.family {
        Project | Fonts | CustomBlocks | Locale | Icons | Export => Ok(()),
        _ => Err(format!("not a project configuration: {path}")),
    }
}

/// Save helper keeping the adapter/session borrow split in one place.
fn save_with_adapter(
    adapter: &AddressAdapter,
    session: Option<&mut oc_workspace::Session>,
    session_id: &str,
) -> Result<bool, String> {
    let session = session.ok_or_else(|| format!("Unknown session: {session_id}"))?;
    adapter.save(session).map_err(|e| e.to_string())
}

/// Session descriptor JSON shared by open/info (rev as decimal string).
fn session_info_json(session: &oc_workspace::Session) -> String {
    let selection = session.selection();
    json!({
        "sessionId": session.id.0,
        "sessionEpoch": session.epoch,
        "path": session.target.path,
        "family": format!("{:?}", session.target.family),
        "rev": session.revision().to_string(),
        "dirty": session.is_dirty(),
        "undoLen": session.history.undo_len(),
        "redoLen": session.history.redo_len(),
        "selection": { "anchor": selection.anchor, "head": selection.head },
    })
    .to_string()
}

/// Mutation result JSON shared by undo/redo.
fn mutation_json(session_id: &str, changed: bool, session: &oc_workspace::Session) -> String {
    json!({
        "sessionId": session_id,
        "changed": changed,
        "rev": session.revision().to_string(),
        "dirty": session.is_dirty(),
    })
    .to_string()
}

/// Encode an Ack; conflicts are data, not bridge errors.
fn ack_to_json(ack: &Ack) -> String {
    match ack {
        Ack::Committed { new_rev } => json!({
            "status": "committed", "newRev": new_rev.to_string()
        })
        .to_string(),
        Ack::Queued { job_id } => json!({
            "status": "queued", "jobId": job_id
        })
        .to_string(),
        Ack::Conflict(error) => json!({
            "status": "conflict",
            "error": { "code": error.code, "message": error.message },
        })
        .to_string(),
    }
}

/// Parse the TS intent wire shape into an oc-domain Intent.
///
/// Schema: {sessionId, sessionEpoch, baseRev, clientSeq?, segments?,
/// op:{kind:"setJson",value}|{kind:"setNull"}|{kind:"reset"}}.
/// The field source is filled from the live session, never from JS.
fn parse_intent(value: &Value) -> Result<Intent, String> {
    let object = value.as_object().ok_or_else(|| "intent must be a JSON object".to_string())?;
    let session_id = required_string(object, "sessionId")?;
    let session_epoch = required_u64(object, "sessionEpoch")?;
    let base_rev = DocRev(required_u64(object, "baseRev")?);
    let client_seq = optional_u64(object.get("clientSeq")).unwrap_or(0);
    let segments = parse_segments(object.get("segments"))?;
    let op = parse_op(object.get("op"))?;
    Ok(Intent {
        session_id: SessionId(session_id),
        session_epoch,
        base_rev,
        client_seq,
        field: FieldAddr { source: String::new(), segments },
        op,
    })
}

/// Parse edit-op kinds from the wire object.
fn parse_op(value: Option<&Value>) -> Result<EditOp, String> {
    let object = value.and_then(Value::as_object).ok_or_else(|| "intent.op must be an object".to_string())?;
    match required_string(object, "kind")?.as_str() {
        "setJson" => Ok(EditOp::SetJson(required_string(object, "value")?)),
        "setNull" => Ok(EditOp::SetNull),
        "reset" => Ok(EditOp::Reset),
        other => Err(format!("unknown intent op kind: {other}")),
    }
}

/// Parse the segments array (defaults to the document root).
fn parse_segments(value: Option<&Value>) -> Result<Vec<String>, String> {
    match value {
        None => Ok(Vec::new()),
        Some(Value::Array(items)) => {
            let mut segments = Vec::with_capacity(items.len());
            for item in items {
                segments.push(item.as_str().ok_or_else(|| "intent segment must be a string".to_string())?.to_string());
            }
            Ok(segments)
        }
        Some(_) => Err("intent.segments must be an array".to_string()),
    }
}

/// Walk a session source by segments and return the raw token text.
fn read_field_token(session: &oc_workspace::Session, segments: &[String]) -> Result<String, String> {
    let source = session.source();
    let mut current = source.root();
    for segment in segments {
        let by_name = |source: &oc_domain::source::Source, node| {
            source.child(node, segment).map_err(|e| format!("field segment unavailable: {e:?}"))
        };
        let next = match segment.parse::<usize>() {
            Ok(index) => {
                let by_index = source.item(current, index).map_err(|e| format!("field segment unavailable: {e:?}"))?;
                match by_index {
                    Some(node) => Some(node),
                    None => by_name(source, current)?,
                }
            }
            Err(_) => by_name(source, current)?,
        };
        current = next.ok_or_else(|| format!("field segment not found: {segment}"))?;
    }
    let bytes = source.text_of(current).map_err(|e| format!("field token unavailable: {e:?}"))?;
    std::str::from_utf8(bytes).map(|text| text.to_string()).map_err(|e| format!("field token is not UTF-8: {e}"))
}

/// Required string field from a JSON object.
fn required_string(object: &serde_json::Map<String, Value>, key: &str) -> Result<String, String> {
    object.get(key).and_then(Value::as_str).map(str::to_string).ok_or_else(|| format!("intent.{key} must be a string"))
}

/// Required u64 field, accepting JSON numbers or decimal strings.
fn required_u64(object: &serde_json::Map<String, Value>, key: &str) -> Result<u64, String> {
    optional_u64(object.get(key)).ok_or_else(|| format!("intent.{key} must be a u64 or decimal string"))
}

/// Read a u64 from a JSON number or a decimal string.
fn optional_u64(value: Option<&Value>) -> Option<u64> {
    match value {
        Some(Value::Number(number)) => number.as_u64(),
        Some(Value::String(text)) => text.parse().ok(),
        _ => None,
    }
}

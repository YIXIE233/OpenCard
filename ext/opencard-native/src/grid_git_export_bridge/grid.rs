use nsh_core::prelude::*;
use oc_domain::{
    OcError,
    card::{ReadOrigin, WriteTarget},
};
use oc_host::xlsx::dictionary_workbook::ProjectDictionaryWorkbookLabels;
use oc_workspace::{
    CardIndex, CellProjectionState, CombinationCard, EditorLease, GridCommand, GridRowKind, ReadDependency, ReadTicket,
    Session, TransposedGridModel, export_card_workbook as write_card_workbook,
};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// Format one workspace error as a stable code-plus-message string.
fn oc_string(error: &OcError) -> String {
    format!("{}: {}", error.code, error.message)
}

/// Decode one structured JSON payload into a typed bridge request.
fn decode<T: DeserializeOwned>(payload: String) -> Result<T, String> {
    serde_json::from_str(&payload).map_err(|error| format!("invalid request json: {error}"))
}

/// Encode dependency changes as narrow kind-plus-key projections.
fn encode_changes(changes: &[ReadDependency]) -> Value {
    Value::Array(
        changes
            .iter()
            .map(|change| match change {
                ReadDependency::Source(path) => json!({"kind": "source", "path": path}),
                ReadDependency::Field(key) => json!({"kind": "field", "key": key}),
                ReadDependency::Resource(path) => json!({"kind": "resource", "path": path}),
            })
            .collect(),
    )
}

/// Narrow mirror of one combination part id and display name.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CombinationPart {
    id: String,
    name: String,
}

/// Narrow mirror of one editor lease crossing the bridge.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LeasePayload {
    card_id: String,
    block_id: String,
    field_key: String,
    generation: u64,
}

impl LeasePayload {
    fn into_lease(self) -> EditorLease {
        EditorLease {
            card_id: self.card_id,
            block_id: self.block_id,
            field_key: self.field_key,
            generation: self.generation,
        }
    }
}

/// Encode one live editor lease, or null when no editor is active.
fn encode_lease(lease: Option<&EditorLease>) -> Value {
    match lease {
        Some(lease) => json!({
            "cardId": lease.card_id, "blockId": lease.block_id,
            "fieldKey": lease.field_key, "generation": lease.generation,
        }),
        None => Value::Null,
    }
}

/// Encode where a projected cell value was read from.
fn encode_origin(origin: &ReadOrigin) -> Value {
    match origin {
        ReadOrigin::Default => json!({"kind": "default"}),
        ReadOrigin::Blueprint => json!({"kind": "blueprint"}),
        ReadOrigin::Instance(id) => json!({"kind": "instance", "id": id}),
    }
}

/// Encode the write target of one projected cell.
fn encode_target(target: &WriteTarget) -> Value {
    match target {
        WriteTarget::Blueprint => json!({"kind": "blueprint"}),
        WriteTarget::Instance(id) => json!({"kind": "instance", "id": id}),
    }
}

/// Default column width when a session carries no column hint.
const DEFAULT_COLUMN_WIDTH: f64 = 120.0;

/// Transposed card grid state owned by one workspace session.
#[class]
pub struct OcTransposedGridHandle {
    base: oc_domain::DocRev,
    session: Option<Session>,
    model: Option<TransposedGridModel>,
    selection: BTreeMap<String, Vec<String>>,
    column_width: f64,
    dpr: f64,
    focused: Option<(usize, f64)>,
}

impl OcTransposedGridHandle {
    /// Wrap an existing session and grid model.
    pub(crate) fn new(session: Session, model: TransposedGridModel) -> Self {
        let column_width = model
            .columns()
            .first()
            .map(|column| column.width)
            .filter(|width| width.is_finite() && *width > 0.0)
            .unwrap_or(DEFAULT_COLUMN_WIDTH);
        Self {
            base: session.revision(),
            session: Some(session),
            model: Some(model),
            selection: BTreeMap::new(),
            column_width,
            dpr: 1.0,
            focused: None,
        }
    }

    /// Build the grid model for a session from a field selection.
    pub(crate) fn from_session(
        session: Session,
        selection: BTreeMap<String, Vec<String>>,
        column_width: f64,
    ) -> Result<Self, String> {
        let width = if column_width.is_finite() && column_width > 0.0 { column_width } else { DEFAULT_COLUMN_WIDTH };
        let base = session.revision();
        let session = crate::studio::card_view(&session)?;
        let model = if session.target.family == oc_workspace::ResourceFamily::Locale {
            // A dictionary workbook is a session operation; it has no card columns.
            TransposedGridModel::new(Vec::new(), Vec::new())
        } else {
            CardIndex::new(&session).map_err(|error| oc_string(&error))?.grid(&selection, width)
        };
        let mut handle = Self::new(session, model);
        handle.base = base;
        handle.selection = selection;
        handle.column_width = width;
        Ok(handle)
    }

    pub(crate) fn commit_to(&mut self, workspace: &mut crate::OcWorkspaceSession) -> Result<String, String> {
        let session = self.session()?;
        let live = workspace.sessions.get_mut(&session.id.0).ok_or("closed grid session")?;
        if live.target != session.target || live.epoch != session.epoch || live.revision() != self.base {
            return Err("stale grid revision".into());
        }
        if live.target.family == oc_workspace::ResourceFamily::Block {
            crate::studio::commit_block(live, session)?;
        } else {
            *live = session.clone();
        }
        self.base = live.revision();
        Ok(self.base.0.to_string())
    }

    fn session(&self) -> Result<&Session, String> {
        self.session.as_ref().ok_or_else(|| "grid busy".to_string())
    }

    fn session_mut(&mut self) -> Result<&mut Session, String> {
        self.session.as_mut().ok_or_else(|| "grid busy".to_string())
    }

    fn model(&self) -> Result<&TransposedGridModel, String> {
        self.model.as_ref().ok_or_else(|| "grid busy".to_string())
    }

    fn model_mut(&mut self) -> Result<&mut TransposedGridModel, String> {
        self.model.as_mut().ok_or_else(|| "grid busy".to_string())
    }

    /// Rebuild the transposed model from the committed session source.
    fn rebuild(&mut self) -> Result<(), String> {
        let selection = self.selection.clone();
        let width = self.column_width;
        let dpr = self.dpr;
        let focused = self.focused;
        let session = match self.session.clone() {
            Some(session) => session,
            None => return Err("grid busy".to_string()),
        };
        let mut model = CardIndex::new(&session).map_err(|error| oc_string(&error))?.grid(&selection, width);
        if dpr.is_finite() && dpr > 0.0 {
            model.round_columns(dpr);
        }
        if let Some((row, extra)) = focused {
            model.set_focused_multiline(Some(row), extra);
        }
        self.model = Some(model);
        Ok(())
    }

    /// Apply one grid batch, rebuild the model, and project rev plus changes.
    fn apply_commands(&mut self, commands: &[GridCommand]) -> Result<String, String> {
        let base = self.session()?.revision();
        let changes = self.session_mut()?.grid_batch(base, commands).map_err(|error| oc_string(&error))?;
        let rev = self.session()?.revision();
        self.rebuild()?;
        Ok(json!({"rev": rev.0.to_string(), "changes": encode_changes(&changes)}).to_string())
    }
}

#[class]
impl OcTransposedGridHandle {
    /// Row descriptors in paint order with heights.
    pub fn rows(&self) -> String {
        let rows = match self.model() {
            Ok(model) => model.rows().to_vec(),
            Err(_) => Vec::new(),
        };
        let projected: Vec<Value> = rows
            .iter()
            .map(|row| match &row.kind {
                GridRowKind::FaceHeader { face_id } => {
                    json!({"kind": "faceHeader", "faceId": face_id, "height": row.height})
                }
                GridRowKind::BlockHeader { face_id, block_id } => json!({
                    "kind": "blockHeader", "faceId": face_id, "blockId": block_id, "height": row.height,
                }),
                GridRowKind::Field { face_id, block_id, field_key, multiline } => json!({
                    "kind": "field", "faceId": face_id, "blockId": block_id,
                    "fieldKey": field_key, "multiline": multiline, "height": row.height,
                }),
            })
            .collect();
        Value::Array(projected).to_string()
    }

    /// Column descriptors with card ids and widths.
    pub fn columns(&self) -> String {
        let columns = match self.model() {
            Ok(model) => model.columns().to_vec(),
            Err(_) => Vec::new(),
        };
        let projected: Vec<Value> =
            columns.iter().map(|column| json!({"cardId": column.card_id, "width": column.width})).collect();
        Value::Array(projected).to_string()
    }

    /// Prefix offsets for rows and columns, including focused expansion.
    pub fn prefix_heights(&self) -> String {
        let Ok(model) = self.model() else {
            return json!({"rowOffsets": [0.0], "columnOffsets": [0.0]}).to_string();
        };
        let focused = self.focused.filter(|(row, _)| {
            model.rows().get(*row).is_some_and(|item| matches!(&item.kind, GridRowKind::Field { multiline: true, .. }))
        });
        let mut row_offsets = vec![0.0];
        let mut row_sum = 0.0;
        for row in model.rows() {
            row_sum += row.height;
            row_offsets.push(row_sum);
        }
        if let Some((focused_row, delta)) = focused {
            for offset in row_offsets.iter_mut().skip(focused_row + 1) {
                *offset += delta;
            }
        }
        let mut column_offsets = vec![0.0];
        let mut column_sum = 0.0;
        for column in model.columns() {
            column_sum += column.width;
            let edge = if self.dpr.is_finite() && self.dpr > 0.0 {
                (column_sum * self.dpr).round() / self.dpr
            } else {
                column_sum
            };
            column_offsets.push(edge);
        }
        json!({
            "rowOffsets": row_offsets.clone(),
            "columnOffsets": column_offsets.clone(),
            "totalHeight": row_offsets.last().copied().unwrap_or(0.0),
            "totalWidth": column_offsets.last().copied().unwrap_or(0.0),
        })
        .to_string()
    }

    /// Reveal one cell position, or null when card or field is unknown.
    pub fn reveal_cell(&self, card_id: String, block_id: String, field_key: String) -> String {
        let found = self.model().ok().and_then(|model| model.reveal_cell(&card_id, &block_id, &field_key));
        match found {
            Some(position) => json!({
                "row": position.row, "column": position.column, "x": position.x,
                "y": position.y, "width": position.width, "height": position.height,
            })
            .to_string(),
            None => "null".to_string(),
        }
    }

    /// Row index at a y offset, or -1 outside the grid.
    pub fn row_at(&self, y: f64) -> i64 {
        let found = self.model().ok().and_then(|model| model.row_at(y));
        found.map(|row| row as i64).unwrap_or(-1)
    }

    /// Column index at an x offset, or -1 outside the grid.
    pub fn column_at(&self, x: f64) -> i64 {
        let found = self.model().ok().and_then(|model| model.column_at(x));
        found.map(|column| column as i64).unwrap_or(-1)
    }

    /// Expand one multiline field row in place; negative row clears it.
    pub fn set_focused_multiline(&mut self, row: i64, extra_height: f64) -> bool {
        if row < 0 {
            self.focused = None;
            return self.model_mut().map(|model| model.set_focused_multiline(None, 0.0)).is_ok();
        }
        let valid = self
            .model()
            .map(|model| {
                model
                    .rows()
                    .get(row as usize)
                    .is_some_and(|item| matches!(&item.kind, GridRowKind::Field { multiline: true, .. }))
            })
            .unwrap_or(false);
        if !valid {
            return false;
        }
        let extra = extra_height.max(0.0);
        self.focused = Some((row as usize, extra));
        match self.model_mut() {
            Ok(model) => {
                model.set_focused_multiline(Some(row as usize), extra);
                true
            }
            Err(_) => false,
        }
    }

    /// Re-round column prefix edges for a device pixel ratio.
    pub fn round_columns(&mut self, dpr: f64) -> bool {
        if !dpr.is_finite() || dpr <= 0.0 {
            return false;
        }
        self.dpr = dpr;
        match self.model_mut() {
            Ok(model) => {
                model.round_columns(dpr);
                true
            }
            Err(_) => false,
        }
    }

    /// Project one cell value with inheritance state and read origin.
    pub fn cell_projection(&self, card_id: String, block_id: String, field_key: String) -> Result<String, String> {
        let session = self.session()?;
        let index = CardIndex::new(session).map_err(|error| oc_string(&error))?;
        let metadata = index.cell_metadata(&block_id, &field_key).map_err(|error| oc_string(&error))?;
        let projection = index
            .project(&card_id, &block_id, &field_key, &mut ReadTicket::default())
            .map_err(|error| oc_string(&error))?;
        let state = match projection.state {
            CellProjectionState::Inherited => "inherited",
            CellProjectionState::Overridden => "overridden",
            CellProjectionState::Readonly => "readonly",
        };
        Ok(json!({
            "state": state,
            "controlType": metadata.control_type,
            "fieldType": metadata.field_type,
            "enumOptions": metadata.enum_options,
            "nullable": metadata.nullable,
            "inherited": state == "inherited",
            "overridden": state == "overridden",
            "value": projection.value,
            "inheritedFrom": projection.inherited_from,
            "at": {
                "readOrigin": encode_origin(&projection.at.read_origin),
                "writeTarget": encode_target(&projection.at.write_target),
                "scope": projection.at.scope,
                "spanId": projection.at.span_id,
            },
        })
        .to_string())
    }

    /// Set one cell value from a JSON token, overriding inheritance.
    pub fn edit(
        &mut self,
        card_id: String,
        block_id: String,
        field_key: String,
        json_value: String,
    ) -> Result<String, String> {
        self.apply_commands(&[GridCommand::Edit { card_id, block_id, field_key, json_value }])
    }

    /// Reset one cell back to its inherited blueprint value.
    pub fn reset(&mut self, card_id: String, block_id: String, field_key: String) -> Result<String, String> {
        self.apply_commands(&[GridCommand::Reset { card_id, block_id, field_key }])
    }

    /// Append a new card instance with a generated id.
    pub fn add_instance(&mut self, name: String) -> Result<String, String> {
        self.apply_commands(&[GridCommand::AddInstance { name }])
    }

    /// Append a new card instance with a caller-chosen id.
    pub fn add_with_id(&mut self, card_id: String, name: String) -> Result<String, String> {
        self.apply_commands(&[GridCommand::AddWithId { card_id, name }])
    }

    /// Rename one card instance.
    pub fn rename_instance(&mut self, card_id: String, name: String) -> Result<String, String> {
        self.apply_commands(&[GridCommand::RenameInstance { card_id, name }])
    }

    /// Rename one blueprint block.
    pub fn rename_block(&mut self, block_id: String, name: String) -> Result<String, String> {
        self.apply_commands(&[GridCommand::RenameBlock { block_id, name }])
    }

    /// Merge the supplied field schema into this block as a single undoable edit.
    pub fn set_additional_field_definition(
        &mut self, block_id: String, field_key: String, definition_json: String,
    ) -> Result<String, String> {
        self.apply_commands(&[GridCommand::SetAdditionalFieldDefinition { block_id, field_key, definition_json }])
    }

    /// Set the parent cards of one combination instance from a JSON array.
    pub fn set_combination(&mut self, card_id: String, parents_json: String) -> Result<String, String> {
        let parent_ids: Vec<String> = decode(parents_json)?;
        self.apply_commands(&[GridCommand::SetCombination { card_id, parent_ids }])
    }

    /// Create the Cartesian product of combination columns from JSON.
    pub fn create_combinations(&mut self, columns_json: String, exclude_parts: bool) -> Result<String, String> {
        let parts: Vec<Vec<CombinationPart>> = decode(columns_json)?;
        let columns: Vec<Vec<CombinationCard>> = parts
            .into_iter()
            .map(|column| column.into_iter().map(|part| CombinationCard { id: part.id, name: part.name }).collect())
            .collect();
        let base = self.session()?.revision();
        let created =
            self.session_mut()?.create_combinations(base, &columns, exclude_parts).map_err(|error| oc_string(&error))?;
        let rev = self.session()?.revision();
        self.rebuild()?;
        Ok(json!({"rev": rev.0.to_string(), "created": created}).to_string())
    }

    /// Acquire the single editor lease for one cell.
    pub fn acquire_editor(&mut self, card_id: String, block_id: String, field_key: String) -> Result<String, String> {
        let lease = self.model_mut()?.acquire_editor(&card_id, &block_id, &field_key);
        Ok(encode_lease(Some(&lease)).to_string())
    }

    /// The active editor lease, or null when no editor is active.
    pub fn active_editor(&self) -> String {
        let lease = self.model().ok().and_then(|model| model.active_editor());
        encode_lease(lease).to_string()
    }

    /// Release the active editor lease when it still matches.
    pub fn release_editor(&mut self, lease_json: String) -> Result<bool, String> {
        let lease: EditorLease = decode::<LeasePayload>(lease_json)?.into_lease();
        Ok(self.model_mut()?.release_editor(&lease))
    }

    /// Commit the active editor lease with a JSON token value.
    pub fn commit_editor(&mut self, lease_json: String, json_value: String) -> Result<String, String> {
        let lease: EditorLease = decode::<LeasePayload>(lease_json)?.into_lease();
        let base = self.session()?.revision();
        let changes = match (&mut self.model, &mut self.session) {
            (Some(model), Some(session)) => {
                model.commit_editor(&lease, session, base, json_value).map_err(|error| oc_string(&error))?
            }
            _ => return Err("grid busy".to_string()),
        };
        let rev = self.session()?.revision();
        self.rebuild()?;
        Ok(json!({"rev": rev.0.to_string(), "changes": encode_changes(&changes)}).to_string())
    }

    /// Current document revision as a decimal string, or -1 when busy.
    pub fn revision(&self) -> String {
        match self.session() {
            Ok(session) => session.revision().0.to_string(),
            Err(_) => "-1".to_string(),
        }
    }

    /// Whether the session differs from its saved snapshot.
    pub fn is_dirty(&self) -> bool {
        match self.session() {
            Ok(session) => session.is_dirty(),
            Err(_) => false,
        }
    }

    /// Export the card workbook to a native file path off the async runtime.
    pub async fn export_card_workbook(this: Instance<Self>, path: String) -> Result<String, String> {
        let pair = this.with(|handle| (handle.session.clone(), handle.model.clone()));
        let (Some(session), Some(model)) = pair else {
            return Err("grid busy".to_string());
        };
        let display_path = path.clone();
        let length = tokio::task::spawn_blocking(move || -> Result<usize, String> {
            let index = CardIndex::new(&session).map_err(|error| oc_string(&error))?;
            let input = index.workbook(&model).map_err(|error| oc_string(&error))?;
            let bytes = write_card_workbook(&input).map_err(|error| oc_string(&error))?;
            let len = bytes.len();
            std::fs::write(&path, bytes).map_err(|error| error.to_string())?;
            Ok(len)
        })
        .await
        .map_err(|error| format!("grid task failed: {error}"))??;
        Ok(json!({"path": display_path, "bytes": length}).to_string())
    }

    /// Import a card workbook, apply it as one batch, and rebuild the model.
    pub async fn import_card_workbook(this: Instance<Self>, path: String) -> Result<String, String> {
        let taken = this.with_mut(|handle| (handle.session.take(), handle.model.take()));
        let (mut session, model) = match taken {
            (Some(session), Some(model)) => (session, model),
            (session, model) => {
                this.with_mut(move |handle| {
                    if handle.session.is_none() {
                        handle.session = session;
                    }
                    if handle.model.is_none() {
                        handle.model = model;
                    }
                });
                return Err("grid busy".to_string());
            }
        };
        let outcome = tokio::task::spawn_blocking(move || {
            let base = session.revision();
            let result = (|| -> Result<_, String> {
                let bytes = std::fs::read(&path).map_err(|error| error.to_string())?;
                session.import_card_data_report(base, &model, &bytes).map_err(|error| oc_string(&error))
            })();
            let rev = session.revision().0;
            (session, model, rev, result)
        })
        .await
        .map_err(|error| format!("grid task failed: {error}"))?;
        let (session, model, rev, result) = outcome;
        this.with_mut(move |handle| {
            handle.session = Some(session);
            handle.model = Some(model);
        });
        let (changes, report) = result?;
        this.with_mut(|handle| handle.rebuild())?;
        let new_cards: Vec<_> = report.new_instances.iter().map(|(id, name)| json!({"id":id, "name":name})).collect();
        let renames: Vec<_> = report.block_renames.iter().map(|r| json!({
            "blockId":r.block_id, "previousName":r.previous_name, "nextName":r.next_name
        })).collect();
        Ok(json!({"rev": rev.to_string(), "changes": encode_changes(&changes),
            "addedCards":new_cards.len(), "renamedBlocks":renames.len(),
            "newInstances":new_cards, "blockRenames":renames,
            "updatedCells":report.updated_cells, "warnings":report.warnings}).to_string())
    }

    /// Export the locale dictionary workbook to a native file path.
    pub async fn export_dictionary_workbook(
        this: Instance<Self>,
        path: String,
        key_label: String,
        base_label: String,
    ) -> Result<String, String> {
        if key_label.is_empty() || base_label.is_empty() {
            return Err("dictionary labels must not be empty".to_string());
        }
        let session = match this.with(|handle| handle.session.clone()) {
            Some(session) => session,
            None => return Err("grid busy".to_string()),
        };
        let labels = ProjectDictionaryWorkbookLabels { key: key_label, base: base_label };
        let display_path = path.clone();
        let length = tokio::task::spawn_blocking(move || -> Result<usize, String> {
            let bytes = session.export_dictionary(&labels).map_err(|error| oc_string(&error))?;
            let len = bytes.len();
            std::fs::write(&path, bytes).map_err(|error| error.to_string())?;
            Ok(len)
        })
        .await
        .map_err(|error| format!("grid task failed: {error}"))??;
        Ok(json!({"path": display_path, "bytes": length}).to_string())
    }

    /// Import a dictionary workbook into the locale session.
    pub async fn import_dictionary_workbook(this: Instance<Self>, path: String) -> Result<String, String> {
        let mut session = match this.with_mut(|handle| handle.session.take()) {
            Some(session) => session,
            None => return Err("grid busy".to_string()),
        };
        let outcome = tokio::task::spawn_blocking(move || {
            let base = session.revision();
            let result = match std::fs::read(&path) {
                Ok(bytes) => session.import_dictionary(base, &bytes).map_err(|error| oc_string(&error)),
                Err(error) => Err(error.to_string()),
            };
            let rev = session.revision().0;
            (session, rev, result)
        })
        .await
        .map_err(|error| format!("grid task failed: {error}"))?;
        let (session, rev, result) = outcome;
        this.with_mut(move |handle| handle.session = Some(session));
        let imported = result?;
        Ok(json!({
            "rev": rev.to_string(),
            "addedRecords": imported.added_records,
            "addedLanguages": imported.added_languages,
            "updatedCells": imported.updated_cells,
        })
        .to_string())
    }
}

#[cfg(test)]
mod tests;

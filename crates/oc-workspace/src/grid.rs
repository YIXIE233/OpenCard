mod combinations;
mod commands;
pub use combinations::{CombinationCard, MAX_COMBINATIONS};
mod data;
mod dictionary;
mod instances;
pub use instances::InstanceEdit;
pub use card_workbook::BLUEPRINT_CARD_ID;
pub use data::CardIndex;
use oc_domain::OcError;
use oc_domain::card::ReadAt;
use oc_host::xlsx::{
    card_workbook::{self, CardDataWorkbookExportInput, CardDataWorkbookImportResult},
    dictionary_workbook::{
        self, ProjectDictionary, ProjectDictionaryWorkbookImportResult,
        ProjectDictionaryWorkbookLabels,
    },
};
use std::collections::BTreeMap;

pub const FACE_HEADER_HEIGHT: f64 = 36.0;
pub const BLOCK_HEADER_HEIGHT: f64 = 28.0;
pub const FIELD_ROW_HEIGHT: f64 = 24.0;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum GridRowKind {
    FaceHeader {
        face_id: String,
    },
    BlockHeader {
        face_id: String,
        block_id: String,
    },
    Field {
        face_id: String,
        block_id: String,
        field_key: String,
        multiline: bool,
    },
}

#[derive(Clone, Debug, PartialEq)]
pub struct GridColumn {
    pub card_id: String,
    pub width: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct GridRow {
    pub kind: GridRowKind,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GridCellPosition {
    pub row: usize,
    pub column: usize,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CellProjectionState {
    Inherited,
    Overridden,
    Readonly,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CellProjection {
    pub state: CellProjectionState,
    pub at: ReadAt,
    pub value: serde_json::Value,
    pub inherited_from: Option<String>,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct WorkbookReport {
    pub new_instances: Vec<(String, String)>,
    pub block_renames: Vec<card_workbook::CardBlockRename>,
    pub updated_cells: usize,
    pub warnings: Vec<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct CellMetadata {
    pub control_type: String,
    pub field_type: String,
    pub enum_options: Vec<String>,
    pub nullable: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum GridCommand {
    SetWorkbookInstances(Vec<String>),
    SetAdditionalFieldDefinition {
        block_id: String,
        field_key: String,
        definition_json: String,
    },
    Edit {
        card_id: String,
        block_id: String,
        field_key: String,
        json_value: String,
    },
    Reset {
        card_id: String,
        block_id: String,
        field_key: String,
    },
    AddInstance {
        name: String,
    },
    AddWithId {
        card_id: String,
        name: String,
    },
    RenameBlock {
        block_id: String,
        name: String,
    },
    ToggleVisibility { block_id: String },
    TogglePackage { block_id: String },
    RenameInstance {
        card_id: String,
        name: String,
    },
    SetCombination {
        card_id: String,
        parent_ids: Vec<String>,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EditorLease {
    pub card_id: String,
    pub block_id: String,
    pub field_key: String,
    pub generation: u64,
}

#[derive(Clone, Debug, Default)]
pub struct TransposedGridModel {
    rows: Vec<GridRow>,
    columns: Vec<GridColumn>,
    row_prefix: Vec<f64>,
    column_prefix: Vec<f64>,
    focused_multiline: Option<usize>,
    focused_delta: f64,
    lease: Option<EditorLease>,
    next_generation: u64,
    row_lookup: BTreeMap<(String, String), usize>,
    column_lookup: BTreeMap<String, usize>,
}

impl TransposedGridModel {
    pub fn new(rows: Vec<GridRow>, columns: Vec<GridColumn>) -> Self {
        let mut model = Self {
            rows,
            columns,
            next_generation: 1,
            ..Self::default()
        };
        model.rebuild_prefix();
        model
    }

    pub fn rows(&self) -> &[GridRow] {
        &self.rows
    }
    pub fn columns(&self) -> &[GridColumn] {
        &self.columns
    }

    pub fn round_columns(&mut self, dpr: f64) {
        if !dpr.is_finite() || dpr <= 0. {
            return;
        }
        let mut sum = 0.;
        for (i, c) in self.columns.iter().enumerate() {
            sum += c.width;
            self.column_prefix[i + 1] = (sum * dpr).round() / dpr;
        }
    }
    fn y(&self, index: usize) -> f64 {
        self.row_prefix[index]
            + if self.focused_multiline.is_some_and(|r| r < index) {
                self.focused_delta
            } else {
                0.
            }
    }

    pub fn set_focused_multiline(&mut self, row: Option<usize>, extra_height: f64) {
        self.focused_multiline = row.filter(|index| {
            self.rows.get(*index).is_some_and(|item| {
                matches!(
                    &item.kind,
                    GridRowKind::Field {
                        multiline: true,
                        ..
                    }
                )
            })
        });
        self.focused_delta = extra_height.max(0.0);
    }

    pub fn reveal_cell(
        &self,
        card_id: &str,
        block_id: &str,
        field_key: &str,
    ) -> Option<GridCellPosition> {
        let row = *self
            .row_lookup
            .get(&(block_id.to_owned(), field_key.to_owned()))?;
        let column = *self.column_lookup.get(card_id)?;
        let y = self.y(row);
        let x = self.column_prefix.get(column).copied()?;
        let height = self.y(row + 1) - y;
        let width = self.column_prefix.get(column + 1)? - x;
        // Prefix arrays are the canonical geometry used by both lookup and painting.
        Some(GridCellPosition {
            row,
            column,
            x,
            y,
            width,
            height,
        })
    }

    pub fn row_at(&self, y: f64) -> Option<usize> {
        let Some(row) = self.focused_multiline else {
            return locate_prefix(&self.row_prefix, y);
        };
        if y < self.row_prefix[row + 1] {
            locate_prefix(&self.row_prefix, y)
        } else if y < self.y(row + 1) {
            Some(row)
        } else {
            locate_prefix(&self.row_prefix, y - self.focused_delta)
        }
    }
    pub fn column_at(&self, x: f64) -> Option<usize> {
        locate_prefix(&self.column_prefix, x)
    }

    pub fn acquire_editor(
        &mut self,
        card_id: &str,
        block_id: &str,
        field_key: &str,
    ) -> EditorLease {
        let lease = EditorLease {
            card_id: card_id.into(),
            block_id: block_id.into(),
            field_key: field_key.into(),
            generation: self.next_generation,
        };
        self.next_generation += 1;
        self.lease = Some(lease.clone());
        lease
    }

    pub fn release_editor(&mut self, lease: &EditorLease) -> bool {
        if self.lease.as_ref() != Some(lease) {
            return false;
        }
        self.lease = None;
        true
    }

    pub fn active_editor(&self) -> Option<&EditorLease> {
        self.lease.as_ref()
    }

    /// A delayed IME callback from a recycled cell must not write to either
    /// its old cell or the new occupant.
    pub fn commit_editor(
        &mut self,
        lease: &EditorLease,
        session: &mut crate::Session,
        base: oc_domain::DocRev,
        json_value: String,
    ) -> Result<Vec<crate::ReadDependency>, OcError> {
        if self.active_editor() != Some(lease) {
            return Err(data::err("stale editor lease"));
        }
        let changes = session.grid_batch(
            base,
            &[GridCommand::Edit {
                card_id: lease.card_id.clone(),
                block_id: lease.block_id.clone(),
                field_key: lease.field_key.clone(),
                json_value,
            }],
        )?;
        self.release_editor(lease);
        Ok(changes)
    }

    fn rebuild_prefix(&mut self) {
        self.row_lookup = index_rows(&self.rows);
        self.column_lookup = self
            .columns
            .iter()
            .enumerate()
            .map(|(index, column)| (column.card_id.clone(), index))
            .collect();
        self.row_prefix.clear();
        self.row_prefix.push(0.0);
        for row in &self.rows {
            self.row_prefix
                .push(self.row_prefix.last().copied().unwrap_or(0.0) + row.height);
        }
        self.column_prefix.clear();
        self.column_prefix.push(0.0);
        for column in &self.columns {
            self.column_prefix
                .push(self.column_prefix.last().copied().unwrap_or(0.0) + column.width);
        }
    }
}

fn locate_prefix(prefix: &[f64], value: f64) -> Option<usize> {
    if !value.is_finite() || value < 0.0 || prefix.len() < 2 || value >= *prefix.last()? {
        return None;
    }
    Some(
        prefix
            .partition_point(|edge| *edge <= value)
            .saturating_sub(1),
    )
}

pub fn export_card_workbook(input: &CardDataWorkbookExportInput) -> Result<Vec<u8>, OcError> {
    card_workbook::export_card_data_workbook(input)
}

pub fn import_card_workbook(
    bytes: &[u8],
    document_id: &str,
    current_instance_ids: &[String],
    face_groups: &[oc_host::xlsx::card_workbook::CardDataFaceGroup],
) -> Result<CardDataWorkbookImportResult, OcError> {
    card_workbook::import_card_data_workbook(bytes, document_id, current_instance_ids, face_groups)
}

pub fn export_dictionary_workbook(
    dictionary: &ProjectDictionary,
    labels: &ProjectDictionaryWorkbookLabels,
) -> Result<Vec<u8>, OcError> {
    dictionary_workbook::export_project_dictionary_workbook(dictionary, labels)
}

pub fn import_dictionary_workbook(
    bytes: &[u8],
    current: &ProjectDictionary,
) -> Result<ProjectDictionaryWorkbookImportResult, OcError> {
    dictionary_workbook::import_project_dictionary_workbook(bytes, current)
}

pub fn index_rows(rows: &[GridRow]) -> BTreeMap<(String, String), usize> {
    rows.iter()
        .enumerate()
        .filter_map(|(index, row)| match &row.kind {
            GridRowKind::Field {
                block_id,
                field_key,
                ..
            } => Some(((block_id.clone(), field_key.clone()), index)),
            _ => None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_host::xlsx::dictionary_workbook::ProjectDictionaryWorkbookLabels;

    #[test]
    fn reveal_geometry_and_editor_lease_are_stable() {
        let rows = vec![
            GridRow {
                kind: GridRowKind::FaceHeader {
                    face_id: "front".into(),
                },
                height: FACE_HEADER_HEIGHT,
            },
            GridRow {
                kind: GridRowKind::BlockHeader {
                    face_id: "front".into(),
                    block_id: "b".into(),
                },
                height: BLOCK_HEADER_HEIGHT,
            },
            GridRow {
                kind: GridRowKind::Field {
                    face_id: "front".into(),
                    block_id: "b".into(),
                    field_key: "content".into(),
                    multiline: true,
                },
                height: FIELD_ROW_HEIGHT,
            },
        ];
        let mut grid = TransposedGridModel::new(
            rows,
            vec![
                GridColumn {
                    card_id: "blueprint".into(),
                    width: 200.0,
                },
                GridColumn {
                    card_id: "card-1".into(),
                    width: 160.0,
                },
            ],
        );
        grid.set_focused_multiline(Some(2), 36.0);
        let cell = grid.reveal_cell("card-1", "b", "content").unwrap();
        assert_eq!(
            (cell.row, cell.column, cell.x, cell.y, cell.height),
            (2, 1, 200.0, 64.0, 60.0)
        );
        assert_eq!(grid.row_at(80.0), Some(2));
        let first = grid.acquire_editor("card-1", "b", "content");
        let second = grid.acquire_editor("blueprint", "b", "content");
        assert!(!grid.release_editor(&first));
        assert!(grid.release_editor(&second));
    }

    #[test]
    fn twenty_thousand_cells_round_at_prefix_and_expand_in_place() {
        let rows = (0..200)
            .map(|i| GridRow {
                kind: GridRowKind::Field {
                    face_id: "front".into(),
                    block_id: "b".into(),
                    field_key: i.to_string(),
                    multiline: true,
                },
                height: 24.,
            })
            .collect();
        let cols = (0..100)
            .map(|i| GridColumn {
                card_id: i.to_string(),
                width: 80.25,
            })
            .collect();
        let mut grid = TransposedGridModel::new(rows, cols);
        grid.round_columns(1.25);
        grid.set_focused_multiline(Some(40), 31.);
        assert_eq!(grid.row_at(41. * 24. + 30.), Some(40));
        assert_eq!(grid.row_at(41. * 24. + 31.), Some(41));
        let pos = grid.reveal_cell("99", "b", "199").unwrap();
        assert_eq!(pos.y, 199. * 24. + 31.);
        assert_eq!(pos.x, (99f64 * 80.25 * 1.25).round() / 1.25);
        assert_eq!(grid.column_at(pos.x), Some(99));
        assert_eq!(grid.row_at(pos.y), Some(199));
    }

    #[test]
    fn dictionary_xlsx_bridge_roundtrips_workbook() {
        let dictionary = ProjectDictionary {
            active: Some("en".into()),
            base: [("hello".into(), "Hello".into())].into(),
            languages: [("en".into(), [("hello".into(), "Hi".into())].into())].into(),
        };
        let bytes = export_dictionary_workbook(
            &dictionary,
            &ProjectDictionaryWorkbookLabels {
                key: "Key".into(),
                base: "Base".into(),
            },
        )
        .unwrap();
        let imported = import_dictionary_workbook(&bytes, &dictionary).unwrap();
        assert_eq!(imported.dictionary.base, dictionary.base);
        assert_eq!(imported.dictionary.languages, dictionary.languages);
    }
}

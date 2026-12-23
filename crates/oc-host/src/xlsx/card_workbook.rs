//! Port of cardDataWorkbook.ts (+ cardDataWorkbookGuide.ts): Card Data
//! workbook export/import. Hidden row 1 and columns A-B carry identity
//! data; only cells inherited directly from the blueprint become formulas.

#![allow(unused_imports)]

use super::{
    a1_address, col_name, error, formulas, normalize_formula, open, validate_metadata,
    write_metadata, xlsx_error,
};
use calamine::{Data, Reader};
use oc_domain::OcError;
use rust_xlsxwriter::{
    CalculationMode, ConditionalFormatFormula, DataValidation, DataValidationErrorStyle, Format,
    FormatAlign, FormatBorder, FormatPattern, Formula, ProtectionOptions,
};
use std::collections::{HashMap, HashSet};

pub const BLUEPRINT_CARD_ID: &str = "__blueprint__";
const WORKSHEET_NAME: &str = "Card Data";
const FORMAT_NAME: &str = "opencard-data-table";
const FIRST_DATA_COL: u32 = 5; // 0-based column F
const FIRST_DATA_ROW: u32 = 2; // 0-based row 3
const SHEET_LAST_ROW: u32 = 1_048_575;
const MIN_WIDTH: f64 = 10.0;
const MAX_WIDTH: f64 = 42.0;
const MIN_TYPING_WIDTH: f64 = 24.0;
const FALLBACK_ACCENT: &str = "#9045F9";
const FALLBACK_ACCENT_TEXT: &str = "#F5F2FF";
const FALLBACK_FONT_NAME: &str = "Microsoft YaHei UI";
const TEXT_COLOR: &str = "23232B";
const MUTED_TEXT_COLOR: &str = "71717A";

pub type CardStoredValue = serde_json::Value;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CardColumnKind {
    #[default]
    Blueprint,
    Instance,
}

#[derive(Clone, Debug, Default)]
pub struct CardDataColumn {
    pub key: String,
    pub kind: CardColumnKind,
    pub title: String,
}

#[derive(Clone, Debug, Default)]
pub struct CardDataCell {
    pub card_id: String,
    pub value: CardStoredValue,
    pub inherited: bool,
    pub overridden: bool,
    pub inherited_from: Option<String>,
}

#[derive(Clone, Debug, Default)]
pub struct CardFieldDefinition {
    pub field_type: String,
    pub options: Vec<String>,
}

#[derive(Clone, Debug, Default)]
pub struct CardDataField {
    pub key: String,
    pub title: String,
    pub definition: CardFieldDefinition,
    pub cells: Vec<CardDataCell>,
}

#[derive(Clone, Debug, Default)]
pub struct CardDataBlock {
    pub key: String,
    pub title: String,
    pub fields: Vec<CardDataField>,
}

#[derive(Clone, Debug, Default)]
pub struct CardDataFaceGroup {
    pub key: String,
    pub title: String,
    pub blocks: Vec<CardDataBlock>,
}

#[derive(Clone, Debug, Default)]
pub struct CardWorkbookLabels {
    pub face: String,
    pub block: String,
    pub field: String,
}

/// Resolved host theme values; invalid pieces fall back to TS defaults
/// (the TS original read CSS custom properties in the browser).
#[derive(Clone, Debug, Default)]
pub struct CardWorkbookTheme {
    pub accent: String,
    pub accent_text: String,
    pub font_name: String,
}

#[derive(Clone, Debug, Default)]
pub struct CardDataWorkbookExportInput {
    pub document_id: String,
    pub columns: Vec<CardDataColumn>,
    pub face_groups: Vec<CardDataFaceGroup>,
    pub export_instance_ids: Vec<String>,
    pub labels: CardWorkbookLabels,
    pub theme: CardWorkbookTheme,
}

#[derive(Clone, Debug, PartialEq)]
pub struct CardDataWorkbookUpdate {
    pub card_id: String,
    pub block_id: String,
    pub field_key: String,
    pub value: Option<CardStoredValue>,
    pub reset: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CardBlockRename {
    pub block_id: String,
    pub previous_name: String,
    pub next_name: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct CardInstanceRecord {
    pub id: String,
    pub name: String,
    pub amount: String,
    pub data: CardStoredValue,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct CardDataWorkbookImportResult {
    pub updates: Vec<CardDataWorkbookUpdate>,
    pub block_renames: Vec<CardBlockRename>,
    pub new_instances: Vec<CardInstanceRecord>,
    pub warnings: Vec<String>,
}

struct Palette {
    accent: String,
    accent_text: String,
    band_tint: String,
    hatch: String,
    font_name: String,
}

fn sanitize_color(value: &str, fallback: &str) -> String {
    let valid = value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|b| b.is_ascii_hexdigit());
    (if valid { value } else { fallback }).to_uppercase()
}

fn sanitize_font(value: &str) -> String {
    let family = value
        .split(',')
        .next()
        .unwrap_or("")
        .trim()
        .trim_matches(|c| c == '"' || c == '\'');
    if family.is_empty() {
        FALLBACK_FONT_NAME.to_string()
    } else {
        family.to_string()
    }
}

fn mix_with_white(color: &str, amount: f64) -> String {
    let channel = |o: usize| u32::from_str_radix(&color[o..o + 2], 16).unwrap_or(0);
    let mix = |c: u32| (c as f64 + (255.0 - c as f64) * amount).round() as u32;
    format!(
        "#{:02X}{:02X}{:02X}",
        mix(channel(1)),
        mix(channel(3)),
        mix(channel(5))
    )
}

fn create_palette(theme: &CardWorkbookTheme) -> Palette {
    let accent = sanitize_color(&theme.accent, FALLBACK_ACCENT);
    let rgb = |c: &str| c.trim_start_matches('#').to_uppercase();
    Palette {
        accent: rgb(&accent),
        accent_text: rgb(&sanitize_color(&theme.accent_text, FALLBACK_ACCENT_TEXT)),
        band_tint: rgb(&mix_with_white(&accent, 0.93)),
        hatch: rgb(&mix_with_white(&accent, 0.9)),
        font_name: sanitize_font(&theme.font_name),
    }
}

/// Hidden agent guide (cardDataWorkbookGuide.ts), written to A2.
fn agent_guide(letter: &str) -> String {
    format!(
        r"This is an OpenCard card data table that can be imported back into OpenCard.
Row 1 and columns A and B hold hidden identity data. Do not edit, move, add or remove them.
Column {} is the blueprint (__blueprint__).
Every column to its right is one card instance: row 1 holds the instance id and row 2 holds the instance name.
To change an existing instance, keep its id in row 1 and edit only the cells in that column.
To add a new instance, use an empty column to the right of the last instance column and leave its row 1 id empty.
A new instance needs a name in row 2. Then fill in its fields.
An instance cell that is empty, or contains =${}<row>, is not overridden: it inherits its value.
An instance can also inherit from other instances. Those cells hold plain values, and leaving them unchanged keeps them inherited.
No other formulas are supported. Array and object values are written as JSON strings.
A Block name appears only in the first row of its merged cell, and changing it renames the Block.
Do not add or remove data rows. Importing never deletes instances; deleting happens in OpenCard.",
        letter, letter
    )
}

fn encode_value(value: &CardStoredValue) -> String {
    match value {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Null => String::new(),
        other => serde_json::to_string(other).unwrap_or_default(),
    }
}

fn inherited_from_blueprint(cell: &CardDataCell) -> bool {
    cell.inherited && cell.inherited_from.as_deref().map_or(true, str::is_empty)
}

pub fn validation_values(definition: &CardFieldDefinition) -> Vec<String> {
    if definition.field_type == "boolean" {
        return vec!["true".into(), "false".into()];
    }
    if definition.field_type == "string" {
        return definition.options.clone();
    }
    let values: &[&str] = match definition.field_type.trim_end_matches("[]") {
        "anchorPosition" => &["lt", "ct", "rt", "lc", "cc", "rc", "lb", "cb", "rb"],
        "alignPosition" => &["start", "center", "end", "justify"],
        "verticalAlignPosition" => &["top", "center", "bottom"],
        "flowDirection" => &["lr", "rl", "tb", "bt"],
        _ => &[],
    };
    values.iter().map(|s| s.to_string()).collect()
}

fn display_width(text: &str) -> usize {
    text.chars()
        .map(|c| {
            let wide = matches!(c, '\u{1100}'..='\u{115f}' | '\u{2e80}'..='\u{a4cf}' | '\u{ac00}'..='\u{d7a3}'
                | '\u{f900}'..='\u{faff}' | '\u{fe30}'..='\u{fe4f}' | '\u{ff00}'..='\u{ff60}' | '\u{ffe6}');
            if wide { 2 } else { 1 }
        })
        .sum()
}

fn header_format(palette: &Palette, unlocked: bool) -> Format {
    let mut format = Format::new()
        .set_font_name(palette.font_name.clone())
        .set_font_size(11.0)
        .set_bold()
        .set_font_color(palette.accent_text.as_str())
        .set_pattern(FormatPattern::Solid)
        .set_background_color(palette.accent.as_str())
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter);
    if unlocked {
        format = format.set_unlocked();
    }
    format
}

fn body_format(palette: &Palette, fill: &str, identity: bool, numeric: bool) -> Format {
    let mut format = Format::new()
        .set_font_name(palette.font_name.clone())
        .set_font_size(11.0)
        .set_font_color(if identity {
            MUTED_TEXT_COLOR
        } else {
            TEXT_COLOR
        })
        .set_pattern(FormatPattern::Solid)
        .set_background_color(fill)
        .set_border(FormatBorder::Thin)
        .set_border_color(palette.accent.as_str())
        .set_align(FormatAlign::VerticalCenter);
    if identity {
        format = format.set_align(FormatAlign::Center);
    } else {
        format = format.set_unlocked();
        if numeric {
            format = format.set_align(FormatAlign::Right);
        }
    }
    format
}

fn add_validation(
    sheet: &mut rust_xlsxwriter::Worksheet,
    row: u32,
    col: u32,
    def: &CardFieldDefinition,
) -> Result<(), OcError> {
    let values = validation_values(def);
    if values.is_empty() {
        return Ok(());
    }
    let validation = DataValidation::new()
        .allow_list_strings(&values)
        .map_err(xlsx_error)?
        .set_error_style(DataValidationErrorStyle::Information);
    sheet
        .add_data_validation(row, col as u16, row, col as u16, &validation)
        .map_err(xlsx_error)?;
    Ok(())
}

struct Bound {
    key: String,
    start: u32,
    end: u32,
    title: String,
    fill: String,
}

/// Extends the current consecutive run, or starts a new one. Returns true
/// when this row starts a run (the title goes here, later rows stay blank).
fn extend_bound(bounds: &mut Vec<Bound>, key: &str, row: u32, title: &str, fill: &str) -> bool {
    match bounds.last_mut() {
        Some(b) if b.key == key => {
            b.end = row;
            false
        }
        _ => {
            bounds.push(Bound {
                key: key.into(),
                start: row,
                end: row,
                title: title.into(),
                fill: fill.into(),
            });
            true
        }
    }
}

pub fn export_card_data_workbook(input: &CardDataWorkbookExportInput) -> Result<Vec<u8>, OcError> {
    let palette = create_palette(&input.theme);
    let band = |index: usize| {
        if index % 2 == 0 {
            palette.band_tint.clone()
        } else {
            "FFFFFF".into()
        }
    };
    let fitted = |raw: usize| (raw as f64 + 2.0).clamp(MIN_WIDTH, MAX_WIDTH);
    let included: Vec<&CardDataColumn> = input
        .columns
        .iter()
        .filter(|c| {
            c.kind == CardColumnKind::Blueprint || input.export_instance_ids.contains(&c.key)
        })
        .collect();
    let new_col = FIRST_DATA_COL + included.len() as u32;
    let mut workbook = rust_xlsxwriter::Workbook::new();
    workbook.set_calculation_mode(CalculationMode::Automatic);
    {
        let sheet = workbook.add_worksheet();
        sheet.set_name(WORKSHEET_NAME).map_err(xlsx_error)?;
        sheet.set_tab_color(palette.accent.as_str());
        sheet.set_screen_gridlines(false);
        sheet
            .set_freeze_panes(2, FIRST_DATA_COL as u16)
            .map_err(xlsx_error)?;
        sheet.set_row_hidden(0).map_err(xlsx_error)?;
        sheet.set_row_height(1, 26.0).map_err(xlsx_error)?;
        for col in [0u16, 1] {
            sheet.set_column_width(col, 2.0).map_err(xlsx_error)?;
            sheet.set_column_hidden(col).map_err(xlsx_error)?;
        }
        for (i, name) in ["blockId", "fieldKey", "face", "blockName", "fieldName"]
            .iter()
            .enumerate()
        {
            sheet.write_string(0, i as u16, *name).map_err(xlsx_error)?;
        }
        for (i, column) in included.iter().enumerate() {
            let col = (FIRST_DATA_COL + i as u32) as u16;
            sheet
                .write_string(0, col, column.key.as_str())
                .map_err(xlsx_error)?;
        }
        let mut widths = vec![0usize; (new_col + 1) as usize];
        let locked = header_format(&palette, false);
        let guide = agent_guide(&col_name(FIRST_DATA_COL));
        sheet
            .write_string_with_format(1, 0, guide.as_str(), &locked)
            .map_err(xlsx_error)?;
        sheet.write_blank(1, 1, &locked).map_err(xlsx_error)?;
        for (col, label) in [
            (2u32, &input.labels.face),
            (3, &input.labels.block),
            (4, &input.labels.field),
        ] {
            sheet
                .write_string_with_format(1, col as u16, label.as_str(), &locked)
                .map_err(xlsx_error)?;
            widths[col as usize] = widths[col as usize].max(display_width(label));
        }
        for (i, column) in included.iter().enumerate() {
            let col = FIRST_DATA_COL + i as u32;
            let format = header_format(&palette, column.kind == CardColumnKind::Instance);
            sheet
                .write_string_with_format(1, col as u16, column.title.as_str(), &format)
                .map_err(xlsx_error)?;
            widths[col as usize] = widths[col as usize].max(display_width(&column.title));
        }
        sheet
            .write_blank(1, new_col as u16, &header_format(&palette, true))
            .map_err(xlsx_error)?;
        let blueprint_letter = col_name(FIRST_DATA_COL);
        let (mut face_bounds, mut block_bounds) = (Vec::new(), Vec::new());
        let (mut row, mut last_row, mut block_index) = (FIRST_DATA_ROW, FIRST_DATA_ROW - 1, 0usize);
        for (face_index, face) in input.face_groups.iter().enumerate() {
            for block in &face.blocks {
                for field in &block.fields {
                    let face_fill = band(face_index);
                    let block_fill = band(block_index);
                    let row_fill = band((row - FIRST_DATA_ROW) as usize);
                    let identity = body_format(&palette, &row_fill, true, false);
                    sheet
                        .write_string_with_format(row, 0, block.key.clone(), &identity)
                        .map_err(xlsx_error)?;
                    sheet
                        .write_string_with_format(row, 1, field.key.clone(), &identity)
                        .map_err(xlsx_error)?;
                    let face_key = face_index.to_string();
                    let face_start =
                        extend_bound(&mut face_bounds, &face_key, row, &face.title, &face_fill);
                    let face_format = body_format(&palette, &face_fill, true, false);
                    if face_start {
                        sheet
                            .write_string_with_format(row, 2, face.title.clone(), &face_format)
                            .map_err(xlsx_error)?;
                        widths[2] = widths[2].max(display_width(&face.title));
                    } else {
                        sheet
                            .write_blank(row, 2, &face_format)
                            .map_err(xlsx_error)?;
                    }
                    let block_start = extend_bound(
                        &mut block_bounds,
                        &block.key,
                        row,
                        &block.title,
                        &block_fill,
                    );
                    let block_format = body_format(&palette, &block_fill, true, false);
                    if block_start {
                        sheet
                            .write_string_with_format(row, 3, block.title.clone(), &block_format)
                            .map_err(xlsx_error)?;
                        widths[3] = widths[3].max(display_width(&block.title));
                    } else {
                        sheet
                            .write_blank(row, 3, &block_format)
                            .map_err(xlsx_error)?;
                    }
                    sheet
                        .write_string_with_format(row, 4, field.title.clone(), &identity)
                        .map_err(xlsx_error)?;
                    widths[4] = widths[4].max(display_width(&field.title));
                    let data_format = body_format(
                        &palette,
                        &row_fill,
                        false,
                        field.definition.field_type == "number",
                    );
                    for (i, column) in included.iter().enumerate() {
                        let col = FIRST_DATA_COL + i as u32;
                        match field.cells.iter().find(|c| c.card_id == column.key) {
                            None => {
                                sheet
                                    .write_blank(row, col as u16, &data_format)
                                    .map_err(xlsx_error)?;
                            }
                            Some(cell) => {
                                let encoded = encode_value(&cell.value);
                                widths[col as usize] =
                                    widths[col as usize].max(display_width(&encoded));
                                if inherited_from_blueprint(cell) {
                                    let formula =
                                        Formula::new(format!("=${blueprint_letter}{}", row + 1))
                                            .set_result(encoded);
                                    sheet
                                        .write_formula_with_format(
                                            row,
                                            col as u16,
                                            formula,
                                            &data_format,
                                        )
                                        .map_err(xlsx_error)?;
                                } else if encoded.is_empty() {
                                    sheet
                                        .write_blank(row, col as u16, &data_format)
                                        .map_err(xlsx_error)?;
                                } else {
                                    sheet
                                        .write_string_with_format(
                                            row,
                                            col as u16,
                                            encoded.as_str(),
                                            &data_format,
                                        )
                                        .map_err(xlsx_error)?;
                                }
                                add_validation(sheet, row, col, &field.definition)?;
                            }
                        }
                    }
                    sheet
                        .write_blank(row, new_col as u16, &data_format)
                        .map_err(xlsx_error)?;
                    add_validation(sheet, row, new_col, &field.definition)?;
                    sheet.set_row_height(row, 20.0).map_err(xlsx_error)?;
                    last_row = row;
                    row += 1;
                }
                block_index += 1;
            }
        }
        let note_row = last_row + 2;
        sheet
            .set_row_height(last_row + 1, 8.0)
            .map_err(xlsx_error)?;
        let note_format = Format::new()
            .set_font_name(palette.font_name.clone())
            .set_font_size(10.0)
            .set_font_color(MUTED_TEXT_COLOR)
            .set_align(FormatAlign::VerticalCenter);
        sheet
            .write_string_with_format(note_row, 2, "OpenCard \u{9a71}\u{52a8}", &note_format)
            .map_err(xlsx_error)?;
        let hint = concat!(
            "\u{4f60}\u{53ef}\u{4ee5}\u{5411}\u{53f3}\u{62d3}\u{5c55}",
            "\u{66f4}\u{591a}\u{5217}\u{4ee5}\u{5728}\u{5bfc}",
            "\u{5165}\u{65f6}\u{521b}\u{5efa}\u{65b0}\u{5361}\u{724c}"
        );
        sheet
            .write_string_with_format(note_row, new_col as u16, hint, &note_format)
            .map_err(xlsx_error)?;
        let hatch = Format::new()
            .set_pattern(FormatPattern::LightUp)
            .set_background_color(palette.hatch.as_str());
        let rule = format!("=ROW()>{}", note_row + 1);
        let conditional = ConditionalFormatFormula::new()
            .set_rule(Formula::new(rule))
            .set_format(hatch);
        sheet
            .add_conditional_format(
                note_row + 1,
                0,
                SHEET_LAST_ROW,
                new_col as u16,
                &conditional,
            )
            .map_err(xlsx_error)?;
        for (bounds, col) in [(&face_bounds, 2u16), (&block_bounds, 3)] {
            for bound in bounds {
                if bound.end > bound.start {
                    let format = body_format(&palette, &bound.fill, true, false);
                    sheet
                        .merge_range(
                            bound.start,
                            col,
                            bound.end,
                            col,
                            bound.title.as_str(),
                            &format,
                        )
                        .map_err(xlsx_error)?;
                }
            }
        }
        for col in 2..new_col {
            sheet
                .set_column_width(col as u16, fitted(widths[col as usize]))
                .map_err(xlsx_error)?;
        }
        let mut new_width = MIN_TYPING_WIDTH;
        for (i, column) in included.iter().enumerate() {
            if column.kind == CardColumnKind::Instance {
                new_width = new_width.max(fitted(widths[(FIRST_DATA_COL + i as u32) as usize]));
            }
        }
        sheet
            .set_column_width(new_col as u16, new_width.min(MAX_WIDTH))
            .map_err(xlsx_error)?;
        sheet.protect_with_options(&ProtectionOptions {
            insert_columns: true,
            select_locked_cells: true,
            select_unlocked_cells: true,
            ..Default::default()
        });
    }
    write_metadata(&mut workbook, FORMAT_NAME, Some(&input.document_id)).map_err(xlsx_error)?;
    workbook.save_to_buffer().map_err(xlsx_error)
}

#[path = "card_import.rs"]
mod card_import;
pub use card_import::import_card_data_workbook;

#[cfg(test)]
#[path = "card_tests.rs"]
mod tests;

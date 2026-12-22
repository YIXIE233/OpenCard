//! Port of projectDictionaryWorkbook.ts: Dictionary sheet export/import
//! with non-destructive merge semantics (import never deletes records
//! or languages that are absent from the sheet).

use super::{
    OcError, a1_address, cell_string, error, normalize_formula, open, validate_metadata,
    write_metadata, xlsx_error,
};
use calamine::Reader;
use std::collections::{BTreeMap, HashSet};

const SHEET: &str = "Dictionary";
const FORMAT_NAME: &str = "opencard-dictionary";
const FIRST_DATA_ROW: u32 = 3;
const BASE_COLUMN: u32 = 2; // 1-based, column B

/// Lives in the hidden first row: users never see it, agents reading the
/// sheet do. Import ignores this cell.
const AGENT_GUIDE: &[&str] = &[
    "This is an OpenCard dictionary table that can be imported back into OpenCard.",
    "Row 1 is a hidden identity row and must not be edited.",
    "Column A holds the record keys, column B ($base) holds the base text, and every column to its right is one language.",
    "To change an existing record, edit its cells directly.",
    "A key is the identity of a record, so renaming a key adds a new record.",
    "To add a record, start a new row below the last one, write a new key in column A, then fill in the texts.",
    "A key may contain letters, digits, underscores, dots and hyphens, must not start with a digit, and must be unique ignoring case.",
    "To add a language, add a new column at the far right and write the language key (for example en_US or zh-CN) in row 2.",
    "A language cell that is empty, or contains =$B<row>, falls back to the base text.",
    "No other formulas are supported. Importing never deletes records or languages.",
];

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectDictionary {
    pub active: Option<String>,
    pub base: BTreeMap<String, String>,
    pub languages: BTreeMap<String, BTreeMap<String, String>>,
}

pub struct ProjectDictionaryWorkbookLabels {
    pub key: String,
    pub base: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProjectDictionaryWorkbookImportResult {
    pub dictionary: ProjectDictionary,
    pub added_records: Vec<String>,
    pub added_languages: Vec<String>,
    pub updated_cells: usize,
}

pub fn export_project_dictionary_workbook(
    dictionary: &ProjectDictionary,
    labels: &ProjectDictionaryWorkbookLabels,
) -> Result<Vec<u8>, OcError> {
    let mut workbook = rust_xlsxwriter::Workbook::new();
    let languages: Vec<&String> = dictionary.languages.keys().collect();
    {
        let sheet = workbook.add_worksheet();
        sheet.set_name(SHEET).map_err(xlsx_error)?;
        sheet.set_freeze_panes(2, 1).map_err(xlsx_error)?;
        sheet.set_column_width(0, 28.0).map_err(xlsx_error)?;
        sheet.set_column_width(1, 32.0).map_err(xlsx_error)?;
        sheet.set_row_hidden(0).map_err(xlsx_error)?;
        sheet
            .write_string(0, 0, AGENT_GUIDE.join("\n"))
            .map_err(xlsx_error)?;
        sheet.write_string(0, 1, "$base").map_err(xlsx_error)?;
        sheet.write_string(1, 0, &labels.key).map_err(xlsx_error)?;
        sheet.write_string(1, 1, &labels.base).map_err(xlsx_error)?;
        for (index, language) in languages.iter().enumerate() {
            let col = (BASE_COLUMN as usize + index) as u16;
            sheet.set_column_width(col, 32.0).map_err(xlsx_error)?;
            sheet
                .write_string(0, col, language.as_str())
                .map_err(xlsx_error)?;
            sheet
                .write_string(1, col, language.as_str())
                .map_err(xlsx_error)?;
        }
        for (index, (key, base)) in dictionary.base.iter().enumerate() {
            let row = FIRST_DATA_ROW - 1 + index as u32;
            let (r, c) = (row, 1u16);
            sheet.write_string(r, 0, key).map_err(xlsx_error)?;
            sheet.write_string(r, c, base).map_err(xlsx_error)?;
            for (lang_index, language) in languages.iter().enumerate() {
                let col = (BASE_COLUMN as usize + lang_index) as u16;
                let overrides = dictionary.languages.get(*language);
                match overrides.and_then(|values| values.get(key)) {
                    Some(value) => {
                        sheet.write_string(r, col, value).map_err(xlsx_error)?;
                    }
                    None => {
                        let formula = rust_xlsxwriter::Formula::new(format!("=$B{}", row + 1))
                            .set_result(base.as_str());
                        sheet.write_formula(r, col, formula).map_err(xlsx_error)?;
                    }
                };
            }
        }
    }
    write_metadata(&mut workbook, FORMAT_NAME, None).map_err(xlsx_error)?;
    workbook.save_to_buffer().map_err(xlsx_error)
}

pub fn import_project_dictionary_workbook(
    bytes: &[u8],
    current: &ProjectDictionary,
) -> Result<ProjectDictionaryWorkbookImportResult, OcError> {
    let mut book = open(bytes)?;
    validate_metadata(&mut book, FORMAT_NAME, None)?;
    let range = book
        .worksheet_range(SHEET)
        .map_err(|_| error(format!("Missing worksheet: {SHEET}")))?;
    let (start_row, start_col) = range.start().unwrap_or((0, 0));
    let (end_row, end_col) = (
        (start_row + range.height() as u32) as usize,
        (start_col + range.width() as u32) as usize,
    );
    let cell = |row: u32, col: u32| -> String {
        if row < start_row || col < start_col {
            return String::new();
        }
        range
            .get_value((row - start_row, col - start_col))
            .map(cell_string)
            .unwrap_or_default()
    };
    if cell(0, BASE_COLUMN - 1) != "$base" {
        return Err(error("Missing base dictionary column"));
    }
    let formulas = super::formulas(bytes, SHEET)?;
    let raw_languages = read_languages(&cell, &formulas, end_row, end_col)?;
    let languages: Vec<(String, String)> = raw_languages
        .iter()
        .map(|(sheet_language, _)| {
            let target = current
                .languages
                .keys()
                .find(|l| l.eq_ignore_ascii_case(sheet_language))
                .cloned()
                .unwrap_or_else(|| sheet_language.clone());
            (sheet_language.clone(), target)
        })
        .collect();

    let mut next_base = current.base.clone();
    let mut next_languages = current.languages.clone();
    let mut added_languages = Vec::new();
    for (sheet_language, target) in &languages {
        if !current
            .languages
            .keys()
            .any(|l| l.eq_ignore_ascii_case(sheet_language))
        {
            added_languages.push(sheet_language.clone());
            next_languages.entry(target.clone()).or_default();
        }
    }

    let mut seen: HashSet<String> = HashSet::new();
    let mut added_records = Vec::new();
    let mut updated_cells = 0usize;
    for row in (FIRST_DATA_ROW - 1)..end_row as u32 {
        let record_key = cell(row, 0).trim().to_string();
        if record_key.is_empty() {
            continue;
        }
        if !valid_record_key(&record_key) {
            return Err(error(format!(
                "Invalid record key in row {}: {record_key}",
                row + 1
            )));
        }
        let identity = record_key.to_ascii_lowercase();
        if !seen.insert(identity.clone()) {
            return Err(error(format!(
                "Duplicate record key in row {}: {record_key}",
                row + 1
            )));
        }
        let target_key = next_base
            .keys()
            .find(|k| k.eq_ignore_ascii_case(&record_key))
            .cloned()
            .unwrap_or_else(|| record_key.clone());
        if !next_base.contains_key(&target_key) {
            added_records.push(record_key.clone());
        }
        let base_value = editable(
            formulas.get(&(row, BASE_COLUMN - 1)),
            cell(row, BASE_COLUMN - 1),
            row + 1,
            BASE_COLUMN - 1,
            false,
        )?
        .unwrap_or_default();
        if next_base.get(&target_key) != Some(&base_value) {
            updated_cells += 1;
        }
        next_base.insert(target_key.clone(), base_value);
        for (index, (_sheet_language, target_language)) in languages.iter().enumerate() {
            let col = BASE_COLUMN + index as u32;
            let value = editable(
                formulas.get(&(row, col)),
                cell(row, col),
                row + 1,
                col,
                true,
            )?;
            let values = next_languages
                .get_mut(target_language)
                .expect("language prepared");
            match value {
                None => {
                    if values.remove(&target_key).is_some() {
                        updated_cells += 1;
                    }
                }
                Some(value) if values.get(&target_key) != Some(&value) => {
                    values.insert(target_key.clone(), value);
                    updated_cells += 1;
                }
                Some(_) => {}
            }
        }
    }

    Ok(ProjectDictionaryWorkbookImportResult {
        dictionary: ProjectDictionary {
            active: current.active.clone().filter(|a| !a.is_empty()),
            base: next_base,
            languages: next_languages,
        },
        added_records,
        added_languages,
        updated_cells,
    })
}

type CellReader<'a> = &'a dyn Fn(u32, u32) -> String;

fn read_languages(
    cell: CellReader<'_>,
    formulas: &std::collections::HashMap<(u32, u32), String>,
    end_row: usize,
    end_col: usize,
) -> Result<Vec<(String, String)>, OcError> {
    let mut languages = Vec::new();
    let mut identities: HashSet<String> = HashSet::new();
    for col in BASE_COLUMN..end_col as u32 {
        let language = {
            let first = cell(0, col);
            let value = if first.trim().is_empty() {
                cell(1, col)
            } else {
                first
            };
            value.trim().to_string()
        };
        let has_values = ((FIRST_DATA_ROW - 1)..end_row as u32)
            .any(|r| !cell(r, col).is_empty() || formulas.contains_key(&(r, col)));
        if language.is_empty() && !has_values {
            continue;
        }
        if !valid_language_key(&language) {
            return Err(error(format!(
                "Invalid language key in column {}: {language}",
                col + 1
            )));
        }
        if !identities.insert(language.to_ascii_lowercase()) {
            return Err(error(format!("Duplicate language key: {language}")));
        }
        languages.push((language.clone(), language));
    }
    Ok(languages)
}

fn editable(
    formula: Option<&String>,
    value: String,
    row_number: u32,
    col: u32,
    inherited: bool,
) -> Result<Option<String>, OcError> {
    if let Some(formula) = formula {
        if inherited && normalize_formula(formula) == format!("B{row_number}") {
            return Ok(None);
        }
        return Err(error(format!(
            "Unsupported formula in {}",
            a1_address(row_number - 1, col)
        )));
    }
    if inherited && value.is_empty() {
        return Ok(None);
    }
    Ok(Some(value))
}

/// TS dictionaryRecordKeyPattern: ^(?![0-9])[A-Za-z0-9_.-]+$
fn valid_record_key(key: &str) -> bool {
    !key.is_empty()
        && !key.as_bytes()[0].is_ascii_digit()
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
}

/// TS dictionaryLanguageKeyPattern: ^[A-Za-z]{2,8}([-_][A-Za-z0-9]{2,8})*$
fn valid_language_key(key: &str) -> bool {
    let mut parts = key.split(|c| c == '-' || c == '_');
    let first = parts.next().unwrap_or("");
    if !(2..=8).contains(&first.len()) || !first.bytes().all(|b| b.is_ascii_alphabetic()) {
        return false;
    }
    parts.all(|p| (2..=8).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_alphanumeric()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn labels() -> ProjectDictionaryWorkbookLabels {
        ProjectDictionaryWorkbookLabels {
            key: "Key".into(),
            base: "Base".into(),
        }
    }

    fn map(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    /// Hand-built edited sheet: rows are (key, base, en_US, fr_FR), "" = empty cell.
    fn edited_sheet(rows: &[(&str, &str, &str, &str)]) -> Vec<u8> {
        let mut wb = rust_xlsxwriter::Workbook::new();
        {
            let ws = wb.add_worksheet();
            ws.set_name(SHEET).unwrap();
            ws.write_string(0, 1, "$base").unwrap();
            ws.write_string(0, 2, "en_US").unwrap();
            if rows.iter().any(|r| !r.3.is_empty()) {
                ws.write_string(0, 3, "fr_FR").unwrap();
            }
            for (i, (key, base, en, fr)) in rows.iter().enumerate() {
                let r = FIRST_DATA_ROW - 1 + i as u32;
                ws.write_string(r, 0, *key).unwrap();
                ws.write_string(r, 1, *base).unwrap();
                if !en.is_empty() {
                    ws.write_string(r, 2, *en).unwrap();
                }
                if !fr.is_empty() {
                    ws.write_string(r, 3, *fr).unwrap();
                }
            }
        }
        write_metadata(&mut wb, FORMAT_NAME, None).unwrap();
        wb.save_to_buffer().unwrap()
    }

    #[test]
    fn roundtrip_export_import_is_stable_with_inherited_formulas() {
        let dictionary = ProjectDictionary {
            active: None,
            base: map(&[("title", "Default"), ("body", "Body")]),
            languages: BTreeMap::from([("en_US".into(), map(&[("title", "English")]))]),
        };
        let bytes = export_project_dictionary_workbook(&dictionary, &labels()).unwrap();
        let mut book = open(&bytes).unwrap();
        let range = book.worksheet_range(SHEET).unwrap();
        assert_eq!(
            range.get_value((0, 1)).map(cell_string).as_deref(),
            Some("$base")
        );
        assert_eq!(
            range.get_value((0, 2)).map(cell_string).as_deref(),
            Some("en_US")
        );
        assert!(cell_string(range.get_value((0, 0)).unwrap()).contains("hidden identity row"));
        assert_eq!(
            super::super::formulas(&bytes, SHEET)
                .unwrap()
                .get(&(2, 2))
                .map(String::as_str),
            Some("$B3")
        );
        let result = import_project_dictionary_workbook(&bytes, &dictionary).unwrap();
        assert_eq!(result.dictionary, dictionary);
        assert!(result.added_records.is_empty() && result.added_languages.is_empty());
        assert_eq!(result.updated_cells, 0);
    }

    #[test]
    fn merge_import_adds_records_and_languages_without_deleting_omitted_data() {
        let current = ProjectDictionary {
            active: Some("en_US".into()),
            base: map(&[("title", "Default"), ("untouched", "Keep")]),
            languages: BTreeMap::from([(
                "en_US".into(),
                map(&[("title", "English"), ("untouched", "Keep EN")]),
            )]),
        };
        let bytes = edited_sheet(&[
            ("title", "Changed", "", "Francais"),
            ("untouched", "Keep", "Keep EN", ""),
            ("new_record", "New base", "", "Nouveau"),
        ]);
        let result = import_project_dictionary_workbook(&bytes, &current).unwrap();
        assert_eq!(result.added_records, ["new_record"]);
        assert_eq!(result.added_languages, ["fr_FR"]);
        assert_eq!(
            result.dictionary.base,
            map(&[
                ("title", "Changed"),
                ("untouched", "Keep"),
                ("new_record", "New base")
            ])
        );
        assert_eq!(
            result.dictionary.languages.get("en_US"),
            Some(&map(&[("untouched", "Keep EN")]))
        );
        assert_eq!(
            result.dictionary.languages.get("fr_FR"),
            Some(&map(&[("title", "Francais"), ("new_record", "Nouveau")]))
        );
        assert_eq!(result.dictionary.active.as_deref(), Some("en_US"));
        // title base + en override removal + fr title + new base + fr new = 5
        assert_eq!(result.updated_cells, 5);
    }

    #[test]
    fn rejects_unsupported_formula_and_duplicate_keys() {
        let current = ProjectDictionary {
            base: map(&[("title", "Default")]),
            ..Default::default()
        };
        let mut wb = rust_xlsxwriter::Workbook::new();
        {
            let ws = wb.add_worksheet();
            ws.set_name(SHEET).unwrap();
            ws.write_string(0, 1, "$base").unwrap();
            ws.write_string(2, 0, "title").unwrap();
            ws.write_formula(2, 1, "=SUM(1,2)").unwrap();
        }
        write_metadata(&mut wb, FORMAT_NAME, None).unwrap();
        let bytes = wb.save_to_buffer().unwrap();
        let err = import_project_dictionary_workbook(&bytes, &current).unwrap_err();
        assert!(err.message.contains("Unsupported formula in B3"), "{err}");

        let dup = edited_sheet(&[("title", "Default", "", ""), ("TITLE", "Other", "", "")]);
        let err = import_project_dictionary_workbook(&dup, &current).unwrap_err();
        assert!(err.message.contains("Duplicate record key"), "{err}");
    }
}

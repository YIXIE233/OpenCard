//! XLSX read/write core: bounded ZIP intake, calamine values, streamed
//! formula extraction (see formula module) and rust_xlsxwriter output.

pub mod card_workbook;
pub mod dictionary_workbook;
mod formula;

use calamine::Reader;
use oc_domain::OcError;
use std::{
    collections::HashMap,
    io::{Cursor, Read},
};

pub const METADATA_SHEET: &str = "_OpenCard";
const MAX_INPUT_BYTES: u64 = 128 << 20;
const MAX_ENTRIES: usize = 4096;
const MAX_ENTRY_BYTES: u64 = 128 << 20;
const MAX_TOTAL_BYTES: u64 = 512 << 20;

pub(crate) fn error(message: impl std::fmt::Display) -> OcError {
    OcError {
        code: "oc-host/xlsx",
        message: message.to_string(),
    }
}

pub(crate) fn xlsx_error(err: rust_xlsxwriter::XlsxError) -> OcError {
    error(err)
}

/// TS normalizeFormula: strip dollar signs, a leading equals, uppercase.
pub(crate) fn normalize_formula(formula: &str) -> String {
    formula
        .strip_prefix('=')
        .unwrap_or(formula)
        .replace('$', "")
        .to_ascii_uppercase()
}

pub(crate) fn col_name(mut col: u32) -> String {
    let mut name = Vec::new();
    loop {
        name.push(b'A' + (col % 26) as u8);
        if col < 26 {
            break;
        }
        col = col / 26 - 1;
    }
    name.reverse();
    String::from_utf8(name).unwrap_or_default()
}

pub(crate) fn a1_address(row: u32, col: u32) -> String {
    format!("{}{}", col_name(col), row + 1)
}

pub(crate) fn cell_string(value: &calamine::Data) -> String {
    match value {
        calamine::Data::String(s) => s.clone(),
        calamine::Data::Bool(b) => b.to_string(),
        calamine::Data::Float(f) => f.to_string(),
        calamine::Data::Int(i) => i.to_string(),
        _ => String::new(),
    }
}

fn validate_zip(bytes: &[u8]) -> Result<(), OcError> {
    if bytes.len() as u64 > MAX_INPUT_BYTES {
        return Err(error("XLSX input exceeds size limit"));
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(error)?;
    if archive.len() > MAX_ENTRIES {
        return Err(error("XLSX entry count exceeds limit"));
    }
    let mut total = 0u64;
    for i in 0..archive.len() {
        let file = archive.by_index(i).map_err(error)?;
        let name = file.name().to_string();
        if name.starts_with('/') || name.contains("/../") || name.ends_with("/..") {
            return Err(error(format!("Invalid XLSX entry name: {name}")));
        }
        if file.encrypted() {
            return Err(error("Encrypted XLSX entries are not supported"));
        }
        total = total
            .checked_add(file.size())
            .ok_or_else(|| error("XLSX size overflow"))?;
        if file.size() > MAX_ENTRY_BYTES || total > MAX_TOTAL_BYTES {
            return Err(error("XLSX uncompressed size exceeds limit"));
        }
        let compressed = file.compressed_size();
        if compressed > 0 && file.size() > (1 << 20) && file.size() / compressed > 100 {
            return Err(error("Suspicious XLSX compression ratio"));
        }
    }
    Ok(())
}

pub(crate) fn zip_entry(bytes: &[u8], name: &str) -> Result<Vec<u8>, OcError> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(error)?;
    let mut file = archive
        .by_name(name)
        .map_err(|e| error(format!("Missing XLSX entry {name}: {e}")))?;
    let mut data = Vec::new();
    file.by_ref()
        .take(MAX_ENTRY_BYTES + 1)
        .read_to_end(&mut data)
        .map_err(error)?;
    if data.len() as u64 > MAX_ENTRY_BYTES {
        return Err(error(format!("XLSX entry too large: {name}")));
    }
    Ok(data)
}

pub(crate) fn open(bytes: &[u8]) -> Result<calamine::Xlsx<Cursor<&[u8]>>, OcError> {
    validate_zip(bytes)?;
    calamine::open_workbook_from_rs::<calamine::Xlsx<_>, _>(Cursor::new(bytes)).map_err(error)
}

/// Formula text per 0-based (row, col) for sheet, shared formulas expanded.
pub(crate) fn formulas(bytes: &[u8], sheet: &str) -> Result<HashMap<(u32, u32), String>, OcError> {
    validate_zip(bytes)?;
    formula::extract(bytes, sheet)
}

/// _OpenCard sheet: format name, version 1, optional documentId.
/// VeryHidden always; sheet protection applied iff document_id is present.
pub(crate) fn write_metadata(
    workbook: &mut rust_xlsxwriter::Workbook,
    name: &str,
    document_id: Option<&str>,
) -> Result<(), rust_xlsxwriter::XlsxError> {
    let sheet = workbook.add_worksheet();
    sheet.set_name(METADATA_SHEET)?;
    sheet.set_very_hidden(true);
    sheet.write_string(0, 0, "format")?;
    sheet.write_string(0, 1, name)?;
    sheet.write_string(1, 0, "version")?;
    sheet.write_number(1, 1, 1.0)?;
    if let Some(id) = document_id {
        sheet.write_string(2, 0, "documentId")?;
        sheet.write_string(2, 1, id)?;
        sheet.protect();
    }
    Ok(())
}

pub(crate) fn validate_metadata(
    book: &mut calamine::Xlsx<Cursor<&[u8]>>,
    name: &str,
    document_id: Option<&str>,
) -> Result<(), OcError> {
    let unsupported = |why: &str| error(format!("Unsupported OpenCard workbook ({name}): {why}"));
    let range = book
        .worksheet_range(METADATA_SHEET)
        .map_err(|_| unsupported("missing metadata worksheet"))?;
    let cell = |row: usize, col: usize| {
        range
            .get_value((row as u32, col as u32))
            .map(cell_string)
            .unwrap_or_default()
    };
    if cell(0, 1) != name {
        return Err(unsupported("format mismatch"));
    }
    if cell(1, 1).trim().parse::<f64>() != Ok(1.0) {
        return Err(unsupported("version mismatch"));
    }
    if let Some(id) = document_id {
        if cell(2, 1) != id {
            return Err(unsupported("documentId mismatch"));
        }
    }
    Ok(())
}

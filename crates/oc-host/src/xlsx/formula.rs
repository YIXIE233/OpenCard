//! Streaming formula extraction: calamine returns cached values only, so
//! formulas (including t="shared" masters) are scanned from worksheet XML
//! located via workbook.xml and workbook.xml.rels, never hardcoded paths.

use super::{OcError, error, zip_entry};
use quick_xml::{Reader, events::Event};
use std::{collections::HashMap, io::Cursor};

type Cell = (u32, u32);

pub(super) fn extract(bytes: &[u8], sheet: &str) -> Result<HashMap<Cell, String>, OcError> {
    let target = sheet_target(bytes, sheet)?;
    let xml = zip_entry(bytes, &target)?;
    let mut reader = Reader::from_reader(Cursor::new(xml.as_slice()));
    let mut buf = Vec::new();
    let mut out: HashMap<Cell, String> = HashMap::new();
    let mut shared: HashMap<String, (Cell, String)> = HashMap::new();
    let (mut current, mut in_f, mut f_text, mut f_kind) = (
        None::<Cell>,
        false,
        String::new(),
        (String::new(), String::new()),
    );
    loop {
        match reader.read_event_into(&mut buf).map_err(error)? {
            Event::Start(e) if local(&e) == "c" => {
                current = attr(&e, "r").and_then(|r| parse_ref(&r));
            }
            Event::Empty(e) if local(&e) == "c" => current = None,
            Event::Start(e) if local(&e) == "f" && current.is_some() => {
                in_f = true;
                f_text.clear();
                f_kind = (
                    attr(&e, "t").unwrap_or_default(),
                    attr(&e, "si").unwrap_or_default(),
                );
            }
            Event::Empty(e) if local(&e) == "f" => {
                if let (Some(cell), Some((master, text))) =
                    (current, shared.get(&attr(&e, "si").unwrap_or_default()))
                {
                    out.insert(cell, translate_relative(text, *master, cell));
                }
            }
            Event::Text(e) if in_f => f_text.push_str(&unescape(&e)),
            Event::End(e) if local_name(e.name().as_ref()) == "f" && in_f => {
                in_f = false;
                if let Some(cell) = current {
                    let text = f_text.trim().to_string();
                    if f_kind.0 == "shared" && !f_kind.1.is_empty() {
                        shared.insert(f_kind.1.clone(), (cell, text.clone()));
                    }
                    out.insert(cell, text);
                }
            }
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    Ok(out)
}

fn sheet_target(bytes: &[u8], sheet: &str) -> Result<String, OcError> {
    let workbook = zip_entry(bytes, "xl/workbook.xml")?;
    let rid = find_attrs(&workbook, "sheet")?
        .iter()
        .find(|a| get(a, "name").is_some_and(|name| name == sheet))
        .and_then(|a| get(a, "id"))
        .ok_or_else(|| error(format!("Missing worksheet: {sheet}")))?
        .to_string();
    let rels = zip_entry(bytes, "xl/_rels/workbook.xml.rels")?;
    let target = find_attrs(&rels, "Relationship")?
        .iter()
        .find(|a| get(a, "Id").is_some_and(|value| value == &rid))
        .and_then(|a| get(a, "Target"))
        .ok_or_else(|| error(format!("Missing worksheet relationship: {rid}")))?
        .clone();
    normalize_target(&target)
}

fn normalize_target(target: &str) -> Result<String, OcError> {
    let target = target
        .trim()
        .trim_start_matches('/')
        .strip_prefix("./")
        .unwrap_or(target.trim().trim_start_matches('/'));
    if target.split('/').any(|seg| seg == "..") {
        return Err(error(format!("Invalid worksheet target: {target}")));
    }
    Ok(if let Some(stripped) = target.strip_prefix("xl/") {
        format!("xl/{stripped}")
    } else {
        format!("xl/{target}")
    })
}

fn find_attrs(xml: &[u8], element: &str) -> Result<Vec<Vec<(String, String)>>, OcError> {
    let mut reader = Reader::from_reader(Cursor::new(xml));
    let mut buf = Vec::new();
    let mut rows = Vec::new();
    loop {
        match reader.read_event_into(&mut buf).map_err(error)? {
            Event::Start(e) | Event::Empty(e) if local(&e) == element => {
                rows.push(
                    e.attributes()
                        .flatten()
                        .map(|a| (local_name(a.key.as_ref()), a.value.to_string()))
                        .collect(),
                );
            }
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    Ok(rows)
}

fn get<'a>(attrs: &'a [(String, String)], key: &str) -> Option<&'a String> {
    attrs.iter().find(|(k, _)| k == key).map(|(_, v)| v)
}

fn local(e: &quick_xml::events::BytesStart<'_>) -> String {
    local_name(e.name().as_ref())
}

fn local_name(qname: &str) -> String {
    qname.rsplit(':').next().unwrap_or(qname).to_string()
}

fn attr(e: &quick_xml::events::BytesStart<'_>, key: &str) -> Option<String> {
    e.attributes()
        .flatten()
        .find(|a| local_name(a.key.as_ref()) == key)
        .map(|a| a.value.to_string())
}

fn unescape(e: &quick_xml::events::BytesText<'_>) -> String {
    quick_xml::escape::unescape(e.as_ref())
        .map_or_else(|_| e.as_ref().to_string(), |text| text.into_owned())
}

fn parse_ref(reference: &str) -> Option<Cell> {
    let split = reference.find(|c: char| c.is_ascii_digit())?;
    let (letters, digits) = reference.split_at(split);
    let row: u32 = digits.parse().ok()?;
    if row == 0 {
        return None;
    }
    Some((row - 1, col_index(letters.as_bytes())?))
}

fn col_index(letters: &[u8]) -> Option<u32> {
    let mut col: u32 = 0;
    for byte in letters {
        if !byte.is_ascii_alphabetic() {
            return None;
        }
        col = col
            .checked_mul(26)?
            .checked_add((*byte).to_ascii_uppercase() as u32 - 'A' as u32 + 1)?;
    }
    (1..=16384).contains(&col).then_some(col - 1)
}

/// Shift relative A1 references from one cell to another (shared formulas).
/// Dollar-pinned parts stay fixed; string literals and function names
/// (letter+digit tokens followed by an open paren) are left untouched.
fn translate_relative(formula: &str, from: Cell, to: Cell) -> String {
    let b = formula.as_bytes();
    let (d_row, d_col) = (to.0 as i64 - from.0 as i64, to.1 as i64 - from.1 as i64);
    let mut out: Vec<u8> = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'"' {
            out.push(b[i]);
            i += 1;
            while i < b.len() {
                out.push(b[i]);
                let quoted = b[i] == b'"';
                i += 1;
                if quoted && !(i < b.len() && b[i] == b'"') {
                    break;
                }
                if quoted {
                    out.push(b[i]);
                    i += 1;
                }
            }
        } else if (b[i].is_ascii_alphabetic() || b[i] == b'$')
            && (i == 0
                || !(b[i - 1].is_ascii_alphanumeric() || b[i - 1] == b'_' || b[i - 1] == b'.'))
            && matches!(parse_a1(b, i), Some((len, ..)) if b.get(i + len) != Some(&b'('))
        {
            let (len, abs_col, col, abs_row, row) = parse_a1(b, i).unwrap();
            let (new_col, new_row) = (
                if abs_col {
                    col as i64
                } else {
                    col as i64 + d_col
                },
                if abs_row {
                    row as i64
                } else {
                    row as i64 + d_row
                },
            );
            if (0..16384).contains(&new_col) && (0..1048576).contains(&new_row) {
                if abs_col {
                    out.push(b'$');
                }
                out.extend_from_slice(super::col_name(new_col as u32).as_bytes());
                if abs_row {
                    out.push(b'$');
                }
                out.extend_from_slice((new_row + 1).to_string().as_bytes());
            } else {
                out.extend_from_slice(b"#REF!");
            }
            i += len;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_a1(b: &[u8], start: usize) -> Option<(usize, bool, u32, bool, u32)> {
    let mut i = start;
    let abs_col = b.get(i) == Some(&b'$');
    if abs_col {
        i += 1;
    }
    let col_start = i;
    while i < b.len() && b[i].is_ascii_alphabetic() {
        i += 1;
    }
    let col = col_index(&b[col_start..i])?;
    let abs_row = b.get(i) == Some(&b'$');
    if abs_row {
        i += 1;
    }
    let row_start = i;
    while i < b.len() && b[i].is_ascii_digit() {
        i += 1;
    }
    if !(1..=7).contains(&(i - row_start))
        || matches!(b.get(i), Some(c) if c.is_ascii_alphanumeric() || *c == b'_')
    {
        return None;
    }
    let row: u32 = std::str::from_utf8(&b[row_start..i]).ok()?.parse().ok()?;
    (1..=1048576)
        .contains(&row)
        .then_some((i - start, abs_col, col, abs_row, row - 1))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn zip_bytes(entries: &[(&str, &str)]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(data.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn shared_formulas_expand_and_translation_stays_in_bounds() {
        let workbook = "<workbook xmlns:r=\"urn:r\"><sheets><sheet name=\"Dictionary\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>";
        let rels = "<Relationships><Relationship Id=\"rId1\" Target=\"worksheets/sheet1.xml\"/></Relationships>";
        let sheet = concat!(
            "<worksheet><sheetData><row r=\"3\"><c r=\"C3\">",
            "<f t=\"shared\" ref=\"C3:C4\" si=\"0\">$B3</f><v>Default</v></c></row>",
            "<row r=\"4\"><c r=\"C4\"><f t=\"shared\" si=\"0\"/></c></row>",
            "</sheetData></worksheet>"
        );
        let bytes = zip_bytes(&[
            ("xl/workbook.xml", workbook),
            ("xl/_rels/workbook.xml.rels", rels),
            ("xl/worksheets/sheet1.xml", sheet),
        ]);
        let found = super::extract(&bytes, "Dictionary").unwrap();
        assert_eq!(found.get(&(2, 2)).map(String::as_str), Some("$B3"));
        assert_eq!(found.get(&(3, 2)).map(String::as_str), Some("$B4"));
        assert_eq!(
            translate_relative("$B3+$C3+D$3+E4+LOG10(A1)+\"B9\"", (2, 2), (3, 3)),
            "$B4+$C4+E$3+F5+LOG10(B2)+\"B9\""
        );
        assert_eq!(super::super::normalize_formula("=$b$4"), "B4");
    }
}

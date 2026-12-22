use read_fonts::{FontRef, TableProvider, tables::cmap::CmapIterLimits};
use skrifa::FontRef as SkrifaFontRef;
use std::fmt;

const TRUE_TYPE: u32 = 0x0001_0000;
const CFF: u32 = 0x4f54_544f;
const TTC: u32 = 0x7474_6366;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SfntError(pub String);

impl fmt::Display for SfntError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for SfntError {}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExtractedFace {
    pub bytes: Vec<u8>,
    pub extension: &'static str,
}

#[derive(Clone)]
struct Table {
    tag: [u8; 4],
    data: Vec<u8>,
}

pub fn sfnt_flavor(bytes: &[u8]) -> Option<&'static str> {
    match read_u32(bytes, 0)? {
        TRUE_TYPE => Some("ttf"),
        CFF => Some("otf"),
        TTC => Some("ttc"),
        _ => None,
    }
}

pub fn extract_collection_faces(source: &[u8]) -> Result<Vec<ExtractedFace>, SfntError> {
    if source.len() < 12 || read_u32(source, 0) != Some(TTC) {
        return Err(SfntError("invalid TrueType/OpenType collection".into()));
    }
    let count = read_u32(source, 8).ok_or_else(|| SfntError("short TTC header".into()))?;
    let count = usize::try_from(count).map_err(|_| SfntError("TTC face count overflow".into()))?;
    if !(1..=256).contains(&count) || source.len() < 12 + count * 4 {
        return Err(SfntError("invalid font collection directory".into()));
    }
    let mut result = Vec::with_capacity(count);
    for face_index in 0..count {
        let dir = read_u32(source, 12 + face_index * 4)
            .ok_or_else(|| SfntError("short TTC face offset".into()))? as usize;
        let flavor = read_u32(source, dir).ok_or_else(|| SfntError("invalid TTC face".into()))?;
        if flavor != TRUE_TYPE && flavor != CFF {
            return Err(SfntError(format!(
                "unsupported TTC face {}",
                face_index + 1
            )));
        }
        let tables = read_tables(source, dir)?;
        result.push(ExtractedFace {
            bytes: write_sfnt(&tables, flavor)?,
            extension: if flavor == CFF { "otf" } else { "ttf" },
        });
    }
    Ok(result)
}

pub fn repair_truetype(source: &[u8]) -> Result<Vec<u8>, SfntError> {
    if read_u32(source, 0) != Some(TRUE_TYPE) {
        return Err(SfntError("only TrueType glyf fonts can be repaired".into()));
    }
    let mut tables = read_tables(source, 0)?;
    let head = table(&tables, b"head")?;
    let maxp = table(&tables, b"maxp")?;
    let hhea = table(&tables, b"hhea")?;
    let hmtx = table(&tables, b"hmtx")?;
    let loca = table(&tables, b"loca")?;
    let glyf = table(&tables, b"glyf")?;
    let hmtx_len = hmtx.data.len();
    if head.data.len() < 54 || maxp.data.len() < 6 || hhea.data.len() < 36 {
        return Err(SfntError("invalid TrueType table minimum length".into()));
    }
    let long_loca = read_i16(&head.data, 50)? == 1;
    let location_size = if long_loca { 4 } else { 2 };
    if loca.data.len() < location_size * 2 || loca.data.len() % location_size != 0 {
        return Err(SfntError("invalid glyph location table".into()));
    }
    let declared = usize::from(read_u16(&maxp.data, 4)?);
    let declared_metrics = read_u16(&hhea.data, 34)? as usize;
    let located = loca.data.len() / location_size - 1;
    let repaired = declared.min(located);
    if repaired == 0 || repaired > u16::MAX as usize {
        return Err(SfntError("no usable glyphs were found".into()));
    }
    let glyph_end = glyph_location(&loca.data, repaired, long_loca)?;
    if glyph_end > glyf.data.len() {
        return Err(SfntError("glyph data ends outside glyf table".into()));
    }
    let font = FontRef::new(source).map_err(|error| SfntError(error.to_string()))?;
    let cmap = font.cmap().map_err(|error| SfntError(error.to_string()))?;
    let (_, _, subtable) = cmap
        .best_subtable()
        .ok_or_else(|| SfntError("font has no supported cmap".into()))?;
    let mappings: Vec<(u32, u32)> = subtable
        .iter_with_limits(CmapIterLimits {
            max_char: char::MAX as u32,
            glyph_count: repaired as u32,
        })
        .filter_map(|(codepoint, glyph)| {
            let glyph = glyph.to_u32();
            (glyph > 0 && glyph < repaired as u32).then_some((codepoint, glyph))
        })
        .collect();
    if mappings.is_empty() {
        return Err(SfntError("no valid cmap mappings remain".into()));
    }
    for item in &mut tables {
        match &item.tag {
            b"maxp" => {
                write_u16(&mut item.data, 4, repaired as u16)?;
            }
            b"hhea" => {
                let metric_count = read_u16(&item.data, 34)?.min(repaired as u16);
                write_u16(&mut item.data, 34, metric_count)?;
            }
            b"hmtx" => {
                let metrics = declared_metrics.min(repaired);
                let needed = metrics * 4 + (repaired - metrics) * 2;
                if needed > hmtx_len {
                    return Err(SfntError("horizontal metrics table is truncated".into()));
                }
                item.data.truncate(needed);
            }
            b"loca" => item.data.truncate((repaired + 1) * location_size),
            b"glyf" => item.data.truncate(glyph_end),
            b"cmap" => item.data = build_cmap12(&mappings),
            _ => {}
        }
    }
    let rebuilt = write_sfnt(&tables, TRUE_TYPE)?;
    SkrifaFontRef::new(&rebuilt).map_err(|error| SfntError(error.to_string()))?;
    Ok(rebuilt)
}

fn read_tables(source: &[u8], directory: usize) -> Result<Vec<Table>, SfntError> {
    let flavor =
        read_u32(source, directory).ok_or_else(|| SfntError("invalid SFNT header".into()))?;
    if flavor != TRUE_TYPE && flavor != CFF {
        return Err(SfntError("unsupported SFNT flavor".into()));
    }
    let count = usize::from(read_u16(source, directory + 4)?);
    let end = directory
        .checked_add(12 + count * 16)
        .filter(|end| *end <= source.len())
        .ok_or_else(|| SfntError("invalid SFNT table directory".into()))?;
    let _ = end;
    let mut result = Vec::with_capacity(count);
    for index in 0..count {
        let entry = directory + 12 + index * 16;
        let tag: [u8; 4] = source[entry..entry + 4].try_into().unwrap();
        let offset = read_u32(source, entry + 8)
            .ok_or_else(|| SfntError("short SFNT table record".into()))?
            as usize;
        let length = read_u32(source, entry + 12)
            .ok_or_else(|| SfntError("short SFNT table record".into()))?
            as usize;
        let stop = offset
            .checked_add(length)
            .filter(|stop| *stop <= source.len())
            .ok_or_else(|| SfntError(format!("table {:?} is truncated", tag)))?;
        result.push(Table {
            tag,
            data: source[offset..stop].to_vec(),
        });
    }
    Ok(result)
}

fn write_sfnt(tables: &[Table], flavor: u32) -> Result<Vec<u8>, SfntError> {
    if tables.is_empty() {
        return Err(SfntError("SFNT has no tables".into()));
    }
    let mut tables = tables.to_vec();
    tables.sort_by_key(|table| table.tag);
    let count = tables.len();
    let power = 1usize << (usize::BITS - 1 - count.leading_zeros());
    let header = 12 + count * 16;
    let total = tables.iter().try_fold(header, |len, table| {
        len.checked_add(align4(table.data.len()))
            .ok_or_else(|| SfntError("SFNT output size overflow".into()))
    })?;
    let mut output = vec![0; total];
    write_u32(&mut output, 0, flavor)?;
    write_u16(&mut output, 4, count as u16)?;
    write_u16(&mut output, 6, (power * 16) as u16)?;
    write_u16(&mut output, 8, power.trailing_zeros() as u16)?;
    write_u16(&mut output, 10, (count * 16 - power * 16) as u16)?;
    let mut cursor = header;
    let mut head_at = None;
    for (index, table) in tables.iter().enumerate() {
        let entry = 12 + index * 16;
        output[entry..entry + 4].copy_from_slice(&table.tag);
        let mut data = table.data.clone();
        if &table.tag == b"head" {
            if data.len() < 12 {
                return Err(SfntError("head table is too short".into()));
            }
            write_u32(&mut data, 8, 0)?;
            head_at = Some(cursor);
        }
        write_u32(&mut output, entry + 4, checksum(&data))?;
        write_u32(&mut output, entry + 8, cursor as u32)?;
        write_u32(&mut output, entry + 12, data.len() as u32)?;
        output[cursor..cursor + data.len()].copy_from_slice(&data);
        cursor += align4(data.len());
    }
    if let Some(head_at) = head_at {
        let adjustment = 0xb1b0_afba_u32.wrapping_sub(checksum(&output));
        write_u32(&mut output, head_at + 8, adjustment)?;
    }
    Ok(output)
}

fn build_cmap12(mappings: &[(u32, u32)]) -> Vec<u8> {
    let mut sorted = mappings.to_vec();
    sorted.sort_unstable();
    sorted.dedup_by_key(|pair| pair.0);
    let mut groups: Vec<(u32, u32, u32)> = Vec::new();
    for (codepoint, glyph) in sorted {
        if let Some(last) = groups.last_mut() {
            if codepoint == last.1 + 1 && glyph == last.2 + codepoint - last.0 {
                last.1 = codepoint;
                continue;
            }
        }
        groups.push((codepoint, codepoint, glyph));
    }
    let sub_len = 16 + groups.len() * 12;
    let mut data = vec![0; 12 + sub_len];
    let _ = write_u16(&mut data, 2, 1);
    let _ = write_u16(&mut data, 4, 3);
    let _ = write_u16(&mut data, 6, 10);
    let _ = write_u32(&mut data, 8, 12);
    let _ = write_u16(&mut data, 12, 12);
    let _ = write_u32(&mut data, 16, 20);
    let _ = write_u16(&mut data, 20, 12);
    let _ = write_u32(&mut data, 24, sub_len as u32);
    let _ = write_u32(&mut data, 24, groups.len() as u32);
    for (index, (start, end, glyph)) in groups.into_iter().enumerate() {
        let at = 28 + index * 12;
        let _ = write_u32(&mut data, at, start);
        let _ = write_u32(&mut data, at + 4, end);
        let _ = write_u32(&mut data, at + 8, glyph);
    }
    data
}

fn table<'a>(tables: &'a [Table], tag: &[u8; 4]) -> Result<&'a Table, SfntError> {
    tables
        .iter()
        .find(|table| &table.tag == tag)
        .ok_or_else(|| SfntError(format!("required table {:?} is missing", tag)))
}

fn glyph_location(data: &[u8], index: usize, long: bool) -> Result<usize, SfntError> {
    if long {
        Ok(read_u32(data, index * 4).ok_or_else(|| SfntError("short loca table".into()))? as usize)
    } else {
        Ok(usize::from(read_u16(data, index * 2)?) * 2)
    }
}

fn checksum(bytes: &[u8]) -> u32 {
    bytes.chunks(4).fold(0u32, |sum, chunk| {
        let mut word = [0; 4];
        word[..chunk.len()].copy_from_slice(chunk);
        sum.wrapping_add(u32::from_be_bytes(word))
    })
}

fn align4(value: usize) -> usize {
    (value + 3) & !3
}

fn read_u16(bytes: &[u8], at: usize) -> Result<u16, SfntError> {
    bytes
        .get(at..at + 2)
        .map(|s| u16::from_be_bytes([s[0], s[1]]))
        .ok_or_else(|| SfntError("unexpected end of font data".into()))
}

fn read_i16(bytes: &[u8], at: usize) -> Result<i16, SfntError> {
    Ok(read_u16(bytes, at)? as i16)
}

fn read_u32(bytes: &[u8], at: usize) -> Option<u32> {
    bytes
        .get(at..at + 4)
        .map(|s| u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

fn write_u16(bytes: &mut [u8], at: usize, value: u16) -> Result<(), SfntError> {
    let out = bytes
        .get_mut(at..at + 2)
        .ok_or_else(|| SfntError("unexpected end of font output".into()))?;
    out.copy_from_slice(&value.to_be_bytes());
    Ok(())
}

fn write_u32(bytes: &mut [u8], at: usize, value: u32) -> Result<(), SfntError> {
    let out = bytes
        .get_mut(at..at + 4)
        .ok_or_else(|| SfntError("unexpected end of font output".into()))?;
    out.copy_from_slice(&value.to_be_bytes());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minimal_ttc(flavor: u32) -> Vec<u8> {
        let face_offset = 16usize;
        let data_offset = face_offset + 28;
        let mut bytes = vec![0; data_offset + 54];
        let _ = write_u32(&mut bytes, 0, TTC);
        let _ = write_u32(&mut bytes, 4, 0x0001_0000);
        let _ = write_u32(&mut bytes, 8, 1);
        let _ = write_u32(&mut bytes, 12, face_offset as u32);
        let _ = write_u32(&mut bytes, face_offset, flavor);
        let _ = write_u16(&mut bytes, face_offset + 4, 1);
        bytes[face_offset + 12..face_offset + 16].copy_from_slice(b"head");
        let _ = write_u32(&mut bytes, face_offset + 20, data_offset as u32);
        let _ = write_u32(&mut bytes, face_offset + 24, 54);
        bytes[data_offset..].fill(7);
        bytes
    }

    fn table_offset(bytes: &[u8], tag: &[u8; 4]) -> usize {
        let count = read_u16(bytes, 4).unwrap() as usize;
        (0..count)
            .find_map(|index| {
                let entry = 12 + index * 16;
                (&bytes[entry..entry + 4] == tag)
                    .then(|| read_u32(bytes, entry + 8).unwrap() as usize)
            })
            .unwrap()
    }

    #[test]
    fn extracts_ttc_faces_and_rebuilds_checksums() {
        for (flavor, extension) in [(TRUE_TYPE, "ttf"), (CFF, "otf")] {
            let faces = extract_collection_faces(&minimal_ttc(flavor)).unwrap();
            assert_eq!(faces.len(), 1);
            assert_eq!(faces[0].extension, extension);
            assert_eq!(read_u32(&faces[0].bytes, 0), Some(flavor));
            assert_eq!(checksum(&faces[0].bytes), 0xb1b0_afba);
        }
    }

    #[test]
    fn rejects_invalid_collection_count_and_face_offsets() {
        let mut bytes = minimal_ttc(TRUE_TYPE);
        let _ = write_u32(&mut bytes, 8, 257);
        assert!(extract_collection_faces(&bytes).is_err());
        assert!(extract_collection_faces(b"not a font").is_err());
    }

    #[test]
    fn repairs_corrupt_glyph_count_and_validates_with_skrifa() {
        let source = std::fs::read("C:/Windows/Fonts/arial.ttf")
            .or_else(|_| std::fs::read("C:/Windows/Fonts/msyh.ttf"));
        let Ok(mut source) = source else { return };
        assert_eq!(read_u32(&source, 0), Some(TRUE_TYPE));
        let maxp = table_offset(&source, b"maxp");
        let _ = write_u16(&mut source, maxp + 4, u16::MAX);
        let repaired = repair_truetype(&source).unwrap();
        let parsed = SkrifaFontRef::new(&repaired).unwrap();
        assert!(parsed.maxp().unwrap().num_glyphs() < u16::MAX);
        assert!(
            FontRef::new(&repaired)
                .unwrap()
                .cmap()
                .unwrap()
                .map_codepoint('A')
                .is_some()
        );
        assert_eq!(checksum(&repaired), 0xb1b0_afba);
    }
}

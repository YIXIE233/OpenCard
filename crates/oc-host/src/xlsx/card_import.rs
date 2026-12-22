use super::*;

pub fn import_card_data_workbook(
    bytes: &[u8],
    document_id: &str,
    current_instance_ids: &[String],
    face_groups: &[CardDataFaceGroup],
) -> Result<CardDataWorkbookImportResult, OcError> {
    let mut book = open(bytes)?;
    validate_metadata(&mut book, FORMAT_NAME, Some(document_id))?;
    let range = book
        .worksheet_range(WORKSHEET_NAME)
        .map_err(|_| error(format!("Missing worksheet: {WORKSHEET_NAME}")))?;
    let (start_row, start_col) = range.start().unwrap_or((0, 0));
    let (end_row, end_col) = (
        start_row + range.height() as u32,
        start_col + range.width() as u32,
    );
    let cell = |row: u32, col: u32| -> Option<&Data> {
        if row < start_row || col < start_col {
            return None;
        }
        range.get_value((row - start_row, col - start_col))
    };
    let text = |row: u32, col: u32| match cell(row, col) {
        Some(Data::String(s)) => s.trim().to_string(),
        _ => String::new(),
    };
    let formula_map = formulas(bytes, WORKSHEET_NAME)?;
    let mut visible: HashSet<(String, String)> = HashSet::new();
    let mut samples: HashMap<(String, String), Option<CardStoredValue>> = HashMap::new();
    let mut current: HashMap<(String, String, String), &CardDataCell> = HashMap::new();
    let mut block_titles: HashMap<String, String> = HashMap::new();
    for face in face_groups {
        for block in &face.blocks {
            block_titles.insert(block.key.clone(), block.title.clone());
            for field in &block.fields {
                let identity = (block.key.clone(), field.key.clone());
                visible.insert(identity.clone());
                let found = field.cells.iter().find(|c| c.card_id == BLUEPRINT_CARD_ID);
                samples.insert(identity.clone(), found.map(|c| c.value.clone()));
                for data_cell in &field.cells {
                    let key = (
                        block.key.clone(),
                        field.key.clone(),
                        data_cell.card_id.clone(),
                    );
                    current.insert(key, data_cell);
                }
            }
        }
    }
    let current_ids: HashSet<&str> = current_instance_ids.iter().map(String::as_str).collect();
    let (mut columns, mut new_instances, mut warnings) = (Vec::new(), Vec::new(), Vec::new());
    let mut seen_ids: HashSet<String> = HashSet::new();
    for col in FIRST_DATA_COL..end_col {
        let card_id = text(0, col);
        if card_id.is_empty() {
            let name = text(1, col);
            if name.is_empty() {
                let has_data = (FIRST_DATA_ROW..end_row).any(|r| {
                    let identity = !text(r, 0).is_empty() && !text(r, 1).is_empty();
                    let value = cell(r, col);
                    let empty = matches!(value, None | Some(Data::Empty))
                        || matches!(value, Some(Data::String(s)) if s.is_empty());
                    identity && !empty
                });
                if has_data {
                    return Err(error(format!(
                        "Column {} has data but no instance name",
                        col_name(col)
                    )));
                }
                continue;
            }
            let instance = CardInstanceRecord {
                id: format!("instance-{}", uuid::Uuid::new_v4()),
                name,
                amount: "1".into(),
                data: serde_json::Value::Object(serde_json::Map::new()),
            };
            columns.push((col, instance.id.clone()));
            new_instances.push(instance);
            continue;
        }
        if !seen_ids.insert(card_id.clone()) {
            return Err(error(format!(
                "Workbook contains duplicate card column {card_id}"
            )));
        }
        if card_id == BLUEPRINT_CARD_ID || current_ids.contains(card_id.as_str()) {
            columns.push((col, card_id));
        } else {
            warnings.push(format!(
                "Instance {card_id} is no longer present and was skipped"
            ));
        }
    }
    if !columns.iter().any(|(_, id)| id == BLUEPRINT_CARD_ID) {
        return Err(error("Workbook is missing the Blueprint column"));
    }
    let new_ids: HashSet<String> = new_instances.iter().map(|i| i.id.clone()).collect();
    let mut updates: Vec<CardDataWorkbookUpdate> = Vec::new();
    let mut seen_fields: HashSet<(String, String)> = HashSet::new();
    let mut rename_order: Vec<String> = Vec::new();
    let mut rename_candidates: HashMap<String, Vec<String>> = HashMap::new();
    for row in FIRST_DATA_ROW..end_row {
        let (block_id, field_key) = (text(row, 0), text(row, 1));
        if block_id.is_empty() && field_key.is_empty() {
            continue;
        }
        if block_id.is_empty() || field_key.is_empty() {
            return Err(error(format!(
                "Row {} has an incomplete field identity",
                row + 1
            )));
        }
        let identity = (block_id.clone(), field_key.clone());
        if !seen_fields.insert(identity.clone()) {
            return Err(error(format!(
                "Workbook contains duplicate field {block_id}.{field_key}"
            )));
        }
        if !visible.contains(&identity) {
            return Err(error(format!(
                "Field {block_id}.{field_key} is not visible in the Data Table"
            )));
        }
        let title = text(row, 3);
        if !title.is_empty() && block_titles.get(&block_id).map_or(true, |t| t != &title) {
            let candidates = rename_candidates.entry(block_id.clone()).or_default();
            if candidates.is_empty() {
                rename_order.push(block_id.clone());
            }
            if !candidates.contains(&title) {
                candidates.push(title);
            }
        }
        let sample = samples.get(&identity).cloned().flatten();
        for (col, card_id) in &columns {
            let address = a1_address(row, *col);
            let make = |value: Option<CardStoredValue>, reset: bool| CardDataWorkbookUpdate {
                card_id: card_id.clone(),
                block_id: block_id.clone(),
                field_key: field_key.clone(),
                value,
                reset,
            };
            if let Some(formula) = formula_map.get(&(row, *col)) {
                if card_id == BLUEPRINT_CARD_ID {
                    return Err(error(format!(
                        "Blueprint cell {address} cannot contain an inherit formula"
                    )));
                }
                let clean: String = formula.chars().filter(|c| !c.is_whitespace()).collect();
                if normalize_formula(&clean) == format!("F{}", row + 1) {
                    append_update(&mut updates, &new_ids, &current, make(None, true));
                    continue;
                }
                return Err(error(format!("Unsupported formula in {address}")));
            }
            let data = cell(row, *col);
            let is_empty = match data {
                None | Some(Data::Empty) => true,
                Some(Data::String(s)) => s.is_empty(),
                Some(_) => false,
            };
            if card_id != BLUEPRINT_CARD_ID && is_empty {
                append_update(&mut updates, &new_ids, &current, make(None, true));
                continue;
            }
            let decoded = decode_cell(data.unwrap_or(&Data::Empty), sample.as_ref(), &address)?;
            append_update(&mut updates, &new_ids, &current, make(Some(decoded), false));
        }
    }
    let mut block_renames = Vec::new();
    for block_id in &rename_order {
        let candidates = &rename_candidates[block_id];
        if candidates.len() > 1 {
            return Err(error(format!(
                "Workbook contains conflicting names for Block {block_id}"
            )));
        }
        block_renames.push(CardBlockRename {
            block_id: block_id.clone(),
            previous_name: block_titles
                .get(block_id)
                .cloned()
                .unwrap_or_else(|| block_id.clone()),
            next_name: candidates.first().cloned().unwrap_or_default(),
        });
    }
    Ok(CardDataWorkbookImportResult {
        updates,
        block_renames,
        new_instances,
        warnings,
    })
}

fn append_update(
    updates: &mut Vec<CardDataWorkbookUpdate>,
    new_ids: &HashSet<String>,
    current: &HashMap<(String, String, String), &CardDataCell>,
    update: CardDataWorkbookUpdate,
) {
    if new_ids.contains(&update.card_id) {
        if !update.reset {
            updates.push(update);
        }
        return;
    }
    let key = (
        update.block_id.clone(),
        update.field_key.clone(),
        update.card_id.clone(),
    );
    let Some(current_cell) = current.get(&key) else {
        updates.push(update);
        return;
    };
    if update.reset {
        if current_cell.overridden {
            updates.push(update);
        }
        return;
    }
    let Some(value) = &update.value else { return };
    let equal = serde_json::to_string(&current_cell.value).unwrap_or_default()
        == serde_json::to_string(value).unwrap_or_default();
    if inherited_from_blueprint(current_cell) || !equal {
        updates.push(update);
    }
}

fn is_stored_value(value: &CardStoredValue) -> bool {
    match value {
        serde_json::Value::String(_) => true,
        serde_json::Value::Array(items) => items.iter().all(is_stored_value),
        serde_json::Value::Object(map) => map.values().all(is_stored_value),
        _ => false,
    }
}

pub(super) fn decode_cell(
    data: &Data,
    sample: Option<&CardStoredValue>,
    address: &str,
) -> Result<CardStoredValue, OcError> {
    match data {
        Data::Empty => Ok(CardStoredValue::String(String::new())),
        Data::String(s) => {
            let structured = matches!(
                sample,
                Some(&serde_json::Value::Array(_)) | Some(&serde_json::Value::Object(_))
            );
            if !structured {
                return Ok(CardStoredValue::String(s.clone()));
            }
            match serde_json::from_str::<CardStoredValue>(s) {
                Ok(parsed) if is_stored_value(&parsed) => Ok(parsed),
                _ => Err(error(format!("Cell {address} must contain valid JSON"))),
            }
        }
        Data::Int(i) => Ok(CardStoredValue::String(i.to_string())),
        Data::Float(f) => Ok(CardStoredValue::String(f.to_string())),
        Data::Bool(b) => Ok(CardStoredValue::String(b.to_string())),
        _ => Err(error(format!(
            "Cell {address} contains an unsupported value"
        ))),
    }
}

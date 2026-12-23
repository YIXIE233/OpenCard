use crate::OcWorkspaceSession;
use oc_domain::{Ack, EditOp, FieldAddr, Intent, project_json::parse_export_profile_json};
use oc_workspace::{ExportOptions, ExportPlanner, Session};
use serde_json::{Value, json};
use std::collections::BTreeSet;
mod layout;

fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}

fn number(v: &Value) -> f64 {
    v.as_f64()
        .or_else(|| text(v).trim_end_matches("mm").parse().ok())
        .unwrap_or_default()
}

fn visit(node: &Value, parent: &str, layers: &mut Vec<Value>, fields: &mut Value) {
    for child in node["children"].as_array().into_iter().flatten() {
        let block = &child["block"];
        let id = text(&block["id"]);
        if id.is_empty() {
            continue;
        }
        let mut layer = json!({
            "id":id, "label":block["name"].as_str().unwrap_or(id), "type":block["type"],
            "hidden":block["hidden"] == true, "locked":block["locked"] == true, "packaged":block["packaged"] == true
        });
        if let Some(extra) = block.get("additionalFieldDefinition").filter(|v| v.is_object()) {
            layer["additionalFieldDefinition"] = extra.clone();
        }
        if !parent.is_empty() {
            layer["parentId"] = json!(parent);
        }
        layers.push(layer);
        let keys: Vec<_> = block
            .as_object()
            .into_iter()
            .flatten()
            .filter(|(k, v)| !matches!(k.as_str(), "id" | "type" | "name") && !v.is_array() && !v.is_object())
            .map(|(k, _)| k)
            .collect();
        fields[id] = json!(keys);
        visit(block, id, layers, fields);
    }
}

// A custom block is edited on a synthetic face. Only the original block subtree
// goes back to the source, so the preview never changes the .ocblock file format.
pub fn card_view(session: &Session) -> Result<Session, String> {
    if session.target.family != oc_workspace::ResourceFamily::Block {
        return Ok(session.clone());
    }
    let source: Value = serde_json::from_slice(session.source().as_bytes()).map_err(|e| e.to_string())?;
    let block = source.get("block").unwrap_or(&source);
    let doc = json!({
        "type":"card-document", "id":"block-preview", "name":session.target.path, "version":"1.0.0",
        "width":"63", "height":"88", "instances":[],
        "faces":{"front":{"id":"front","type":"card-face","children":[{"block":block,
            "location":{"id":"preview-center","type":"simple-container-location","anchor":"cc","x":"0mm","y":"0mm"}}]},
            "back":{"id":"back","type":"card-face","children":[]}}
    });
    let src = oc_domain::source::Source::from_str(&doc.to_string()).map_err(|e| format!("{e:?}"))?;
    Ok(Session::new(
        session.id.clone(),
        session.epoch,
        session.target.clone(),
        src,
    ))
}

pub fn commit_block(live: &mut Session, card: &Session) -> Result<(), String> {
    let doc: Value = serde_json::from_slice(card.source().as_bytes()).map_err(|e| e.to_string())?;
    let root: Value = serde_json::from_slice(live.source().as_bytes()).map_err(|e| e.to_string())?;
    let children = doc["faces"]["front"]["children"].as_array().ok_or("Missing block")?;
    if children.len() != 1 || doc["instances"].as_array().is_some_and(|v| !v.is_empty()) {
        return Err("A custom block needs exactly one root and no card instances".into());
    }
    let path = if root.get("block").is_some() {
        vec!["block".into()]
    } else {
        Vec::new()
    };
    change(live, path, &children[0]["block"])
}

pub fn snapshot(root: &str, path: &str, face: &str) -> Result<String, String> {
    use oc_domain::SessionId;
    use oc_workspace::AddressAdapter;
    let adapter = AddressAdapter::new(root);
    let session = adapter.open(path, SessionId("comparison".into()), 0).map_err(|e| e.to_string())?;
    summary(&session, face)
}

pub fn summary(session: &Session, face: &str) -> Result<String, String> {
    let view = card_view(session)?;
    let doc: Value = serde_json::from_slice(view.source().as_bytes()).map_err(|e| e.to_string())?;
    let mut layers = vec![];
    let mut fields = json!({});
    let mut parents = json!({});
    for side in ["front", "back"] {
        let mut list = vec![];
        visit(&doc["faces"][side], "", &mut list, &mut fields);
        for item in &list {
            if let Some(parent) = item.get("parentId") {
                parents[text(&item["id"])] = parent.clone();
            }
        }
        if side == face {
            layers = list;
        }
    }
    let instances: Vec<_> = doc["instances"].as_array().into_iter().flatten().map(|v| {
        json!({
            "id":v["id"], "name":v["name"].as_str().unwrap_or(text(&v["id"])),
            "amount":if v["amount"].is_null() { 1.0 } else { number(&v["amount"]) },
            "excludeFromExport":v["excludeFromExport"] == true, "extends":v["extends"].as_array().cloned().unwrap_or_default()
        })
    }).collect();
    Ok(json!({
        "rev":session.revision().to_string(), "title":doc["name"].as_str().unwrap_or(&session.target.path),
        "fileName":std::path::Path::new(&session.target.path).file_name().and_then(|f| f.to_str()),
        "version":doc["version"].as_str().unwrap_or_default(),
        "widthMm":number(&doc["width"]), "heightMm":number(&doc["height"]), "face":face,
        "instances":instances, "layers":layers, "fields":fields, "parents":parents, "issues":[]
    })
    .to_string())
}

fn change(session: &mut Session, segments: Vec<String>, value: &Value) -> Result<(), String> {
    let ack = session.dispatch(Intent {
        session_id: session.id.clone(),
        session_epoch: session.epoch,
        base_rev: session.revision(),
        client_seq: session.revision().0 + 1,
        field: FieldAddr {
            source: session.target.path.clone(),
            segments,
        },
        op: EditOp::SetJson(value.to_string()),
    });
    match ack {
        Ack::Committed { .. } => Ok(()),
        Ack::Conflict(e) => Err(e.to_string()),
        Ack::Queued { .. } => Err("Edit queued".into()),
    }
}

fn update_children(container: &mut Value, action: &Value, seq: u64, frame: layout::Frame) -> Result<bool, String> {
    let ids = &action["ids"];
    let kind = text(&action["type"]);
    let parent = text(&action["parentId"]);
    if kind == "addBlock" && (parent == text(&container["id"]) || parent.is_empty() && container["type"] == "card-face")
    {
        let id = format!("block-{seq}");
        let ty = text(&action["blockType"]);
        let mut block = json!({"id":id,"type":ty,"name":ty,"width":"30mm","height":"15mm"});
        match ty {
            "text-block" => block["content"] = json!("Text"),
            "shape-block" => block["shape"] = json!("rectangle"),
            "simple-container-block" | "flow-container-block" => block["children"] = json!([]),
            _ => {}
        }
        let mut location = if container["type"] == "flow-container-block" {
            json!({"type":"flow-container-location","align":"center"})
        } else {
            json!({"type":"simple-container-location","anchor":"cc","x":"0mm","y":"0mm"})
        };
        location["id"] = json!(format!("location-{id}"));
        let item = json!({"block":block,"location":location});
        container["children"]
            .as_array_mut()
            .ok_or("Not a container")?
            .push(item);
        return Ok(true);
    }
    let Some(items) = container["children"].as_array_mut() else {
        return Ok(false);
    };
    let mut changed = false;
    for i in (0..items.len()).rev() {
        let id = items[i]["block"]["id"].clone();
        if !ids.as_array().is_some_and(|keys| keys.contains(&id)) {
            let child_frame = frame.child(&items[i]["block"]);
            changed |= update_children(&mut items[i]["block"], action, seq, child_frame)?;
            continue;
        }
        let count = items.len();
        let item = &mut items[i];
        let block = &mut item["block"];
        match text(&action["action"]) {
            "visibility" => block["hidden"] = json!(block["hidden"] != true),
            "lock" => block["locked"] = json!(block["locked"] != true),
            "package" => block["packaged"] = json!(block["packaged"] != true),
            "delete" => {
                items.remove(i);
            }
            "duplicate" => {
                let mut copy = item.clone();
                rename_copy(&mut copy, seq);
                items.insert(i + 1, copy);
            }
            "bring-forward" if i + 1 < count => items.swap(i, i + 1),
            "send-backward" if i > 0 => items.swap(i, i - 1),
            "center" | "center-cross-axis" | "fill-parent" | "fill-cross-axis" | "inset" | "outset" | "move" | "resize" =>
                frame.apply(item, action)?,
            "rotate" => block["rotation"] = json!((number(&block["rotation"]) + number(&action["delta"])).to_string()),
            _ => return Err("Unsupported layer operation or layer boundary".into()),
        }
        changed = true;
    }
    Ok(changed)
}

fn rename_copy(item: &mut Value, seq: u64) {
    for key in ["block", "location"] {
        item[key]["id"] = json!(format!("{}-{seq}", text(&item[key]["id"])));
    }
    for child in item["block"]["children"].as_array_mut().into_iter().flatten() {
        rename_copy(child, seq);
    }
}

fn take_layers(parent: &mut Value, ids: &[Value], out: &mut Vec<Value>) {
    if let Some(items) = parent["children"].as_array_mut() {
        let mut i = 0;
        while i < items.len() {
            if ids.contains(&items[i]["block"]["id"]) {
                out.push(items.remove(i));
            } else {
                take_layers(&mut items[i]["block"], ids, out);
                i += 1;
            }
        }
    }
}

fn place(parent: &mut Value, target: &str, position: &str, layers: &mut Vec<Value>) -> bool {
    let Some(items) = parent["children"].as_array_mut() else {
        return false;
    };
    if target.is_empty() {
        items.append(layers);
        return true;
    }
    for i in 0..items.len() {
        if items[i]["block"]["id"] == target {
            if position == "inside" {
                return place(&mut items[i]["block"], "", "", layers);
            }
            let at = i + usize::from(position == "after");
            items.splice(at..at, layers.drain(..));
            return true;
        }
        if place(&mut items[i]["block"], target, position, layers) {
            return true;
        }
    }
    false
}

pub fn edit(session: &mut Session, revision: &str, request: &str, clipboard: &mut Vec<Value>) -> Result<(), String> {
    if session.revision().to_string() != revision {
        return Err("Stale designer revision".into());
    }
    let action: Value = serde_json::from_str(request).map_err(|e| e.to_string())?;
    if session.target.family == oc_workspace::ResourceFamily::Block {
        let mut card = card_view(session)?;
        edit_card(&mut card, &action, clipboard)?;
        if card.revision().0 != 0 {
            commit_block(session, &card)?;
        }
        return Ok(());
    }
    edit_card(session, &action, clipboard)
}

fn edit_card(session: &mut Session, action: &Value, clipboard: &mut Vec<Value>) -> Result<(), String> {
    let mut doc: Value = serde_json::from_slice(session.source().as_bytes()).map_err(|e| e.to_string())?;
    let seq = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_micros() as u64;
    let kind = text(&action["type"]);
    if matches!(kind, "instance" | "amount" | "excludeFromExport") {
        let list = doc["instances"].as_array_mut().ok_or("Missing instances")?;
        let i = list
            .iter()
            .position(|v| v["id"] == action["id"])
            .ok_or("Unknown instance")?;
        if kind == "instance" {
            if action["action"] == "duplicate" {
                let mut copy = list[i].clone();
                copy["id"] = json!(format!("card-{seq}"));
                list.insert(i + 1, copy);
            } else {
                list.remove(i);
            }
        } else if kind == "amount" {
            list[i]["amount"] = json!(action["amount"].to_string());
        } else {
            list[i]["excludeFromExport"] = action["exclude"].clone();
        }
        return change(session, vec!["instances".into()], &doc["instances"]);
    }
    let face = text(&action["face"]);
    let frame = layout::Frame::document(&doc);
    let container = &mut doc["faces"][face];
    let op = text(&action["action"]);
    if kind == "exportBlock" {
        let mut layers = Vec::new();
        take_layers(container, &[action["id"].clone()], &mut layers);
        let item = layers.first().ok_or("Layer was not found")?;
        let file = json!({"block":item["block"],"fieldKeys":action["fieldKeys"]});
        let data = serde_json::to_vec_pretty(&file).map_err(|e| e.to_string())?;
        return crate::desktop::write(std::path::Path::new(text(&action["path"])), &data);
    }
    if op == "copy" {
        clipboard.clear();
        take_layers(
            container,
            action["ids"].as_array().ok_or("Missing selection")?,
            clipboard,
        );
        return Ok(());
    }
    if op == "paste" || kind == "moveBlocks" {
        let mut layers = vec![];
        let (target, position) = if op == "paste" {
            layers.clone_from(clipboard);
            for item in &mut layers {
                rename_copy(item, seq);
            }
            (text(&action["ids"][0]), "after")
        } else {
            let landing = &action["move"];
            take_layers(container, landing["keys"].as_array().ok_or("No layers")?, &mut layers);
            (text(&landing["targetKey"]), text(&landing["position"]))
        };
        if layers.is_empty() || !place(container, target, position, &mut layers) {
            return Err("Invalid layer destination".into());
        }
    } else if !update_children(container, action, seq, frame)? {
        return Err("Layer was not found".into());
    }
    change(
        session,
        vec!["faces".into(), face.into(), "children".into()],
        &container["children"],
    )
}

fn prepare(workspace: &OcWorkspaceSession, profile_json: &str) -> Result<oc_workspace::ExportPlan, String> {
    let mut profile = parse_export_profile_json("preview", profile_json).ok_or("Invalid export profile")?;
    let env = workspace.resource_env().ok_or("No project")?;
    let path = env.root().join(&profile.output.directory);
    profile.output.directory = path.to_string_lossy().into_owned();
    let opts = ExportOptions {
        profile,
        variables: Default::default(),
        dictionary: Default::default(),
    };
    ExportPlanner::prepare(&workspace.freeze_all()?, &opts).map_err(|e| format!("{e:?}"))
}

pub fn preview(workspace: &OcWorkspaceSession, profile: &str, index: usize) -> Result<String, String> {
    let plan = prepare(workspace, profile)?;
    let placement = |entry: &oc_workspace::ExportPlanEntry, x: f64, y: f64, w: f64, h: f64| {
        let face = if entry.face == oc_workspace::ExportFace::Back { "back" } else { "front" };
        json!({"source":entry.source_path,"instanceId":entry.instance_id,"face":face,"xMm":x,"yMm":y,"widthMm":w,"heightMm":h})
    };
    let (width, height, items) = if plan.sheets.is_empty() {
        let entry = plan.entries.get(index).ok_or("Missing preview entry")?;
        let item = placement(entry, 0., 0., entry.width_mm, entry.height_mm);
        (entry.width_mm, entry.height_mm, vec![item])
    } else {
        let page = plan.sheets.get(index).ok_or("Missing preview sheet")?;
        let items = page.placements.iter().map(|p| placement(&plan.entries[p.entry], p.x, p.y, p.width, p.height)).collect();
        (page.width, page.height, items)
    };
    Ok(json!({"widthMm":width,"heightMm":height,"items":items}).to_string())
}

pub fn plan(workspace: &OcWorkspaceSession, profile_json: &str) -> Result<String, String> {
    let plan = prepare(workspace, profile_json)?;
    let path = &plan.profile.output.directory;
    let count = if plan.sheets.is_empty() { plan.entries.len() } else { plan.sheets.len() };
    let docs: BTreeSet<_> = plan.entries.iter().map(|e| &e.source_path).collect();
    let cards: BTreeSet<_> = plan
        .entries
        .iter()
        .map(|e| (&e.source_path, &e.instance_id, e.copy_index))
        .collect();
    let files: BTreeSet<_> = plan.entries.iter().map(|e| &e.output_path).collect();
    Ok(json!({"documentCount":docs.len(),"cardCount":cards.len(),"fileCount":files.len(),
        "pageCount":plan.sheets.len(),"previewCount":count,"outputPath":path,
        "samplePaths":files.iter().take(5).collect::<Vec<_>>(),"issues":[]
    }).to_string())
}

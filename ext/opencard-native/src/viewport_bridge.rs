//! Native card/board stage handle (`OcCardViewportHandle`).
//!
//! Compiles a real `oc_render` proof from a `.ocdocument` file and a
//! `ProjectResourceEnv`, then rasterises 512px physical tiles on demand
//! (async, off the runtime thread). Pixels never cross into JS: tiles are
//! held as `crate::NativeFrame`s and TSX receives only numeric frame ids
//! plus JSON summaries/geometry. `.ocstate` boards render through the
//! painter's `draw_ocstate` on the same tile grid and camera maths.

mod board;
#[cfg(test)]
mod roundtrip;
mod tile;

use nsh_core::prelude::*;
use oc_domain::card::{CardDocument, CardFaceKey};
use oc_domain::geometry::{Point2D, Rect2D};
use oc_domain::ocstate::{OcstateScene, build_ocstate_scene};
use oc_render::scene::{BindingContext, CompileDiagnostic, Proof};
use oc_render::text::rich::RichMode;
use oc_workspace::ProjectResourceEnv;
use oc_workspace::export_runner::raster_bridge::{RenderResources, compile_proof, parse_document};
use serde_json::{Value, json};
use std::sync::Arc;
use tile::{TileMode, TileRect, render_card_tiles};

const DEFAULT_SCOPE: &str = "project";

fn face_key(face: &str) -> Result<CardFaceKey, String> {
    match face {
        "front" => Ok(CardFaceKey::Front),
        "back" => Ok(CardFaceKey::Back),
        other => Err(format!("unknown face '{other}' (want front|back)")),
    }
}

fn diag_text(diag: &CompileDiagnostic) -> String {
    match diag {
        CompileDiagnostic::CustomSourceUnavailable { block_id, source } => {
            format!("customSourceUnavailable:{block_id}:{source}")
        }
        CompileDiagnostic::CustomExpansionLimited { block_id, source } => {
            format!("customExpansionLimited:{block_id}:{source}")
        }
    }
}

fn open_env(root: &str) -> Result<ProjectResourceEnv, String> {
    if root.is_empty() {
        Ok(ProjectResourceEnv::new(""))
    } else {
        ProjectResourceEnv::open(root).map_err(|e| format!("resource env: {e:?}"))
    }
}

/// Compile + text-prepare one face proof from a parsed document.
fn compile_face(
    doc: &CardDocument,
    env: &ProjectResourceEnv,
    face: CardFaceKey,
    instance: Option<&str>,
) -> Result<Proof, String> {
    let proof = compile_proof(doc, face, instance, env, BindingContext::default())?;
    let port = RenderResources::new(env.clone());
    proof.prepare_text(&port, RichMode::Print)
}

#[class]
/// One card/board scene with generation-checked visible-region tiles.
pub struct OcCardViewportHandle {
    env: Option<ProjectResourceEnv>,
    doc: Option<CardDocument>,
    proof: Option<Proof>,
    other_proof: Option<(String, Proof)>,
    board: Option<Arc<OcstateScene>>,
    gate: Arc<tokio::sync::Semaphore>,
    board_selected: Option<String>,
    face: CardFaceKey,
    instance_id: Option<String>,
    scope: String,
    selected: Vec<String>,
    frames: Vec<crate::NativeFrame>,
    previous: Vec<crate::NativeFrame>,
    request: u64,
    generation: u64,
    closed: bool,
}

#[class]
impl OcCardViewportHandle {
    /// Load a `.ocdocument` card file, open the project resource env at
    /// `root`, compile and text-prepare the requested face. Returns a JSON
    /// summary {face,widthMm,heightMm,nodes,diagnostics,generation,...}.
    pub fn load_card(
        &mut self,
        path: String,
        root: String,
        face: String,
        instance: String,
        scope: String,
    ) -> Result<String, String> {
        if self.closed {
            return Err("viewport closed".to_string());
        }
        let bytes = std::fs::read(&path).map_err(|e| format!("read {path}: {e}"))?;
        let doc = parse_document(&bytes)?;
        let env = open_env(&root)?;
        self.install(doc, env, face, instance, scope)
    }

    /// Compile committed edits without saving to disk or copying source into JS.
    pub fn load_session(
        &mut self,
        workspace: Instance<crate::OcWorkspaceSession>,
        session_id: String,
        face: String,
        instance: String,
        scope: String,
    ) -> Result<String, String> {
        let (doc, env) = workspace.with(|s| -> Result<_, String> {
            let live = s.sessions.get(&session_id).ok_or("session closed")?;
            let view = crate::studio::card_view(live)?;
            Ok((parse_document(view.source().as_bytes())?, s.resource_env().unwrap_or_else(|| ProjectResourceEnv::new(""))))
        })?;
        self.install(doc, env, face, instance, scope)
    }

    /// Load a `.ocstate` board file and build its scene. Card state is
    /// cleared. `selected` is the initially selected entity id ("" = none).
    pub fn load_board(&mut self, path: String, root: String, selected: String, scope: String) -> Result<String, String> {
        if self.closed {
            return Err("viewport closed".to_string());
        }
        let text = std::fs::read_to_string(&path).map_err(|e| format!("read {path}: {e}"))?;
        self.install_board(text, root, selected, scope)
    }

    /// Render committed board changes without a temporary file or save.
    pub fn load_board_session(
        &mut self, workspace: Instance<crate::OcWorkspaceSession>, id: String, root: String, selected: String,
    ) -> Result<String, String> {
        let text = workspace.with(|ws| ws.sessions.get(&id).map(|s| String::from_utf8_lossy(s.source().as_bytes()).into_owned()));
        self.install_board(text.ok_or("Board closed")?, root, selected, "project".into())
    }

    fn install_board(&mut self, text: String, root: String, selected: String, scope: String) -> Result<String, String> {
        let document = board::parse_ocstate_document(&text)?;
        let scene = build_ocstate_scene(&document);
        self.env = Some(open_env(&root)?);
        self.board = Some(Arc::new(scene));
        self.board_selected = (!selected.is_empty()).then_some(selected);
        self.proof = None;
        self.other_proof = None;
        self.doc = None;
        self.selected.clear();
        self.frames.clear();
        self.previous.clear();
        self.scope = if scope.is_empty() { DEFAULT_SCOPE.into() } else { scope };
        self.generation = self.generation.wrapping_add(1);
        Ok(self.summary_json())
    }

    /// Switch the compiled face, reusing the prewarmed other-face proof when
    /// present. Bumps the generation so stale tile requests are discarded.
    pub fn set_face(&mut self, face: String) -> Result<String, String> {
        if self.closed {
            return Err("viewport closed".to_string());
        }
        let key = face_key(&face)?;
        if self.board.is_some() {
            return Err("board mode has no faces".to_string());
        }
        if key == self.face {
            return Ok(self.summary_json());
        }
        let cached = matches!(&self.other_proof, Some((name, _)) if name == &face);
        if cached {
            let (old_name, old_proof) = (self.face.as_str().to_string(), self.proof.take());
            let (new_name, new_proof) = self.other_proof.take().expect("cached face");
            debug_assert_eq!(new_name, face);
            self.proof = Some(new_proof);
            if let Some(old) = old_proof {
                self.other_proof = Some((old_name, old));
            }
        } else {
            let doc = self.doc.as_ref().ok_or("no card loaded")?;
            let env = self.env.as_ref().ok_or("no resource env")?;
            let new_proof = compile_face(doc, env, key, self.instance_id.as_deref())?;
            let old = self.proof.replace(new_proof);
            if let Some(old_proof) = old {
                self.other_proof = Some((self.face.as_str().to_string(), old_proof));
            }
        }
        self.face = key;
        self.generation = self.generation.wrapping_add(1);
        Ok(self.summary_json())
    }

    /// Compile the other face into the cache without switching, so a later
    /// `set_face` during a flip is a swap instead of a compile hitch.
    pub fn prewarm_face(&mut self, face: String) -> Result<String, String> {
        if self.closed {
            return Err("viewport closed".to_string());
        }
        let key = face_key(&face)?;
        if key == self.face {
            return Ok(json!({"prewarmed": face, "cached": true}).to_string());
        }
        if matches!(&self.other_proof, Some((name, _)) if name == &face) {
            return Ok(json!({"prewarmed": face, "cached": true}).to_string());
        }
        let doc = self.doc.as_ref().ok_or("no card loaded")?;
        let env = self.env.as_ref().ok_or("no resource env")?;
        let proof = compile_face(doc, env, key, self.instance_id.as_deref())?;
        self.other_proof = Some((face.clone(), proof));
        Ok(json!({"prewarmed": face, "cached": false}).to_string())
    }

    /// Replace the card selection (JSON array of node ids). Bumps generation
    /// while preserving the currently displayed tiles until the next split.
    pub fn set_selected(&mut self, ids_json: String) -> Result<String, String> {
        if self.closed {
            return Err("viewport closed".to_string());
        }
        let ids: Vec<String> = serde_json::from_str(&ids_json).map_err(|e| format!("selected ids: {e}"))?;
        self.selected = ids;
        self.generation = self.generation.wrapping_add(1);
        Ok(json!({"generation": self.generation, "selected": self.selected}).to_string())
    }

    /// Set/clear ("" clears) the selected board entity. Bumps generation.
    pub fn set_board_selected(&mut self, id: String) -> Result<String, String> {
        if self.closed {
            return Err("viewport closed".to_string());
        }
        self.board_selected = (!id.is_empty()).then_some(id);
        self.generation = self.generation.wrapping_add(1);
        Ok(self.summary_json())
    }

    /// Composite 512px tiles for the current camera. Async (blocking render
    /// off-thread). `generation` 0 means "current"; a stale generation
    /// returns empty frames instead of rendering. JSON: {frames:[ids],
    /// tiles:[{x,y,w,h}],generation,ppmPhys}.
    #[allow(clippy::too_many_arguments)]
    pub async fn tiles(
        this: Instance<Self>,
        view_w: f64,
        view_h: f64,
        dpr: f64,
        zoom: f64,
        pan_x: f64,
        pan_y: f64,
        generation: u64,
    ) -> Result<String, String> {
        render_tiles(this, TileMode::Composite, None, view_w, view_h, dpr, zoom, pan_x, pan_y, generation).await
    }

    /// Under/Active/Over split tiles for block drag: 3N frames, grouped as
    /// [under x N, active x N, over x N] in row-major tile order.
    #[allow(clippy::too_many_arguments)]
    pub async fn split_tiles(
        this: Instance<Self>,
        view_w: f64,
        view_h: f64,
        dpr: f64,
        zoom: f64,
        pan_x: f64,
        pan_y: f64,
        generation: u64,
    ) -> Result<String, String> {
        render_tiles(this, TileMode::Split, None, view_w, view_h, dpr, zoom, pan_x, pan_y, generation).await
    }

    /// Pixelated-plane tiles (nearest-sampled preview layer during gestures).
    #[allow(clippy::too_many_arguments)]
    pub async fn pixelated_tiles(
        this: Instance<Self>,
        view_w: f64,
        view_h: f64,
        dpr: f64,
        zoom: f64,
        pan_x: f64,
        pan_y: f64,
        generation: u64,
    ) -> Result<String, String> {
        render_tiles(this, TileMode::Pixelated, None, view_w, view_h, dpr, zoom, pan_x, pan_y, generation).await
    }

    /// Composite tiles with the active layer replayed under a world-mm drag
    /// matrix (canvas [a,b,c,d,e,f]) — the during-drag preview path.
    #[allow(clippy::too_many_arguments)]
    pub async fn drag_tiles(
        this: Instance<Self>,
        view_w: f64,
        view_h: f64,
        dpr: f64,
        zoom: f64,
        pan_x: f64,
        pan_y: f64,
        generation: u64,
        m_a: f64,
        m_b: f64,
        m_c: f64,
        m_d: f64,
        m_e: f64,
        m_f: f64,
    ) -> Result<String, String> {
        let motion = [m_a, m_b, m_c, m_d, m_e, m_f];
        let motion = motion.iter().all(|v| v.is_finite()).then_some(motion);
        render_tiles(this, TileMode::Drag, motion, view_w, view_h, dpr, zoom, pan_x, pan_y, generation).await
    }

    /// OBB hit test at a world-mm point (reverse paint order, clip-aware).
    /// JSON {id, index}; both null when nothing (or no card) is hit.
    pub fn hit_test(&self, x_mm: f64, y_mm: f64) -> String {
        let hit =
            self.proof.as_ref().and_then(|proof| oc_render::scene::hit_test(&proof.scene, Point2D::new(x_mm, y_mm)));
        let (id, index) = match hit {
            Some(i) => {
                let id = self.proof.as_ref().and_then(|p| p.scene.nodes.get(i)).map(|n| n.id.clone());
                (id, Some(i))
            }
            None => (None, None),
        };
        json!({"id": id, "index": index}).to_string()
    }

    /// SAT box-select over a world-mm rect. JSON {ids:[...]} in paint order.
    pub fn box_select(&self, x: f64, y: f64, w: f64, h: f64) -> String {
        if ![x, y, w, h].iter().all(|v| v.is_finite()) {
            return json!({"ids": []}).to_string();
        }
        let ids = match &self.proof {
            Some(proof) => {
                let rect = Rect2D { x, y, width: w.abs(), height: h.abs() };
                oc_render::scene::box_select(&proof.scene, rect)
                    .into_iter()
                    .filter_map(|i| proof.scene.nodes.get(i).map(|n| n.id.clone()))
                    .collect::<Vec<_>>()
            }
            None => Vec::new(),
        };
        json!({"ids": ids}).to_string()
    }

    /// Freeze the sibling/card snap targets once at gesture grant.
    pub fn snap_targets(&self) -> String {
        let Some(proof) = &self.proof else { return "[]".into() };
        let mut targets = vec![json!({"x":0,"y":0,"w":proof.scene.width,"h":proof.scene.height})];
        for node in &proof.scene.nodes {
            if node.visible && !self.selected.contains(&node.id) {
                let r = node.world_aabb;
                targets.push(json!({"x":r.x,"y":r.y,"w":r.width,"h":r.height}));
            }
        }
        Value::Array(targets).to_string()
    }

    /// Full layout geometry for one node id (matrices in canvas order).
    pub fn node_geometry(&self, id: String) -> Result<String, String> {
        let proof = self.proof.as_ref().ok_or("no card loaded")?;
        let node = proof.scene.node_by_id(&id).ok_or_else(|| format!("unknown node '{id}'"))?;
        let rect = node.local_rect;
        let aabb = node.world_aabb;
        let children: Vec<String> =
            node.children.iter().filter_map(|&i| proof.scene.nodes.get(i)).map(|c| c.id.clone()).collect();
        Ok(json!({
            "id": node.id,
            "parentIndex": node.parent_index,
            "parentId": node.parent_id,
            "localRect": {"x": rect.x, "y": rect.y, "width": rect.width, "height": rect.height},
            "worldMatrix": node.world_matrix,
            "inverseWorldMatrix": node.inverse_world_matrix,
            "worldAabb": {"x": aabb.x, "y": aabb.y, "width": aabb.width, "height": aabb.height},
            "obbCorners": node.obb_corners.iter().map(|p| json!({"x": p.x, "y": p.y})).collect::<Vec<_>>(),
            "rotationDeg": node.world_rotation_deg,
            "transformCenter": {"x": node.transform_center.x, "y": node.transform_center.y},
            "parentSize": {"width": node.parent_size.width, "height": node.parent_size.height},
            "clip": node.clip,
            "visible": node.visible,
            "zIndex": node.z_index,
            "children": children,
        })
        .to_string())
    }

    /// Mode/size/selection summary (same shape as the load_* results).
    pub fn scene_summary(&self) -> String {
        self.summary_json()
    }

    /// Lifecycle counters as JSON.
    pub fn stats(&self) -> String {
        json!({
            "closed": self.closed,
            "generation": self.generation,
            "frames": self.frames.len() + self.previous.len(),
            "hasProof": self.proof.is_some(),
            "hasBoard": self.board.is_some(),
            "nodes": self.proof.as_ref().map_or(0, |p| p.scene.nodes.len()),
        })
        .to_string()
    }

    /// Whether close has permanently released this viewport.
    pub fn is_closed(&self) -> bool {
        self.closed
    }

    /// Release everything (component unmount). Idempotent.
    pub fn close(&mut self) {
        self.clear_state();
        self.closed = true;
    }
}

impl OcCardViewportHandle {
    fn install(
        &mut self,
        doc: CardDocument,
        env: ProjectResourceEnv,
        face: String,
        instance: String,
        scope: String,
    ) -> Result<String, String> {
        if self.closed {
            return Err("viewport closed".into());
        }
        let key = face_key(&face)?;
        let proof = compile_face(&doc, &env, key, (!instance.is_empty()).then_some(instance.as_str()))?;
        self.clear_state();
        self.env = Some(env);
        self.doc = Some(doc);
        self.proof = Some(proof);
        self.face = key;
        self.instance_id = (!instance.is_empty()).then_some(instance);
        self.scope = if scope.is_empty() { DEFAULT_SCOPE.into() } else { scope };
        self.generation = self.generation.wrapping_add(1);
        Ok(self.summary_json())
    }

    pub(crate) fn new() -> Self {
        Self {
            env: None,
            doc: None,
            proof: None,
            other_proof: None,
            board: None,
            board_selected: None,
            face: CardFaceKey::Front,
            instance_id: None,
            scope: DEFAULT_SCOPE.to_string(),
            selected: Vec::new(),
            frames: Vec::new(),
            previous: Vec::new(),
            request: 0,
            gate: Arc::new(tokio::sync::Semaphore::new(1)),
            generation: 0,
            closed: false,
        }
    }

    fn clear_state(&mut self) {
        self.env = None;
        self.doc = None;
        self.proof = None;
        self.other_proof = None;
        self.board = None;
        self.board_selected = None;
        self.instance_id = None;
        self.selected.clear();
        self.frames.clear();
        self.previous.clear();
    }

    fn summary_json(&self) -> String {
        let (mode, width_mm, height_mm, nodes, diagnostics): (&str, f64, f64, usize, Vec<String>) =
            if let Some(proof) = &self.proof {
                (
                    "card",
                    proof.scene.width,
                    proof.scene.height,
                    proof.scene.nodes.len(),
                    proof.diagnostics.iter().map(diag_text).collect(),
                )
            } else if let Some(scene) = &self.board {
                let (w, h) = board::board_extent(scene);
                let issues = scene.issues.iter().map(|i| format!("{:?}", i.code)).collect();
                ("board", w, h, 0, issues)
            } else {
                ("empty", 0.0, 0.0, 0, Vec::new())
            };
        json!({
            "mode": mode,
            "face": self.face.as_str(),
            "widthMm": width_mm,
            "heightMm": height_mm,
            "nodes": nodes,
            "diagnostics": diagnostics,
            "generation": self.generation,
            "selected": self.selected,
            "boardSelected": self.board_selected,
        })
        .to_string()
    }
}

impl Drop for OcCardViewportHandle {
    fn drop(&mut self) {
        self.clear_state();
    }
}

/// Snapshot cloned out of the handle for the blocking render.
struct Snapshot {
    proof: Option<Proof>,
    board: Option<Arc<OcstateScene>>,
    env: Option<ProjectResourceEnv>,
    selected: Vec<String>,
    board_selected: Option<String>,
    scope: String,
    generation: u64,
}

fn tiles_json(frames: &[u32], rects: &[TileRect], generation: u64, ppm: f64) -> String {
    let tiles: Vec<Value> =
        rects.iter().map(|r| json!({"x": r.x_px, "y": r.y_px, "w": r.w, "h": r.h, "nearest": r.nearest})).collect();
    json!({"frames": frames, "tiles": tiles, "generation": generation, "ppmPhys": ppm}).to_string()
}

#[allow(clippy::too_many_arguments)]
async fn render_tiles(
    this: Instance<OcCardViewportHandle>,
    mode: TileMode,
    motion_mm: Option<[f64; 6]>,
    view_w: f64,
    view_h: f64,
    dpr: f64,
    zoom: f64,
    pan_x: f64,
    pan_y: f64,
    generation: u64,
) -> Result<String, String> {
    if ![view_w, view_h, dpr, zoom, pan_x, pan_y].iter().all(|v| v.is_finite())
        || !(0.1..=20.0).contains(&zoom)
        || !(0.25..=8.0).contains(&dpr)
        || !(0.0..=16384.0).contains(&(view_w * dpr))
        || !(0.0..=16384.0).contains(&(view_h * dpr))
        || (view_w * dpr + 2.0 * tile::TILE_PX as f64) * (view_h * dpr + 2.0 * tile::TILE_PX as f64) > 48_000_000.0
    {
        return Err("invalid or oversized viewport".into());
    }
    let snapshot = this.with(|handle| Snapshot {
        proof: handle.proof.clone(),
        board: handle.board.clone(),
        env: handle.env.clone(),
        selected: handle.selected.clone(),
        board_selected: handle.board_selected.clone(),
        scope: handle.scope.clone(),
        generation: handle.generation,
    });
    let current = snapshot.generation;
    if generation != 0 && generation != current {
        return Ok(tiles_json(&[], &[], current, tile::ppm_physical(zoom, dpr)));
    }
    let (request, gate) = this.with_mut(|s| {
        s.request = s.request.wrapping_add(1);
        (s.request, s.gate.clone())
    });
    let permit = gate.acquire_owned().await.map_err(|e| e.to_string())?;
    if this.with(|s| s.request != request || s.closed || s.generation != current) {
        return Ok(tiles_json(&[], &[], 0, tile::ppm_physical(zoom, dpr)));
    }
    let env = snapshot.env.ok_or("no resource env (load a card/board first)")?;
    let scope = snapshot.scope;
    let selected = snapshot.selected;
    let board_selected = snapshot.board_selected;
    let (proof, board) = (snapshot.proof, snapshot.board);
    let rendered = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        if let Some(scene) = &board {
            // Boards have no under/active/over split; every mode composites.
            board::render_board_tiles(
                scene,
                &env,
                &scope,
                board_selected.as_deref(),
                zoom,
                dpr,
                pan_x,
                pan_y,
                view_w,
                view_h,
            )
        } else if let Some(proof) = &proof {
            render_card_tiles(proof, &env, &scope, &selected, zoom, dpr, pan_x, pan_y, view_w, view_h, mode, motion_mm)
        } else {
            Err("nothing loaded".to_string())
        }
    })
    .await
    .map_err(|e| format!("viewport render task failed: {e}"))?;
    let (images, rects, ppm) = rendered?;
    let (frame_ids, current) = this.with_mut(|handle| {
        if handle.closed || current != handle.generation || handle.request != request {
            return (Vec::new(), 0);
        }
        // The outgoing face must survive the incoming face's first paint.
        handle.previous = std::mem::take(&mut handle.frames);
        handle.frames = images.into_iter().map(crate::NativeFrame::new).collect();
        let ids = handle.frames.iter().map(|f| f.id()).collect::<Vec<u32>>();
        (ids, handle.generation)
    });
    Ok(tiles_json(&frame_ids, &rects, current, ppm))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_handle_starts_empty_and_face_roundtrips() {
        let handle = OcCardViewportHandle::new();
        let summary: Value = serde_json::from_str(&handle.scene_summary()).unwrap();
        assert_eq!(summary["mode"], "empty");
        assert_eq!(summary["face"], "front");
        assert_eq!(face_key("back"), Ok(CardFaceKey::Back));
        assert!(face_key("middle").is_err());
    }

    #[test]
    fn closed_handle_rejects_loads_and_reports_stats() {
        let mut handle = OcCardViewportHandle::new();
        handle.close();
        assert!(handle.is_closed());
        assert!(handle.load_card("x".into(), "".into(), "front".into(), "".into(), "".into()).is_err());
        let stats: Value = serde_json::from_str(&handle.stats()).unwrap();
        assert_eq!(stats["closed"], true);
        assert_eq!(stats["hasProof"], false);
    }

    #[test]
    fn hit_and_box_on_empty_handle_are_null_safe() {
        let handle = OcCardViewportHandle::new();
        let hit: Value = serde_json::from_str(&handle.hit_test(1.0, 2.0)).unwrap();
        assert!(hit["id"].is_null() && hit["index"].is_null());
        let selected: Value = serde_json::from_str(&handle.box_select(0.0, 0.0, 10.0, 10.0)).unwrap();
        assert_eq!(selected["ids"], json!([]));
        let nan: Value = serde_json::from_str(&handle.box_select(f64::NAN, 0.0, 1.0, 1.0)).unwrap();
        assert_eq!(nan["ids"], json!([]));
    }
}

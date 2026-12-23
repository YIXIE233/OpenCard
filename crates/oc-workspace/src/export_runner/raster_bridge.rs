//! Shared read projection: the editable Source stays in the session, never in JS.
use super::*;
use crate::ProjectResourceEnv;
use oc_domain::{OcError, TriField, card::*, ocstate::OcstateArrange};
use oc_render::{
    FontAssetRef, ImageAssetRef, RenderResourcePort, RgbaImage,
    export::{imposition as imp, pdf_writer, png},
    font::{FontVault, vault},
    scene::{BindingContext, Proof, compile_card_with_limits},
    text::rich::{FontFace, FontRequest, RichMode},
};
use resvg::tiny_skia::{Pixmap, PixmapPaint, Transform};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
};

fn scalar(v: &Value) -> Option<String> {
    match v {
        Value::String(s) => Some(s.clone()),
        Value::Number(_) | Value::Bool(_) => Some(v.to_string()),
        _ => None,
    }
}

fn field(v: &Value, name: &str, default: &str) -> String {
    scalar(&v[name]).unwrap_or_else(|| default.into())
}

fn stored(v: &Value) -> CardStoredValue {
    match v {
        Value::Object(fields) => CardStoredValue::Object(fields.iter().map(|(k, v)| (k.clone(), stored(v))).collect()),
        Value::Array(items) => CardStoredValue::Array(items.iter().map(stored).collect()),
        _ => scalar(v).unwrap_or_default().into(),
    }
}

fn block(v: &Value) -> Result<CardBlock, String> {
    use BlockKind::*;
    let kinds = [Text, Image, QrCode, Shape, Slot, SimpleContainer, FlowContainer, Custom];
    let kind = kinds
        .into_iter()
        .find(|k| v["type"] == k.as_str())
        .ok_or_else(|| format!("unknown block type: {}", v["type"]))?;
    let mut b = CardBlock::defaults(kind);
    for (k, val) in v.as_object().ok_or("invalid block")? {
        if k != "children" && !val.is_null() {
            b.fields.insert(k.clone(), stored(val));
        }
    }
    b.children = children(v)?;
    Ok(b)
}

fn array<'a>(v: &'a Value, key: &str) -> Result<&'a [Value], String> {
    match v.get(key) {
        None => Ok(&[]),
        Some(Value::Array(a)) => Ok(a),
        _ => Err(format!("invalid {key}")),
    }
}

fn children(v: &Value) -> Result<Vec<LocatedBlock>, String> {
    array(v, "children")?
        .iter()
        .map(|item| {
            let p = &item["location"];
            let id = field(p, "id", "");
            let location = if p["type"] == "flow-container-location" {
                ChildLocation::Flow { id, index: field(p, "index", "0"), align: field(p, "align", "start") }
            } else {
                ChildLocation::Simple {
                    id,
                    anchor: field(p, "anchor", "cc"),
                    x: field(p, "x", "0"),
                    y: field(p, "y", "0"),
                }
            };
            Ok(LocatedBlock { block: block(&item["block"])?, location })
        })
        .collect()
}

/// Only renderable fields are projected. Explicit null resets an inherited value.
pub fn parse_document(bytes: &[u8]) -> Result<CardDocument, String> {
    let v: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if !v["faces"].is_object() {
        return Err("missing card faces".into());
    }
    let mut doc = CardDocument {
        id: field(&v, "id", ""),
        version: field(&v, "version", "1.0.0"),
        name: scalar(&v["name"]),
        description: scalar(&v["description"]),
        notes: scalar(&v["notes"]),
        width: field(&v, "width", "63"),
        height: field(&v, "height", "88"),
        bleed: scalar(&v["bleed"]),
        dpi: scalar(&v["dpi"]).and_then(|s| s.parse().ok()),
        ..Default::default()
    };
    for (key, face) in &mut doc.faces {
        let raw = &v["faces"][key.as_str()];
        face.id = field(raw, "id", "");
        face.background = field(raw, "background", "#FFFFFF");
        face.children = children(raw)?;
    }
    let mut ids = HashSet::new();
    for i in array(&v, "instances")? {
        let id = i["id"].as_str().ok_or("missing instance id")?;
        if !ids.insert(id) {
            return Err(format!("duplicate instance {id}"));
        }
        let mut data = BlockOverrides::new();
        for (target, fields) in i["data"].as_object().into_iter().flatten() {
            for (k, val) in fields.as_object().ok_or("invalid instance overrides")? {
                let value = if val.is_null() { TriField::ExplicitNull } else { TriField::Present(stored(val)) };
                data.entry(target.clone()).or_default().insert(k.clone(), value);
            }
        }
        doc.instances.push(CardInstanceRecord {
            id: id.into(),
            name: field(i, "name", ""),
            amount: field(i, "amount", "1"),
            extends: match &i["extends"] {
                Value::Array(a) => a.iter().filter_map(scalar).collect(),
                v => scalar(v).into_iter().collect(),
            },
            exclude_from_export: scalar(&i["excludeFromExport"]),
            data,
        });
    }
    Ok(doc)
}

pub fn compile_proof(
    doc: &CardDocument,
    face: CardFaceKey,
    instance_id: Option<&str>,
    env: &ProjectResourceEnv,
    bindings: BindingContext,
) -> Result<Proof, String> {
    let instance = instance_id
        .map(|id| doc.instances.iter().find(|i| i.id == id).ok_or_else(|| format!("no instance {id}")))
        .transpose()?;
    Ok(compile_card_with_limits(doc, face, instance, "project", bindings, |source, scope| {
        let (package, key) = source.split_once('#').unwrap_or((scope.strip_prefix("package:").unwrap_or(""), source));
        let (bytes, next) = if !package.is_empty() {
            (env.read_project_path(&format!("{package}#{key}")).ok()?, format!("package:{package}"))
        } else if key.ends_with(".ocblock") {
            (env.read_project_path(key).ok()?, "project".into())
        } else {
            let (set, key) = key.split_once(':').or_else(|| key.split_once('/'))?;
            (env.block_bytes(set, key).ok()?, "project".into())
        };
        let v: Value = serde_json::from_slice(&bytes).ok()?;
        Some((block(v.get("block").unwrap_or(&v)).ok()?, next))
    }, env.custom_block_limits))
}

struct Resident {
    face: FontFace,
    coverage: HashSet<u32>,
}

impl Resident {
    fn load(bytes: Arc<[u8]>, index: u32) -> Option<Self> {
        let coverage = vault::cmap_mappings(&bytes, index)
            .ok()?
            .into_iter()
            .filter(|entry| entry.glyph_id != 0)
            .map(|entry| entry.codepoint)
            .collect();
        Some(Self { face: FontFace::new(bytes, index), coverage })
    }
    fn covers(&self, s: &str) -> bool {
        s.chars().all(|c| matches!(c as u32, 0x200d | 0xfe00..=0xfe0f) || self.coverage.contains(&(c as u32)))
    }
}

#[derive(Default)]
struct Fonts {
    project: HashMap<FontAssetRef, Resident>,
    fallback: Vec<Resident>,
}

/// No installation or process-global font names. Reuse resident bytes across the job.
pub struct RenderResources {
    env: ProjectResourceEnv,
    fonts: Mutex<Fonts>,
}

impl RenderResources {
    pub fn new(env: ProjectResourceEnv) -> Self {
        Self { env, fonts: Mutex::default() }
    }
}

impl RenderResourcePort for RenderResources {
    fn image(&self, asset: &ImageAssetRef) -> Result<RgbaImage, OcError> {
        if let Some((set, key)) = asset.key.split_once(':').filter(|(set, key)| {
            !set.contains('/') && !key.starts_with('/') && !key.starts_with('\\') && !set.eq_ignore_ascii_case("data")
        }) {
            return self.env.icon(&asset.scope, set, key, None, None);
        }
        self.env.image(asset)
    }

    fn font_bytes(&self, asset: &FontAssetRef) -> Result<Arc<[u8]>, OcError> {
        self.env.font_bytes(asset)
    }

    fn font_face(&self, scope: &str, r: &FontRequest<'_>) -> Option<FontFace> {
        let mut fonts = self.fonts.lock().ok()?;
        if !r.family.is_empty() {
            let weight = match r.weight {
                vault::FontWeight::Light => FontWeight::Light,
                vault::FontWeight::Normal => FontWeight::Normal,
                vault::FontWeight::Bold => FontWeight::Bold,
            };
            let style = if r.italic { FontStyle::Italic } else { FontStyle::Upright };
            let paths = self
                .env
                .font_sources(r.family, weight, style, r.grapheme.chars().next())
                .unwrap_or_else(|_| vec![r.family.into()]);
            for key in paths {
                let asset = FontAssetRef { scope: scope.into(), key, face_index: 0 };
                if !fonts.project.contains_key(&asset)
                    && let Some(face) = self.font_bytes(&asset).ok().and_then(|b| Resident::load(b, 0))
                {
                    fonts.project.insert(asset.clone(), face);
                }
                if let Some(hit) = fonts.project.get(&asset).filter(|f| f.covers(r.grapheme)) {
                    return Some(hit.face.clone());
                }
            }
        }
        if let Some(hit) = fonts.fallback.iter().find(|f| f.covers(r.grapheme)) {
            return Some(hit.face.clone());
        }
        let mut vault = FontVault::new(1);
        vault.enable_private_system_fallback();
        let face = vault
            .resolve_cluster(r.grapheme, &[], None)
            .matched
            .and_then(|key| Resident::load(vault.get(&key)?, key.face_index))
            .or_else(|| {
                Resident::load(Arc::from(&include_bytes!("../../../../assets/fonts/JetBrainsMono-numeric.ttf")[..]), 0)
                    .filter(|f| f.covers(r.grapheme))
            })?;
        let result = face.face.clone();
        fonts.fallback.push(face);
        Some(result)
    }
}

pub struct OcRenderPageRasterizer {
    resources: RenderResources,
    bindings: BindingContext,
    documents: Mutex<HashMap<blake3::Hash, Arc<CardDocument>>>,
}

impl OcRenderPageRasterizer {
    pub fn new(env: ProjectResourceEnv, bindings: BindingContext) -> Self {
        Self { resources: RenderResources::new(env), bindings, documents: Mutex::default() }
    }

    fn proof(&self, freeze: &CommittedFreeze, entry: &ExportPlanEntry) -> Result<Proof, String> {
        let source = freeze.sources().get(&entry.source_path).ok_or("missing frozen document")?;
        let digest = blake3::hash(source.as_bytes());
        let mut docs = self.documents.lock().map_err(|_| "document cache unavailable")?;
        let doc = if let Some(cached) = docs.get(&digest) {
            cached.clone()
        } else {
            let parsed = Arc::new(parse_document(source.as_bytes())?);
            docs.insert(digest, parsed.clone());
            parsed
        };
        drop(docs);
        compile_proof(&doc, entry.face, entry.instance_id.as_deref(), &self.resources.env, self.bindings.clone())?
            .prepare_text(&self.resources, RichMode::Print)
    }

    /// Use the renderer's streaming writer for imposed pages. The legacy runner
    /// accepts already encoded pages and remains the image/object commit path.
    pub fn export(
        &self,
        runner: &ExportRunner,
        freeze: &CommittedFreeze,
        options: &ExportOptions,
        cancel: &CancelToken,
        job: &str,
    ) -> Result<ExportReport, String> {
        let plan = ExportPlanner::prepare(freeze, options).map_err(|e| format!("{e:?}"))?;
        let ExportRule::Pdf { dpi, .. } = plan.profile.rule else {
            return runner.run(freeze, &plan, self, cancel, job);
        };
        let path = &plan.entries[0].output_path;
        let total = plan.sheets.len();
        let mut report = ExportReport { total, completed: 0, cancelled: cancel.is_cancelled() };
        if report.cancelled || (plan.profile.output.conflict == ExportOutputConflict::Skip && path.exists()) {
            return Ok(report);
        }
        let mut temp = temporary(path)?;
        let mut writer = pdf_writer::oc_pdf_stream_writer(temp.as_file_mut()).map_err(io_error)?;
        for sheets in plan.sheets.chunks(EXPORT_MAX_IN_FLIGHT) {
            let _permit = runner.permits.try_acquire_many(sheets.len() as u32).map_err(|_| "export runner busy")?;
            let pages: Vec<_> = runner.pool.install(|| {
                sheets.par_iter().map(|s| self.rasterize(freeze, &plan, ExportPage::Sheet(s), cancel)).collect()
            });
            for (sheet, page) in sheets.iter().zip(pages) {
                if cancel.is_cancelled() {
                    report.cancelled = true;
                    return Ok(report);
                }
                let size = sheet_size(sheet, dpi)?;
                writer.add_page(sheet.width, sheet.height, size.width, size.height, &page?.encoded).map_err(io_error)?;
                report.completed += 1;
                if let Some(events) = &runner.events {
                    let _ = events.publish_progress(LatestProgress {
                        job_id: job.into(),
                        completed: report.completed as u64,
                        total: total as u64,
                    });
                }
            }
        }
        writer.finish().map_err(io_error)?;
        persist(temp, path, cancel)?;
        report.cancelled = cancel.is_cancelled();
        Ok(report)
    }
}

fn sheet_size(s: &Sheet, dpi: f64) -> Result<png::PixelSize, String> {
    png::face_pixel_size(png::FaceExportSize { width_mm: s.width, height_mm: s.height, bleed_mm: 0., dpi })
        .map_err(|e| e.to_string())
}

fn slots(proof: &Proof) -> Vec<(String, Option<OcstateLayoutSlot>)> {
    let round = |x: f64| (x * 1000.).round() / 1000.;
    let mut slots = Vec::new();
    for (index, block) in proof.blocks.iter().enumerate().filter(|(_, b)| b.kind == BlockKind::Slot) {
        let Some(CardStoredValue::String(name)) = block.fields.get("slot") else {
            continue;
        };
        let r = proof.scene.nodes[index].world_aabb;
        let row = block.fields.get("arrange") == Some(&"row".into());
        let layout = proof.scene.paint_order.contains(&index).then(|| OcstateLayoutSlot {
            x: round(r.x),
            y: round(r.y),
            w: round(r.width),
            h: round(r.height),
            arrange: Some(if row { OcstateArrange::Row } else { OcstateArrange::Stack }),
        });
        slots.push((name.clone(), layout));
    }
    slots
}

fn decorate(
    pix: &mut Pixmap,
    dpi: f64,
    resources: &RenderResources,
    mark: Option<&ExportWatermark>,
    regions: &[Option<ExportRegion>],
) -> Result<(), String> {
    let scale = (dpi / 25.4) as f32;
    let (w, h) = (pix.width() as f32 / scale, pix.height() as f32 / scale);
    let base = Transform::from_scale(scale, scale);
    for (i, region) in regions.iter().enumerate() {
        let Some(r) = region.as_ref().filter(|r| !r.content.is_empty()) else {
            continue;
        };
        let mut b = CardBlock::defaults(BlockKind::Text);
        b.fields.insert("textAlign".into(), format!("{:?}", r.text_align).to_lowercase().into());
        b.fields.insert("verticalAlign".into(), format!("{:?}", r.vertical_align).to_lowercase().into());
        let layout =
            oc_render::painter::layout_text_block(&b, &r.content, w / 3., h / 3., resources, "project", RichMode::Print)?;
        let trans = base.pre_translate((i % 3) as f32 * w / 3., (i / 3) as f32 * h / 3.);
        oc_render::paint_text_block(pix, trans, &layout, resources, "project", "");
    }
    if let Some(m) = mark.filter(|m| m.enabled && !m.text.is_empty()) {
        let mut b = CardBlock::defaults(BlockKind::Text);
        b.fields.insert("fontSize".into(), format!("{}mm", m.size).into());
        b.fields.insert("color".into(), m.color.clone().into());
        let step = match m.density {
            ExportWatermarkDensity::Sparse => 16.,
            ExportWatermarkDensity::Normal => 10.,
            ExportWatermarkDensity::Dense => 6.,
        } * m.size.max(1.) as f32;
        let mut overlay = Pixmap::new(pix.width(), pix.height()).ok_or("watermark allocation")?;
        let layout =
            oc_render::painter::layout_text_block(&b, &m.text, step, step / 2., resources, "project", RichMode::Print)?;
        for y in 0..(2. * h / step).ceil() as i32 {
            for x in 0..(w / step).ceil() as i32 {
                let t = base.pre_translate(x as f32 * step, (y + 1) as f32 * step / 2.).pre_rotate(m.angle as f32);
                oc_render::paint_text_block(&mut overlay, t, &layout, resources, "project", "");
            }
        }
        let paint = PixmapPaint { opacity: m.opacity as f32, ..Default::default() };
        pix.draw_pixmap(0, 0, overlay.as_ref(), &paint, Transform::identity(), None);
    }
    Ok(())
}

impl PageRasterizer for OcRenderPageRasterizer {
    fn rasterize(
        &self,
        freeze: &CommittedFreeze,
        plan: &ExportPlan,
        page: ExportPage<'_>,
        cancel: &CancelToken,
    ) -> Result<RasterizedPage, String> {
        if cancel.is_cancelled() {
            return Err("cancelled".into());
        }
        let render = |entry: &ExportPlanEntry, proof: &Proof, dpi| {
            png::render_face(proof, &self.resources, dpi, entry.bleed_mm, false).map_err(|e| e.to_string())
        };
        match (page, &plan.profile.rule) {
            (ExportPage::Image(e), ExportRule::Images { format, quality, dpi, .. }) => {
                let proof = self.proof(freeze, e)?;
                let mut pix = render(e, &proof, *dpi)?;
                decorate(&mut pix, *dpi, &self.resources, e.watermark.as_ref(), &[])?;
                let size = png::PixelSize { width: pix.width(), height: pix.height() };
                let rgba = png::pixmap_rgba(&pix);
                let encoded = match format {
                    ExportImageFormat::Png => png::encode_png_rgba(&rgba, size),
                    ExportImageFormat::Jpeg => png::encode_jpeg_rgba(&rgba, size, (quality * 100.).round() as u8),
                }
                .map_err(|e| e.to_string())?;
                Ok(RasterizedPage { encoded, slots: slots(&proof) })
            }
            (ExportPage::Sheet(s), ExportRule::Pdf { dpi, .. }) => {
                let size = sheet_size(s, *dpi)?;
                let mut images = HashMap::new();
                let mut placements = Vec::new();
                for p in &s.placements {
                    if cancel.is_cancelled() {
                        return Err("cancelled".into());
                    }
                    let e = plan.entries.get(p.entry).ok_or("invalid sheet placement")?;
                    if let std::collections::hash_map::Entry::Vacant(slot) = images.entry(p.entry) {
                        slot.insert(render(e, &self.proof(freeze, e)?, *dpi)?);
                    }
                    placements.push(imp::Placement {
                        entry_index: p.entry,
                        x_mm: p.x,
                        y_mm: p.y,
                        width_mm: p.width,
                        height_mm: p.height,
                        bleed_mm: e.bleed_mm,
                    });
                }
                let page = imp::SheetPage {
                    width_mm: s.width,
                    height_mm: s.height,
                    placements,
                    crop_marks: s.crop_marks.iter().map(|&[x1, y1, x2, y2]| imp::CropMark { x1, y1, x2, y2 }).collect(),
                };
                let mut pix = imp::compose_export_page(&page, &images, *dpi).map_err(|e| e.to_string())?;
                drop(images);
                decorate(&mut pix, *dpi, &self.resources, s.watermark.as_ref(), &s.regions)?;
                let encoded = png::encode_jpeg_rgba(pix.data(), size, 95).map_err(|e| e.to_string())?;
                Ok(RasterizedPage { encoded, slots: vec![] })
            }
            _ => Err("page type does not match export profile".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_domain::{DocRev, source::Source};
    use oc_render::pdf::PdfDocument;

    #[test]
    fn exported_object_has_two_real_jpegs_and_a_live_slot() {
        let dir = tempfile::tempdir().unwrap();
        let raw = r##"{
            "id":"card","width":"20","height":"20","name":"object",
            "faces":{"front":{"id":"front","background":"#ffff00","children":[
                {"location":{"id":"loc","anchor":"lt","x":"2","y":"3"},
                 "block":{"type":"slot-block","id":"block","slot":"hand","width":"10","height":"12","arrange":"row"}}
            ]},"back":{"id":"back","background":"#00ffff"}}
        }"##;
        let snap = CommittedFreeze::new(DocRev(1), [("hand.ocdocument".into(), Source::from_str(raw).unwrap())].into());
        let painter = OcRenderPageRasterizer::new(ProjectResourceEnv::new(dir.path()), BindingContext::default());
        let mut opts = ExportOptions::default();
        opts.profile.output.directory = dir.path().to_string_lossy().into_owned();
        opts.profile.rule = ExportRule::Images {
            file_name: "tutorial".into(),
            kind: ExportImageRuleKind::Objects,
            format: ExportImageFormat::Jpeg,
            quality: 0.9,
            faces: ExportFaces::Both,
            dpi: 96.,
        };
        let runner = ExportRunner::new(None).unwrap();
        let cancel = CancelToken::default();
        let plan = ExportPlanner::prepare(&snap, &opts).unwrap();
        assert_eq!(painter.export(&runner, &snap, &opts, &cancel, "objects").unwrap().completed, 2);
        let obj = fs::read_to_string(&plan.objects[0].output_path).unwrap();
        assert!(obj.contains("hand") && obj.contains("row"), "{obj}");
        for entry in plan.entries {
            let bytes = fs::read(&entry.output_path).unwrap();
            assert_eq!(image::guess_format(&bytes).unwrap(), image::ImageFormat::Jpeg);
            assert_eq!(image::load_from_memory(&bytes).unwrap().width(), 76);
        }
    }

    #[test]
    fn tutorial_png_and_duplex_300dpi_hayro_roundtrip() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../assets/resources/templates/tutorial/content");
        let file = "四色数字牌.ocdocument";
        let raw = fs::read_to_string(root.join(file)).unwrap();
        let snap = CommittedFreeze::new(DocRev(42), [(file.into(), Source::from_str(&raw).unwrap())].into());
        let painter = OcRenderPageRasterizer::new(ProjectResourceEnv::new(root), BindingContext::default());
        let runner = ExportRunner::new(None).unwrap();
        let cancel = CancelToken::default();
        let dir = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::default();
        opts.profile.output.directory = dir.path().to_string_lossy().into_owned();
        opts.profile.selection = ExportSelection::Blueprint;
        if let ExportRule::Images { faces, file_name, .. } = &mut opts.profile.rule {
            *faces = ExportFaces::Front;
            *file_name = "tutorial".into();
        }
        assert_eq!(painter.export(&runner, &snap, &opts, &cancel, "png").unwrap().completed, 1);
        let png = image::open(dir.path().join("tutorial.png")).unwrap().to_rgb8();
        assert_eq!(png.dimensions(), (744, 1039));
        assert_eq!(png.get_pixel(100, 250).0, [215, 38, 0]);
        assert_eq!(png.get_pixel(5, 5).0, [255; 3]);
        opts.profile.selection = ExportSelection::Instances;
        opts.profile.rule = ExportRule::Pdf {
            file_name: "tutorial".into(),
            dpi: 300.,
            faces: ExportFaces::Both,
            use_amount: false,
            paper: ExportPaper { duplex: PaperDuplex::LongEdge, ..create_export_paper() },
        };
        let report = painter.export(&runner, &snap, &opts, &cancel, "pdf").unwrap();
        assert_eq!((report.completed, report.cancelled), (2, false));
        let bytes = fs::read(dir.path().join("tutorial.pdf")).unwrap();
        let header = b"/Width 2480 /Height 3508";
        assert_eq!(bytes.windows(header.len()).filter(|b| *b == header).count(), 2);
        let pdf = PdfDocument::open(bytes).unwrap();
        assert_eq!(pdf.page_count(), 2);
        for n in 0..2 {
            let size = pdf.page_size(n).unwrap();
            assert!((size.width_pt - 595.276).abs() < 0.01 && (size.height_pt - 841.890).abs() < 0.01);
            let page = pdf.render_page(n, 0.5, 1.).unwrap();
            let colored =
                |r: usize, g: usize| page.pixels.chunks_exact(4).filter(|c| c[r] > c[g].saturating_add(70)).count();
            assert!(colored(0, 1) > 500, "missing red ink on page {n}");
            if n == 0 {
                assert!(colored(2, 0) > 500 && colored(1, 0) > 500, "instance overrides missing");
            } else {
                assert_eq!(colored(2, 0), 0);
            }
        }
    }
}

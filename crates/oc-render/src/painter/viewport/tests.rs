use super::*;
use crate::FontAssetRef;
use crate::scene::compile_face;
use crate::{ImageAssetRef, RgbaImage};
use oc_domain::card::{CardFace, CardStoredValue, ChildLocation, LocatedBlock};
use std::sync::Arc;

struct EmptyPort;
impl RenderResourcePort for EmptyPort {
    fn font_bytes(&self, _: &FontAssetRef) -> Result<Arc<[u8]>, oc_domain::OcError> {
        Err(oc_domain::OcError {
            code: "missing",
            message: "font".into(),
        })
    }
    fn image(&self, _: &ImageAssetRef) -> Result<RgbaImage, oc_domain::OcError> {
        Err(oc_domain::OcError {
            code: "missing",
            message: "image".into(),
        })
    }
}

fn shape(id: &str, x: &str, y: &str, fill: &str) -> LocatedBlock {
    let mut block = CardBlock::defaults(BlockKind::Shape);
    for (key, value) in [
        ("id", id),
        ("width", "70mm"),
        ("height", "55mm"),
        ("rotation", "13"),
        ("fill", fill),
        ("strokeWidth", "1.2mm"),
        ("stroke", "#282838"),
    ] {
        block
            .fields
            .insert(key.into(), CardStoredValue::String(value.into()));
    }
    LocatedBlock {
        block,
        location: ChildLocation::Simple {
            id: id.into(),
            anchor: "lt".into(),
            x: x.into(),
            y: y.into(),
        },
    }
}

fn scene() -> Proof {
    let face = CardFace {
        id: "front".into(),
        background: "#f0f0f0".into(),
        children: vec![
            shape("a", "8mm", "12mm", "#d02040"),
            shape("b", "95mm", "87mm", "#2040d0"),
            shape("c", "165mm", "35mm", "#20a060"),
        ],
    };
    compile_face(&face, 260.0, 210.0)
}

#[test]
fn whole_and_stitched_512_tiles_are_byte_exact() {
    let port = FixturePort::new();
    let proof = rich_scene()
        .prepare_text(&port, crate::text::rich::RichMode::Print)
        .unwrap();
    let text = &proof.text[&proof.places["title"].node_index];
    assert!(!text.glyphs.is_empty());
    assert!(text.glyphs[0].style.shadow.is_some());
    assert_eq!(text.atoms.len(), 2);
    let renderer = ViewportRenderer::new(101.6, 1.0)
        .unwrap()
        .with_editor_overlays(true);
    let width = 1024;
    let height = 827;
    let whole = renderer
        .render_tile(&proof, &port, "project", 0, 0, width, height, &[])
        .unwrap()
        .composite()
        .unwrap();
    for fixed in [true, false] {
        let mut stitched = vec![0u8; whole.data().len()];
        let mut seed = 0x5a17_c3e1u32;
        let mut ty = 0;
        while ty < height {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            let th = (if fixed { 512 } else { (seed % 401) + 100 }).min(height - ty);
            let mut tx = 0;
            while tx < width {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                let tw = (if fixed { 512 } else { (seed % 401) + 100 }).min(width - tx);
                let tile = renderer
                    .render_tile(&proof, &port, "project", tx, ty, tw, th, &[])
                    .unwrap()
                    .composite()
                    .unwrap();
                for y in 0..th {
                    let src = &tile.data()
                        [y as usize * tw as usize * 4..(y as usize + 1) * tw as usize * 4];
                    let start = ((ty + y) as usize * width as usize + tx as usize) * 4;
                    stitched[start..start + src.len()].copy_from_slice(src);
                }
                tx += tw;
            }
            ty += th;
        }
        let differences: Vec<usize> = stitched
            .iter()
            .zip(whole.data())
            .enumerate()
            .filter_map(|(index, (a, b))| (a != b).then_some(index))
            .take(8)
            .collect();
        let first = differences.first().copied().map(|byte| {
            let pixel = byte / 4;
            let point = (pixel % width as usize, pixel / width as usize);
            let offset = pixel * 4;
            (
                point,
                &stitched[offset..offset + 4],
                &whole.data()[offset..offset + 4],
            )
        });
        assert!(
            differences.is_empty(),
            "tile mismatch at byte offsets {differences:?}, first pixel {first:?}"
        );
    }
}

struct FixturePort(Arc<[u8]>);
impl FixturePort {
    fn new() -> Self {
        let bytes = [
            "C:/Windows/Fonts/arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
        ]
        .into_iter()
        .find_map(|path| std::fs::read(path).ok())
        .expect("test requires a system font");
        Self(bytes.into())
    }
}

impl RenderResourcePort for FixturePort {
    fn font_bytes(&self, _: &FontAssetRef) -> Result<Arc<[u8]>, oc_domain::OcError> {
        Ok(self.0.clone())
    }
    fn image(&self, asset: &ImageAssetRef) -> Result<RgbaImage, oc_domain::OcError> {
        let mut pixels = Vec::new();
        for y in 0..4 {
            for x in 0..8 {
                let alpha = if asset.key == "mask" && x > 3 { 0 } else { 255 };
                pixels.extend_from_slice(&[x * 30, y * 56, 190, alpha]);
            }
        }
        Ok(RgbaImage {
            pixels: pixels.into(),
            width: 8,
            height: 4,
        })
    }
}

fn located(kind: BlockKind, id: &str, x: &str, y: &str, fields: &[(&str, &str)]) -> LocatedBlock {
    let mut item = shape(id, x, y, "#fff");
    item.block = CardBlock::defaults(kind);
    item.block.fields.insert("id".into(), id.into());
    for &(k, v) in fields {
        item.block.fields.insert(k.into(), v.into());
    }
    item
}

#[test]
fn tutorial_zero_ink_width_tracks_requested_weight_at_both_sizes() {
    use crate::painter::text_block::{layout_text_block, paint_text_block};
    use crate::text::rich::RichMode;
    let port = FixturePort(Arc::from(&include_bytes!("../../../../../assets/fonts/JetBrainsMono-numeric.ttf")[..]));
    for size in [34.0_f32, 7.0] {
        let render = |weight: &str| {
            let mut b = CardBlock::defaults(BlockKind::Text);
            b.fields.insert("fontWeight".into(), weight.into());
            b.fields.insert("fontSize".into(), format!("{size}mm").into());
            let layout = layout_text_block(&b, "0", size, size * 2.0, &port, "project", RichMode::Print).unwrap();
            let scale = 320.0 / size;
            let mut image = tiny_skia::Pixmap::new(320, 640).unwrap();
            paint_text_block(&mut image, tiny_skia::Transform::from_scale(scale, scale), &layout, &port, "project", "");
            // Measure the outer left stem away from the centre dot of the zero.
            let rows: Vec<_> = image.pixels().chunks_exact(320)
                .filter(|row| row.iter().any(|p| p.alpha() >= 128)).collect();
            let row = rows[rows.len() * 2 / 5];
            row.iter().skip_while(|p| p.alpha() < 128).take_while(|p| p.alpha() >= 128).count() as i32
        };
        let regular = render("normal");
        let bold = render("bold");
        assert!(regular > 0 && (10..=13).contains(&(bold - regular)), "{size}mm: {regular} -> {bold}");
    }
}

fn rich_scene() -> Proof {
    let mut parent = located(
        BlockKind::SimpleContainer,
        "clip",
        "72mm",
        "85mm",
        &[
            ("width", "121mm"),
            ("height", "95mm"),
            ("clip", "true"),
            ("rotation", "8"),
            ("borderWidth", "0.5mm"),
            ("borderRadius", "3mm"),
            ("background", "#668844"),
        ],
    );
    parent.block.children.push(located(
        BlockKind::Image,
        "masked",
        "-9mm",
        "-5mm",
        &[
            ("width", "140mm"),
            ("height", "110mm"),
            ("source", "sheet#crop=0,0,6,4"),
            ("maskSource", "mask"),
            ("maskFit", "contain"),
            ("pixelated", "true"),
            ("opacity", "0.7"),
        ],
    ));
    let mut flow = located(
        BlockKind::FlowContainer,
        "flow",
        "48mm",
        "74mm",
        &[
            ("width", "150mm"),
            ("height", "70mm"),
            ("direction", "rl"),
            ("gap", "4mm"),
        ],
    );
    for (index, id) in ["alpha", "beta"].iter().enumerate() {
        let mut custom = located(BlockKind::Custom, id, "0", "0", &[("source", "frame")]);
        custom.location = ChildLocation::Flow {
            id: id.to_string(),
            index: (1 - index).to_string(),
            align: "center".into(),
        };
        flow.block.children.push(custom);
    }
    let content = concat!(
        "@style(b,u,fill=sheet#crop=1,0,4,4,bg=#f8ee99,stroke=#444 0.35mm,",
        "shadow=#000 1mm 1mm 0.7mm){WAVE 2A @icon(key=star)}@img(src=art,w=15mm,h=12mm,align=center)"
    );
    let face = CardFace {
        id: "f".into(),
        background: "linear-gradient(43deg,#404050 0%,#f0c 100%)".into(),
        children: vec![
            parent,
            flow,
            located(
                BlockKind::Shape,
                "dash",
                "55mm",
                "100mm",
                &[
                    ("width", "152mm"),
                    ("height", "60mm"),
                    ("shape", "ellipse"),
                    ("fill", "linear-gradient(to right,#fa5,#47f8)"),
                    ("stroke", "#000"),
                    ("strokeWidth", "1.4mm"),
                    ("strokeStyle", "dashed"),
                    ("rotation", "13"),
                ],
            ),
            located(
                BlockKind::QrCode,
                "code",
                "110mm",
                "30mm",
                &[
                    ("content", "seam proof"),
                    ("width", "50mm"),
                    ("height", "50mm"),
                ],
            ),
            located(
                BlockKind::Text,
                "title",
                "88mm",
                "114mm",
                &[
                    ("content", content),
                    ("fontSize", "13mm"),
                    ("width", "130mm"),
                    ("height", "32mm"),
                    ("rotation", "-4"),
                ],
            ),
            located(
                BlockKind::Slot,
                "slot",
                "95mm",
                "97mm",
                &[("rotation", "-21"), ("width", "63mm"), ("height", "60mm")],
            ),
        ],
    };
    let proof = crate::scene::compile_face_with(
        &face,
        256.0,
        206.75,
        "project",
        |_, _| {
            let mut template = located(
                BlockKind::SimpleContainer,
                "root",
                "0",
                "0",
                &[
                    ("width", "72mm"),
                    ("height", "64mm"),
                    ("borderColor", "#e00000"),
                    ("borderWidth", "2mm"),
                ],
            )
            .block;
            template
                .children
                .push(shape("inner", "2mm", "3mm", "#22cc44"));
            Some((template, "pkg".into()))
        },
        None,
    );
    assert!(proof.diagnostics.is_empty());
    assert_eq!(proof.scopes[proof.places["alpha/inner"].node_index], "pkg");
    assert_eq!(proof.scopes[proof.places["beta/inner"].node_index], "pkg");
    assert_eq!(proof.places["masked"].clips, vec![0]);
    proof
}

#[test]
fn drag_planes_follow_subtrees_and_preserve_pixelated_z_order() {
    let port = FixturePort::new();
    let proof = rich_scene()
        .prepare_text(&port, crate::text::rich::RichMode::Editor)
        .unwrap();
    let renderer = ViewportRenderer::new(101.6, 1.0).unwrap();
    let render = |ids: &[String]| {
        renderer
            .render_tile(&proof, &port, "project", 278, 325, 470, 365, ids)
            .unwrap()
    };
    let tile = render(&["clip".into()]);
    let moved = tile
        .composite_with_active(Transform::from_translate(20.0, -6.0))
        .unwrap();
    assert!(tile.composite().unwrap().data() != moved.data());
    for p in [&tile.under, &tile.active, &tile.over, &tile.pixelated] {
        assert!(p.pixels().iter().any(|pixel| pixel.alpha() != 0));
    }
    let mixed = render(&["clip".into(), "dash".into()]);
    assert_eq!(
        mixed.composite().unwrap().data(),
        render(&[]).composite().unwrap().data()
    );
}

#[test]
fn slot_is_invisible_in_print_and_difference_in_preview() {
    let slot = located(
        BlockKind::Slot,
        "slot",
        "2mm",
        "2mm",
        &[("background", "#f00"), ("width", "5mm"), ("height", "5mm")],
    );
    let face = CardFace {
        background: "#fff".into(),
        children: vec![slot.clone(), slot],
        ..Default::default()
    };
    let proof = compile_face(&face, 10.0, 10.0);
    let render = |on| {
        ViewportRenderer::new(254.0, 1.0)
            .unwrap()
            .with_editor_overlays(on)
            .render_tile(&proof, &EmptyPort, "p", 0, 0, 100, 100, &[])
            .unwrap()
            .composite()
            .unwrap()
    };
    assert!(
        render(false)
            .pixels()
            .iter()
            .all(|p| p.red() == 255 && p.green() == 255)
    );
    assert!(
        render(true)
            .pixels()
            .iter()
            .any(|p| p.red() < 200 && p.alpha() == 255)
    );
}

#[test]
fn one_dirty_paragraph_invalidates_one_layout_and_one_bitmap() {
    use crate::text::{cache::ParagraphPainter, rich::*};
    use oc_domain::markup::{Inline, Paragraph};
    let port = FixturePort::new();
    let mut cache = ParagraphPainter::new(8);
    let input = RichLayoutInput::new(RichBaseStyle::new("test", 5.0, "#000"), 60.0, 70.0);
    let mut resolver = RichResolvers::with_font(|r| port.font_face("p", r));
    let mut paint = |s: &str, scale| {
        let para = Paragraph {
            align: None,
            children: vec![Inline::Text { value: s.into() }],
        };
        cache
            .paint(&para, None, &input, &mut resolver, &port, "p", 1, scale)
            .unwrap()
    };
    let a = paint("first", 4.0);
    let b = paint("second", 4.0);
    let clean = paint("first", 4.0);
    let dirty = paint("second!", 4.0);
    assert!(Arc::ptr_eq(&a.bitmap, &clean.bitmap));
    assert!(!Arc::ptr_eq(&b.bitmap, &dirty.bitmap));
    let zoomed = paint("first", 5.0);
    assert!(Arc::ptr_eq(&zoomed.layout, &a.layout));
    assert!(!Arc::ptr_eq(&zoomed.bitmap, &a.bitmap));
    assert_eq!(cache.stats(), ((2, 3), (1, 4)));
    assert!(dirty.bitmap.pixels().iter().any(|p| p.alpha() > 0));
}

#[test]
fn editor_keystroke_reuses_other_paragraphs() {
    use crate::text::{cache::ParagraphPainter, rich::*};
    use oc_domain::markup::{Inline, Paragraph};
    let port = FixturePort::new();
    let mut painter = ParagraphPainter::new(48);
    let mut input = RichLayoutInput::new(RichBaseStyle::new("Arial", 3.5, "#000"), 63.0, 88.0);
    input.mode = RichMode::Editor;
    let mut resolver = RichResolvers::with_font(|r| port.font_face("project", r));
    let mut times = Vec::new();
    let mut paragraphs: Vec<_> = (0..16)
        .map(|n| Paragraph {
            align: None,
            children: vec![Inline::Text {
                value: format!("Line {n}: card text."),
            }],
        })
        .collect();
    for n in 0..32 {
        paragraphs[4].children[0] = Inline::Text {
            value: format!("Editing line 4: {n:02}"),
        };
        let now = std::time::Instant::now();
        for p in &paragraphs {
            let strip = painter
                .paint(
                    p,
                    None,
                    &input,
                    &mut resolver,
                    &port,
                    "project",
                    0,
                    96.0 / 25.4,
                )
                .unwrap();
            std::hint::black_box(strip);
        }
        if n > 0 {
            times.push(now.elapsed());
        }
    }
    times.sort();
    eprintln!(
        "16 paragraphs, one dirty, 96 dpi: p50 {:?}",
        times[times.len() / 2]
    );
    let expected = (31 * 15, 16 + 31);
    assert_eq!(painter.stats(), (expected, expected));
}

#[test]
fn rejects_oversized_and_zero_tiles() {
    let renderer = ViewportRenderer::new(300.0, 1.0).unwrap();
    let proof = scene();
    assert!(
        renderer
            .render_tile(&proof, &EmptyPort, "p", 0, 0, 0, 2, &[])
            .is_err()
    );
    assert!(
        renderer
            .render_tile(&proof, &EmptyPort, "p", 0, 0, 8193, 1, &[])
            .is_err()
    );
}

#[test]
fn maximum_zoom_roi_only_replays_visible_nodes_and_gradient_phase() {
    assert!(ViewportRenderer::screen_zoom(0.1, 1.0).is_ok());
    assert!(ViewportRenderer::screen_zoom(0.09, 1.0).is_err());
    assert!(ViewportRenderer::screen_zoom(20.01, 1.0).is_err());
    let img = located(
        BlockKind::Image,
        "outside",
        "0mm",
        "0mm",
        &[
            ("source", "not-needed"),
            ("width", "2mm"),
            ("height", "2mm"),
        ],
    );
    let face = CardFace {
        id: "f".into(),
        background: "linear-gradient(90deg,#000,#fff)".into(),
        children: vec![img],
    };
    let proof = compile_face(&face, 63.0, 88.0);
    let painter = ViewportRenderer::screen_zoom(20.0, 2.0).unwrap();
    let roi = painter
        .render_tile(&proof, &EmptyPort, "p", 4570, 6656, 140, 12, &[])
        .unwrap()
        .composite()
        .unwrap();
    let scale = 20.0 * 2.0 * 96.0 / 25.4;
    for x in 0..140 {
        let want = ((4570.5 + x as f64) / (63.0 * scale) * 255.0).round() as u8;
        let got = roi.pixels()[x];
        assert!(got.red().abs_diff(want) <= 1 && got.alpha() == 255);
    }
}

#[test]
fn repeat_shader_has_the_requested_local_scale_and_origin() {
    let mut tile = Pixmap::new(2, 1).unwrap();
    tile.data_mut()
        .copy_from_slice(&[255, 0, 0, 255, 0, 0, 255, 255]);
    let mut dst = Pixmap::new(100, 16).unwrap();
    let path = box_path(25.0, 4.0).unwrap();
    fill_path_pattern(
        &mut dst,
        &path,
        &tile,
        Transform::from_scale(4.0, 4.0),
        (1.0, 0.0),
        (4.0, 1.0),
    );
    for x in [8, 24, 40, 56, 72] {
        assert!(dst.pixels()[x].red() > 220);
        assert!(dst.pixels()[x + 8].blue() > 220);
    }
}

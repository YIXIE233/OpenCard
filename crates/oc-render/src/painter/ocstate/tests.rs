use super::*;
use crate::{ImageAssetRef, OcError, RgbaImage};
use std::sync::Arc;

struct FakePort;

impl crate::RenderResourcePort for FakePort {
    fn font_bytes(&self, _asset: &crate::FontAssetRef) -> Result<Arc<[u8]>, OcError> {
        Err(OcError {
            code: "ocstate-test",
            message: "no fonts".into(),
        })
    }
    fn image(&self, asset: &ImageAssetRef) -> Result<RgbaImage, OcError> {
        if asset.key == "card.png" {
            let pixels: Vec<u8> = (0..16).flat_map(|_| [255, 0, 0, 255]).collect();
            Ok(RgbaImage {
                width: 4,
                height: 4,
                pixels: Arc::from(pixels),
            })
        } else {
            Err(OcError {
                code: "ocstate-test",
                message: format!("missing {}", asset.key),
            })
        }
    }
}

fn px(pixmap: &Pixmap, x: u32, y: u32) -> [u8; 4] {
    let index = ((y * pixmap.width() + x) * 4) as usize;
    pixmap.data()[index..index + 4].try_into().expect("pixel")
}

fn scale2() -> Transform {
    Transform {
        sx: 2.0,
        kx: 0.0,
        ky: 0.0,
        sy: 2.0,
        tx: 0.0,
        ty: 0.0,
    }
}

fn node(id: &str, w: f64, h: f64) -> OcstateSceneNode {
    OcstateSceneNode {
        id: id.into(),
        x: 0.0,
        y: 0.0,
        w,
        h,
        rotation: 0.0,
        image: None,
        placeholder: false,
        slots: Vec::new(),
    }
}

fn slot(
    name: &str,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    children: Vec<OcstateSceneNode>,
) -> OcstateSceneSlot {
    OcstateSceneSlot {
        name: name.into(),
        x,
        y,
        w,
        h,
        arrange: OcstateArrange::Stack,
        children,
    }
}

fn scene(root: OcstateSceneNode) -> OcstateScene {
    OcstateScene {
        root: Some(root),
        issues: Vec::new(),
    }
}

#[test]
fn face_image_fills_node_rect() {
    let mut root = node("root", 10.0, 10.0);
    root.image = Some("card.png".into());
    let mut pixmap = Pixmap::new(40, 40).expect("pixmap");
    draw_ocstate(
        &mut pixmap,
        scale2(),
        &scene(root),
        None,
        &FakePort,
        "scope",
    );
    let inside = px(&pixmap, 10, 10);
    assert!(
        inside[0] > 200 && inside[1] < 60 && inside[2] < 60,
        "{inside:?}"
    );
    assert_eq!(px(&pixmap, 30, 30), [0, 0, 0, 0]);
}

#[test]
fn placeholder_draws_dashed_accent_border() {
    let mut root = node("root", 20.0, 20.0);
    root.placeholder = true;
    let mut pixmap = Pixmap::new(40, 40).expect("pixmap");
    draw_ocstate(
        &mut pixmap,
        scale2(),
        &scene(root),
        None,
        &FakePort,
        "scope",
    );
    let on_dash = px(&pixmap, 2, 0);
    assert!(on_dash[0] > 100 && on_dash[2] > 180, "{on_dash:?}");
    assert!(px(&pixmap, 7, 0)[3] < 20, "expected a dash gap");
}

#[test]
fn missing_image_draws_muted_border() {
    let mut root = node("root", 20.0, 20.0);
    root.image = Some("nope.png".into());
    let mut pixmap = Pixmap::new(40, 40).expect("pixmap");
    draw_ocstate(
        &mut pixmap,
        scale2(),
        &scene(root),
        None,
        &FakePort,
        "scope",
    );
    let edge = px(&pixmap, 20, 0);
    assert!((40..=65).contains(&edge[0]) && edge[3] > 200, "{edge:?}");
    assert_eq!(px(&pixmap, 20, 20), [0, 0, 0, 0]);
}

#[test]
fn selection_frames_node_reveals_slot_and_labels_it() {
    let mut root = node("root", 30.0, 20.0);
    root.image = Some("card.png".into());
    root.slots = vec![slot(
        "hand",
        5.0,
        10.0,
        20.0,
        8.0,
        vec![node("a", 5.0, 5.0)],
    )];
    let mut pixmap = Pixmap::new(60, 40).expect("pixmap");
    draw_ocstate(
        &mut pixmap,
        scale2(),
        &scene(root),
        Some("root"),
        &FakePort,
        "scope",
    );
    let top = px(&pixmap, 40, 0);
    assert!(top[0] > 100 && top[2] > 180, "solid top frame {top:?}");
    let revealed = px(&pixmap, 30, 20);
    assert!(
        revealed[0] > 150 && revealed[2] > 100,
        "revealed slot frame {revealed:?}"
    );
    let label = px(&pixmap, 12, 8);
    assert!(label[0] > 100 && label[2] > 180, "slot-name pill {label:?}");
}

#[test]
fn stack_slot_shows_count_badge_bottom_right() {
    let mut first = node("a", 5.0, 5.0);
    first.x = 0.0;
    let mut second = node("b", 5.0, 5.0);
    second.x = 5.0;
    let mut root = node("root", 30.0, 20.0);
    root.slots = vec![slot("pile", 0.0, 0.0, 30.0, 20.0, vec![first, second])];
    let mut pixmap = Pixmap::new(60, 40).expect("pixmap");
    draw_ocstate(
        &mut pixmap,
        scale2(),
        &scene(root),
        None,
        &FakePort,
        "scope",
    );
    let badge = px(&pixmap, 49, 37);
    assert!(badge[3] > 150 && badge[0] < 40, "badge pixel {badge:?}");
}

#[test]
fn rotation_is_about_node_centre() {
    let mut root = node("root", 20.0, 10.0);
    root.image = Some("card.png".into());
    root.rotation = 90.0;
    let transform = Transform {
        sx: 1.0,
        kx: 0.0,
        ky: 0.0,
        sy: 1.0,
        tx: 10.0,
        ty: 10.0,
    };
    let mut pixmap = Pixmap::new(40, 40).expect("pixmap");
    draw_ocstate(
        &mut pixmap,
        transform,
        &scene(root),
        None,
        &FakePort,
        "scope",
    );
    let rotated = px(&pixmap, 24, 24);
    assert!(
        rotated[0] > 200 && rotated[1] < 60,
        "rotated body {rotated:?}"
    );
    assert_eq!(px(&pixmap, 11, 11), [0, 0, 0, 0]);
}

#[test]
fn nested_child_lands_at_slot_offset_plus_arranged_xy() {
    let mut child = node("a", 10.0, 10.0);
    child.x = 5.0;
    child.y = 5.0;
    child.image = Some("card.png".into());
    let mut root = node("root", 40.0, 40.0);
    root.slots = vec![slot("hand", 10.0, 10.0, 20.0, 20.0, vec![child])];
    let transform = Transform {
        sx: 1.0,
        kx: 0.0,
        ky: 0.0,
        sy: 1.0,
        tx: 0.0,
        ty: 0.0,
    };
    let mut pixmap = Pixmap::new(40, 40).expect("pixmap");
    draw_ocstate(
        &mut pixmap,
        transform,
        &scene(root),
        None,
        &FakePort,
        "scope",
    );
    let inside = px(&pixmap, 20, 20);
    assert!(inside[0] > 200 && inside[1] < 60, "{inside:?}");
    assert_eq!(px(&pixmap, 12, 12), [0, 0, 0, 0]);
}

#[test]
fn empty_scene_and_zero_size_node_are_noops() {
    let transform = Transform {
        sx: 1.0,
        kx: 0.0,
        ky: 0.0,
        sy: 1.0,
        tx: 0.0,
        ty: 0.0,
    };
    let mut pixmap = Pixmap::new(10, 10).expect("pixmap");
    draw_ocstate(
        &mut pixmap,
        transform,
        &OcstateScene {
            root: None,
            issues: Vec::new(),
        },
        None,
        &FakePort,
        "scope",
    );
    let mut root = node("root", 0.0, 0.0);
    root.image = Some("card.png".into());
    draw_ocstate(
        &mut pixmap,
        transform,
        &scene(root),
        Some("root"),
        &FakePort,
        "scope",
    );
    assert!(pixmap.data().iter().all(|byte| *byte == 0));
}

#[test]
fn glyphs_cover_names_and_digits_case_insensitively() {
    assert_eq!(glyph('a'), glyph('A'));
    assert_eq!(glyph('8')[0], "111");
    assert_eq!(glyph('_')[4], "111");
    assert_eq!(glyph('?'), ["000", "000", "000", "000", "000"]);
}

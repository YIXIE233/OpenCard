use super::*;
use oc_domain::card::{BlockKind, CardBlock, CardStoredValue};

fn put(block: &mut CardBlock, key: &str, value: &str) {
    block
        .fields
        .insert(key.into(), CardStoredValue::String(value.into()));
}

fn colored(kind: &str) -> CardBlock {
    let mut block = CardBlock::defaults(BlockKind::Shape);
    put(&mut block, "shape", kind);
    put(&mut block, "fill", "#dc2040");
    put(&mut block, "stroke", "#101010");
    put(&mut block, "strokeWidth", "0.5mm");
    block
}

#[test]
fn rounded_box_and_all_shape_paths_are_valid() {
    for kind in ["rectangle", "ellipse", "triangle", "diamond", "line"] {
        assert!(shape_path(kind, 20.0, 12.0, 2.0).is_some(), "{kind}");
    }
    assert!(box_path(20.0, 12.0, 20.0).is_some());
    assert!(box_path(0.0, 12.0, 0.0).is_none());
}

#[test]
fn stroke_alignment_clips_the_correct_half() {
    for (kind, inside, outside) in [
        ("inside", true, false),
        ("center", false, false),
        ("outside", false, true),
    ] {
        let mut block = colored("rectangle");
        put(&mut block, "strokeWidth", "2mm");
        put(&mut block, "strokeAlignment", kind);
        put(&mut block, "fill", "transparent");
        let mut p = Pixmap::new(100, 100).unwrap();
        paint(
            &mut p,
            Transform::from_scale(5.0, 5.0).post_translate(20.0, 20.0),
            12.0,
            12.0,
            &block,
        );
        let ink = |x: usize| p.pixels()[50 * 100 + x].alpha() > 200;
        assert_eq!((ink(27), ink(12)), (inside, outside), "{kind}");
        assert!(ink(19) || ink(20));
    }
}

#[test]
fn quiet_zone_fallback_is_two_modules_and_symmetric() {
    let mut block = CardBlock::defaults(BlockKind::QrCode);
    put(&mut block, "content", "a");
    block.fields.remove("quietZone");
    let mut pix = Pixmap::new(250, 250).unwrap();
    qr(
        &mut pix,
        Transform::from_scale(10.0, 10.0),
        25.0,
        25.0,
        &block,
    );
    let dark = |x: usize| pix.pixels()[25 * 250 + x].red() < 50;
    assert!(!dark(15) && dark(25) && dark(225) && !dark(235));
}

#[test]
fn every_shape_variant_paints_opaque_pixels() {
    let transform = Transform::from_scale(4.0, 4.0);
    for kind in ["rectangle", "ellipse", "triangle", "diamond", "line"] {
        let mut pixmap = Pixmap::new(96, 64).expect("pixmap");
        paint(&mut pixmap, transform, 20.0, 12.0, &colored(kind));
        assert!(
            pixmap.pixels().iter().any(|pixel| pixel.alpha() > 0),
            "{kind}"
        );
    }
}

#[test]
fn qr_error_levels_and_empty_fallback() {
    let transform = Transform::from_scale(4.0, 4.0);
    for level in ["L", "M", "Q", "H"] {
        let mut block = CardBlock::defaults(BlockKind::QrCode);
        put(&mut block, "content", "tile regression");
        put(&mut block, "errorCorrection", level);
        put(&mut block, "quietZone", "2");
        let mut pixmap = Pixmap::new(160, 160).expect("pixmap");
        qr(&mut pixmap, transform, 40.0, 40.0, &block);
        assert!(
            pixmap.pixels().iter().any(|pixel| pixel.alpha() > 0),
            "{level}"
        );
    }
    let mut blank = Pixmap::new(32, 32).expect("pixmap");
    qr(
        &mut blank,
        Transform::from_scale(1.0, 1.0),
        32.0,
        32.0,
        &CardBlock::defaults(BlockKind::QrCode),
    );
    assert!(blank.pixels().iter().all(|pixel| pixel.alpha() == 0));
}

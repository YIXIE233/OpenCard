use super::*;
use crate::{FontAssetRef, RenderResourcePort};
use oc_domain::{OcError, card::BlockKind};

struct Assets;
impl RenderResourcePort for Assets {
    fn font_bytes(&self, _: &FontAssetRef) -> Result<Arc<[u8]>, OcError> {
        unreachable!()
    }
    fn image(&self, a: &ImageAssetRef) -> Result<RgbaImage, OcError> {
        let mut pixels = Vec::new();
        for _ in 0..2 {
            for x in 0..4 {
                pixels.extend_from_slice(if x < 2 {
                    &[255, 0, 0, 255]
                } else if a.key == "mask" {
                    &[0, 0, 0, 0]
                } else {
                    &[0, 0, 255, 255]
                });
            }
        }
        Ok(RgbaImage {
            width: 4,
            height: 2,
            pixels: pixels.into(),
        })
    }
    fn svg(&self, _: &ImageAssetRef) -> Result<Option<Arc<[u8]>>, OcError> {
        let svg = concat!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="16" height="8">"#,
            r#"<rect width="8" height="8" fill="red"/></svg>"#
        );
        Ok(Some(Arc::from(svg.as_bytes())))
    }
}

fn sample(p: &Pixmap, x: usize, y: usize) -> [u8; 4] {
    let pos = (y * p.width() as usize + x) * 4;
    p.data()[pos..pos + 4].try_into().unwrap()
}

fn draw_block(params: &[(&str, &str)]) -> Pixmap {
    let mut block = CardBlock::defaults(BlockKind::Image);
    block.fields.insert("source".into(), "彩色图".into());
    for &(k, v) in params {
        block.fields.insert(k.into(), v.into());
    }
    let mut pix = Pixmap::new(80, 80).unwrap();
    paint(
        &mut pix,
        Transform::from_scale(4.0, 4.0).post_translate(8.0, 8.0),
        16.0,
        16.0,
        &block,
        &Assets,
        "project",
    );
    pix
}

#[test]
fn cropped_tile_and_svg_source_in_tint() {
    let tile = asset(&Assets, "p", "图标?iconTile=2,0,2,2", None).unwrap();
    assert_eq!((tile.width(), tile.height()), (2, 2));
    assert_eq!(sample(&tile, 1, 1), [0, 0, 255, 255]);
    let svg = asset(&Assets, "p", "vector.svg", color("#22ff55")).unwrap();
    assert_eq!(sample(&svg, 32, 32), [34, 255, 85, 255]);
    assert_eq!(sample(&svg, 1536, 32), [0; 4]);
    assert!(asset(&Assets, "p", "图标#crop=20,20,3,3", None).is_none());
}

#[test]
fn contain_mask_clears_both_letterbox_and_transparent_side() {
    let p = draw_block(&[
        ("fit", "fill"),
        ("maskSource", "mask"),
        ("maskFit", "contain"),
        ("pixelated", "true"),
    ]);
    assert_eq!(sample(&p, 20, 16), [0; 4]);
    assert_eq!(sample(&p, 20, 40), [255, 0, 0, 255]);
    assert_eq!(sample(&p, 62, 40), [0; 4]);
}

#[test]
fn rounded_cover_nearest_and_context_or_original_tint() {
    let p = draw_block(&[
        ("fit", "cover"),
        ("borderRadius", "6mm"),
        ("pixelated", "true"),
        ("tint", "original"),
    ]);
    assert_eq!(sample(&p, 8, 8), [0; 4]);
    assert_eq!(sample(&p, 39, 40), [255, 0, 0, 255]);
    assert_eq!(sample(&p, 40, 40), [0, 0, 255, 255]);
    assert_eq!(sample(&p, 3, 40), [0; 4]);
    let other = draw_block(&[
        ("fit", "contain"),
        ("color", "#23aadd"),
        ("tint", "context"),
    ]);
    assert_eq!(sample(&other, 20, 16), [0; 4]);
    assert_eq!(sample(&other, 20, 40), [35, 170, 221, 255]);
}

#[test]
fn ring_and_hard_shadow_reach_outside_box() {
    let p = draw_block(&[
        ("outlineWidth", "0.75mm"),
        ("outlineColor", "#00ff00"),
        ("shadowColor", "#222222"),
        ("shadowBlur", "0mm"),
        ("shadowOffsetX", "1mm"),
        ("shadowOffsetY", "0mm"),
    ]);
    assert!(sample(&p, 73, 40)[1] > 190);
    assert!(sample(&p, 77, 40)[3] > 100);
}

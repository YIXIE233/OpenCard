use super::{imposition::*, *};
use crate::{
    FontAssetRef, ImageAssetRef, RenderResourcePort, RgbaImage, pdf::PdfDocument,
    scene::compile_face,
};
use oc_domain::{
    OcError,
    card::{BlockKind, CardBlock, CardFace, ChildLocation, LocatedBlock},
    project::create_export_paper,
};
use std::{collections::HashMap, sync::Arc};

struct NoAssets;
impl RenderResourcePort for NoAssets {
    fn image(&self, _: &ImageAssetRef) -> Result<RgbaImage, OcError> {
        panic!("unexpected image request")
    }
    fn font_bytes(&self, _: &FontAssetRef) -> Result<Arc<[u8]>, OcError> {
        panic!("unexpected font request")
    }
}

#[test]
fn bleed_extends_background_and_replays_overflow() {
    let mut block = CardBlock::defaults(BlockKind::Shape);
    for (k, v) in [
        ("id", "red"),
        ("width", "4mm"),
        ("height", "4mm"),
        ("fill", "#f00"),
    ] {
        block.fields.insert(k.into(), v.into());
    }
    let face = CardFace {
        id: "f".into(),
        background: "#012345".into(),
        children: vec![LocatedBlock {
            block,
            location: ChildLocation::Simple {
                id: "l".into(),
                anchor: "lt".into(),
                x: "-2mm".into(),
                y: "-2mm".into(),
            },
        }],
    };
    let proof = compile_face(&face, 10.0, 12.0);
    let image = render_face(&proof, &NoAssets, 254.0, 2.0, false).unwrap();
    assert_eq!((image.width(), image.height()), (140, 160));
    assert_eq!(&image.data()[..4], &[255, 0, 0, 255]);
    assert_eq!(&image.data()[image.data().len() - 4..], &[1, 35, 69, 255]);
    let clear = compile_face(
        &CardFace {
            background: String::new(),
            ..CardFace::default()
        },
        10.0,
        10.0,
    );
    for format in [FaceFormat::Png, FaceFormat::Jpeg] {
        let bytes = export_face(&clear, &NoAssets, 254.0, 0.0, false, format).unwrap();
        let pix = image::load_from_memory(&bytes).unwrap().to_rgba8();
        assert_eq!(
            pix.get_pixel(40, 40).0,
            if format == FaceFormat::Jpeg {
                [255; 4]
            } else {
                [0; 4]
            }
        );
    }
}

#[test]
fn imposed_cards_stream_to_two_scanned_hayro_pages() {
    let mut writer = OcPdfStreamWriter::new(Vec::new()).unwrap();
    let cards: Vec<_> = (0..10).map(|i| SheetCard::new(i, 60.0, 90.0)).collect();
    let pages = impose_cards(&create_export_paper(), &cards, None).unwrap();
    let proof = compile_face(
        &CardFace {
            background: "#157cde".into(),
            ..Default::default()
        },
        60.0,
        90.0,
    );
    let pic = render_face(&proof, &NoAssets, 50.8, 0.0, false).unwrap();
    for page in &pages {
        let images: HashMap<_, _> = page
            .placements
            .iter()
            .map(|p| (p.entry_index, pic.clone()))
            .collect();
        writer.add_sheet(page, &images, 50.8).unwrap();
    }
    let pdf = PdfDocument::open(writer.finish().unwrap()).unwrap();
    assert_eq!(pdf.page_count(), 2);
    for i in 0..2 {
        assert!(pdf.is_scanned_page(i).unwrap());
        assert!((pdf.page_size(i).unwrap().width_pt - 210.0 * 72.0 / 25.4).abs() < 0.01);
        let page = pdf.render_page(i, 0.5, 1.0).unwrap();
        assert!(
            page.pixels
                .chunks_exact(4)
                .any(|p| p[2] > 175 && p[0] < 60 && p[3] == 255)
        );
    }
}

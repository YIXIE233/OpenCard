use super::*;
use oc_domain::project::{PaperDuplex, PaperOrientation, PaperPlacement, create_export_paper};

fn pixel(pixmap: &Pixmap, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * pixmap.width() + x) * 4) as usize;
    pixmap.data()[i..i + 4].try_into().expect("pixel bytes")
}

fn solid(width: u32, height: u32, red: u8, green: u8, blue: u8) -> Pixmap {
    let mut pixmap = Pixmap::new(width, height).expect("pixmap");
    pixmap.fill(Color::from_rgba8(red, green, blue, 255));
    pixmap
}

fn cards(count: usize, width_mm: f64, height_mm: f64) -> Vec<SheetCard> {
    (0..count)
        .map(|key| SheetCard::new(key, width_mm, height_mm))
        .collect()
}

#[test]
fn seven_paper_sizes_and_orientation() {
    assert_eq!(PAPER_SIZES_MM.len(), 7);
    for (size, width, height) in PAPER_SIZES_MM {
        assert_eq!(size.dimensions_mm(), Some((width, height)));
    }
    let mut paper = create_export_paper();
    paper.size = ExportPaperSize::A5;
    paper.orientation = PaperOrientation::Landscape;
    assert_eq!(resolve_paper_sheet(&paper), (210.0, 148.0));
    paper.size = ExportPaperSize::Custom;
    paper.width = 100.0;
    paper.height = 50.0;
    paper.orientation = PaperOrientation::Portrait;
    assert_eq!(resolve_paper_sheet(&paper), (100.0, 50.0));
}

#[test]
fn auto_fit_centers_grid_and_batches_pages() {
    let paper = create_export_paper();
    let pages = impose_cards(&paper, &cards(10, 60.0, 90.0), None).expect("impose");
    assert_eq!(pages.len(), 2);
    assert_eq!(pages[0].placements.len(), 9);
    assert_eq!(pages[1].placements.len(), 1);
    // Content 190x277, grid 180x270: left 10+5, top 10+3.5.
    let first = &pages[0].placements[0];
    assert_eq!((first.x_mm, first.y_mm), (15.0, 13.5));
    assert_eq!(pages[0].placements[1].x_mm, 75.0);
    assert_eq!(pages[0].placements[3].y_mm, 103.5);
    assert_eq!(pages[1].placements[0].entry_index, 9);
}

#[test]
fn manual_grid_top_left_and_overflow() {
    let mut paper = create_export_paper();
    paper.columns = 2;
    paper.rows = 1;
    paper.gap_x = 5.0;
    paper.gap_y = 5.0;
    paper.placement = PaperPlacement::TopLeft;
    paper.crop_marks = false;
    let pages = impose_cards(&paper, &cards(2, 50.0, 50.0), None).expect("impose");
    let placements = &pages[0].placements;
    assert_eq!((placements[0].x_mm, placements[0].y_mm), (10.0, 10.0));
    assert_eq!(placements[1].x_mm, 65.0);
    assert!(pages[0].crop_marks.is_empty());
    paper.columns = 5;
    assert_eq!(
        impose_cards(&paper, &cards(1, 50.0, 50.0), None),
        Err(ImpositionError::PaperTooSmall)
    );
}

#[test]
fn distribute_spreads_gaps_and_single_cell_centers() {
    let mut paper = create_export_paper();
    paper.columns = 2;
    paper.rows = 2;
    paper.gap_x = 99.0;
    paper.gap_y = 99.0;
    paper.placement = PaperPlacement::Distribute;
    let pages = impose_cards(&paper, &cards(4, 50.0, 50.0), None).expect("impose");
    let placements = &pages[0].placements;
    assert_eq!(placements[1].x_mm, 150.0);
    assert_eq!(placements[1].x_mm + 50.0, 200.0);
    assert_eq!(placements[2].y_mm, 237.0);
    assert_eq!(placements[2].y_mm + 50.0, 287.0);
    paper.columns = 1;
    paper.rows = 1;
    let pages = impose_cards(&paper, &cards(1, 50.0, 50.0), None).expect("impose");
    assert_eq!(pages[0].placements[0].x_mm, 80.0);
    assert_eq!(pages[0].placements[0].y_mm, 123.5);
}

#[test]
fn duplex_backs_mirror_whole_sheet() {
    let mut paper = create_export_paper();
    paper.margin_left = 10.0;
    paper.margin_right = 30.0;
    paper.margin_top = 20.0;
    paper.margin_bottom = 40.0;
    paper.columns = 2;
    paper.rows = 2;
    paper.placement = PaperPlacement::TopLeft;
    paper.crop_marks = false;
    let fronts = cards(2, 40.0, 40.0);
    let backs = [
        SheetCard::new(10, 40.0, 40.0),
        SheetCard::new(11, 40.0, 40.0),
    ];
    paper.duplex = PaperDuplex::LongEdge;
    let pages = impose_cards(&paper, &fronts, Some(&backs)).expect("impose");
    assert_eq!(pages.len(), 2);
    assert_eq!(
        (pages[0].placements[0].x_mm, pages[0].placements[0].y_mm),
        (10.0, 20.0)
    );
    assert_eq!(pages[1].placements[0].entry_index, 10);
    assert_eq!(pages[1].placements[0].x_mm, 160.0);
    assert_eq!(pages[1].placements[1].x_mm, 120.0);
    assert_eq!(pages[1].placements[0].y_mm, 20.0);
    paper.duplex = PaperDuplex::ShortEdge;
    let pages = impose_cards(&paper, &fronts, Some(&backs)).expect("impose");
    assert_eq!(pages[1].placements[0].x_mm, 10.0);
    assert_eq!(pages[1].placements[0].y_mm, 237.0);
}

#[test]
fn crop_marks_align_trim_and_skip_neighbor_overlap() {
    let mut paper = create_export_paper();
    for margin in [
        &mut paper.margin_left,
        &mut paper.margin_right,
        &mut paper.margin_top,
        &mut paper.margin_bottom,
    ] {
        *margin = 0.0;
    }
    paper.columns = 1;
    paper.rows = 1;
    paper.placement = PaperPlacement::TopLeft;
    let card = [SheetCard::with_bleed(0, 56.0, 56.0, 3.0)];
    let pages = impose_cards(&paper, &card, None).expect("impose");
    let marks = &pages[0].crop_marks;
    assert_eq!(marks.len(), 8);
    assert!(marks.contains(&CropMark {
        x1: 3.0,
        y1: -4.0,
        x2: 3.0,
        y2: -1.0
    }));
    assert!(marks.contains(&CropMark {
        x1: -4.0,
        y1: 3.0,
        x2: -1.0,
        y2: 3.0
    }));
    paper.columns = 2;
    let pair = [card[0], SheetCard::with_bleed(1, 56.0, 56.0, 3.0)];
    let pages = impose_cards(&paper, &pair, None).expect("impose");
    assert_eq!(pages[0].crop_marks.len(), 12);
}

#[test]
fn grouping_validation_and_too_small() {
    let paper = create_export_paper();
    let mixed = [
        SheetCard::new(0, 40.0, 40.0),
        SheetCard::new(1, 80.0, 40.0),
        SheetCard::new(2, 40.0, 40.0),
    ];
    let pages = impose_cards(&paper, &mixed, None).expect("impose");
    assert_eq!(pages.len(), 2);
    assert_eq!(
        pages[0]
            .placements
            .iter()
            .map(|p| p.entry_index)
            .collect::<Vec<_>>(),
        vec![0, 2]
    );
    assert_eq!(pages[1].placements[0].entry_index, 1);
    let mismatch = Err(ImpositionError::BacksLengthMismatch {
        fronts: 1,
        backs: 2,
    });
    assert_eq!(
        impose_cards(&paper, &mixed[..1], Some(&mixed[..2])),
        mismatch
    );
    assert_eq!(
        impose_cards(&paper, &[SheetCard::new(7, 0.0, 40.0)], None),
        Err(ImpositionError::InvalidCard { key: 7 })
    );
    assert_eq!(
        impose_cards(&paper, &cards(1, 300.0, 300.0), None),
        Err(ImpositionError::PaperTooSmall)
    );
    assert!(impose_cards(&paper, &[], None).expect("empty").is_empty());
}

#[test]
fn compose_white_cards_missing_and_clipping() {
    let page = SheetPage {
        width_mm: 20.0,
        height_mm: 20.0,
        placements: vec![Placement {
            entry_index: 0,
            x_mm: 5.0,
            y_mm: 5.0,
            width_mm: 10.0,
            height_mm: 10.0,
            bleed_mm: 0.0,
        }],
        crop_marks: vec![],
    };
    let mut images = HashMap::new();
    images.insert(0, solid(10, 10, 255, 0, 0));
    let pixmap = compose_export_page(&page, &images, 25.4).expect("compose");
    assert_eq!((pixmap.width(), pixmap.height()), (20, 20));
    assert_eq!(pixel(&pixmap, 0, 0), [255, 255, 255, 255]);
    assert_eq!(pixel(&pixmap, 10, 10), [255, 0, 0, 255]);
    assert_eq!(pixel(&pixmap, 14, 14), [255, 0, 0, 255]);
    assert_eq!(pixel(&pixmap, 15, 10), [255, 255, 255, 255]);
    let blank = compose_export_page(&page, &HashMap::new(), 25.4).expect("compose");
    assert_eq!(pixel(&blank, 10, 10), [255, 255, 255, 255]);
    let clipped = SheetPage {
        placements: vec![Placement {
            x_mm: -5.0,
            ..page.placements[0]
        }],
        ..page.clone()
    };
    let pixmap = compose_export_page(&clipped, &images, 25.4).expect("compose");
    assert_eq!(pixel(&pixmap, 0, 10), [255, 0, 0, 255]);
    assert_eq!(pixel(&pixmap, 5, 10), [255, 255, 255, 255]);
    assert_eq!(
        compose_export_page(&page, &images, 0.0),
        Err(ComposeError::InvalidDpi)
    );
}

#[test]
fn compose_strokes_crop_marks_and_scales() {
    let page = SheetPage {
        width_mm: 210.0,
        height_mm: 297.0,
        placements: vec![],
        crop_marks: vec![CropMark {
            x1: 2.0,
            y1: 10.0,
            x2: 18.0,
            y2: 10.0,
        }],
    };
    assert_eq!(page_pixel_size(&page, 300.0), Ok((2480, 3508)));
    let small = SheetPage {
        width_mm: 20.0,
        height_mm: 20.0,
        ..page.clone()
    };
    let pixmap = compose_export_page(&small, &HashMap::new(), 25.4).expect("compose");
    assert!(pixel(&pixmap, 10, 10)[0] < 128);
    assert_eq!(pixel(&pixmap, 10, 12), [255, 255, 255, 255]);
}

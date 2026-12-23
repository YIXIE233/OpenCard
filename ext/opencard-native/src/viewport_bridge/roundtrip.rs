use super::*;

fn json_result(s: Result<String, String>) -> Value {
    serde_json::from_str(&s.unwrap()).unwrap()
}

#[tokio::test]
async fn tutorial_roi_uses_planar_batches_and_keeps_the_outgoing_face_alive() {
    let file = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../assets/resources/templates/tutorial/content/四色数字牌.ocdocument");
    let mut viewport = OcCardViewportHandle::new();
    let loaded = json_result(viewport.load_card(
        file.to_string_lossy().into_owned(),
        String::new(),
        "front".into(),
        String::new(),
        String::new(),
    ));
    let generation = loaded["generation"].as_u64().unwrap();
    let hit = json_result(Ok(viewport.hit_test(31.5, 44.)));
    let id = hit["id"].as_str().unwrap();
    let hits = json_result(Ok(viewport.box_select(0., 0., 63., 88.)));
    assert!(hits["ids"].as_array().unwrap().contains(&hit["id"]));
    assert_eq!(json_result(viewport.node_geometry(id.into()))["obbCorners"].as_array().unwrap().len(), 4);
    let h = Instance::new(viewport);
    let select = h.with_mut(|s| json_result(s.set_selected(json!([id]).to_string())));
    let current = select["generation"].as_u64().unwrap();
    let stale = json_result(OcCardViewportHandle::tiles(h.clone(), 240., 140., 1., 1., 0., 0., generation).await);
    assert!(stale["frames"].as_array().unwrap().is_empty());
    let split =
        json_result(OcCardViewportHandle::split_tiles(h.clone(), 240., 140., 1., 20., -1200., -1200., current).await);
    let tiles = split["tiles"].as_array().unwrap();
    assert!(!tiles.is_empty() && tiles.len() < 12);
    assert!(tiles.iter().all(|t| t["w"].as_u64().unwrap() <= 512 && t["h"].as_u64().unwrap() <= 512));
    let len = split["frames"].as_array().unwrap().len();
    assert_eq!(len, 3 * tiles.len());
    h.with_mut(|s| {
        s.prewarm_face("back".into()).unwrap();
        s.set_face("back".into()).unwrap();
    });
    let back = json_result(OcCardViewportHandle::tiles(h.clone(), 420., 420., 1., 1., 0., 0., 0).await);
    assert_eq!(back["frames"].as_array().unwrap().len(), 1);
    assert_eq!(h.with(|s| s.previous.len()), len);
    h.with_mut(OcCardViewportHandle::close);
    assert!(h.with(|s| s.previous.is_empty() && s.frames.is_empty()));
}

#[test]
fn board_paints_only_the_visible_physical_tiles() {
    let doc = board::parse_ocstate_document(oc_domain::ocstate::create_default_ocstate_content()).unwrap();
    let scene = build_ocstate_scene(&doc);
    let (images, rects, _) = board::render_board_tiles(
        &scene,
        &ProjectResourceEnv::new(""),
        "project",
        Some("table"),
        2.,
        2.,
        -300.,
        -200.,
        180.,
        180.,
    )
    .unwrap();
    assert!(!rects.is_empty() && rects.len() < 9);
    assert_eq!(images.len(), rects.len());
}

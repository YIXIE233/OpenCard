use super::*;
use oc_domain::{
    TriField,
    card::*,
    geometry::{Point2D, Rect2D},
};

fn block(kind: BlockKind, id: &str, fields: &[(&str, &str)]) -> LocatedBlock {
    let mut block = CardBlock::defaults(kind);
    block.fields.insert("id".into(), id.into());
    for &(k, v) in fields {
        block.fields.insert(k.into(), v.into());
    }
    LocatedBlock {
        block,
        location: ChildLocation::Simple {
            id: format!("{id}-loc"),
            anchor: "lt".into(),
            x: "0".into(),
            y: "0".into(),
        },
    }
}
fn get<'a>(p: &'a Proof, id: &str, key: &str) -> &'a str {
    let i = p.places[id].node_index;
    let CardStoredValue::String(s) = &p.blocks[i].fields[key] else {
        panic!("expected string")
    };
    s
}

#[test]
fn custom_block_node_limit_is_configurable() {
    let face = CardFace {
        children: vec![block(BlockKind::Custom, "root", &[("source", "large")])],
        ..Default::default()
    };
    let proof = compile_face_with_limits(
        &face, 63.0, 88.0, "project",
        |_, scope| {
            let mut root = CardBlock::defaults(BlockKind::SimpleContainer);
            root.children = (0..1_000)
                .map(|n| block(BlockKind::Shape, &format!("node-{n}"), &[]))
                .collect();
            Some((root, scope.to_owned()))
        },
        None,
        CustomBlockLimits { max_nodes: 1_000, ..Default::default() },
    );
    assert_eq!(proof.scene.nodes.len(), 1_000);
    assert!(matches!(
        proof.diagnostics.as_slice(),
        [CompileDiagnostic::CustomExpansionLimited { .. }]
    ));
}

#[test]
fn source_guard_is_per_call_stack_and_private_fields_are_not_rebound() {
    let mut face = CardFace::default();
    for id in ["one", "two", "gone"] {
        let src = if id == "gone" { "missing" } else { "frame" };
        face.children.push(block(
            BlockKind::Custom,
            id,
            &[("source", src), ("width", "12mm"), ("height", "99mm")],
        ));
    }
    let proof = compile_face_with(
        &face,
        70.0,
        90.0,
        "host",
        |src, _| {
            if src != "frame" {
                return None;
            }
            let mut root = block(
                BlockKind::SimpleContainer,
                "frame",
                &[("width", "8mm"), ("height", "15mm")],
            );
            root.block.fields.insert(
                "publicFields".into(),
                CardStoredValue::Array(vec!["width".into(), "id".into()]),
            );
            root.block
                .children
                .push(block(BlockKind::Image, "image", &[("source", "logo")]));
            Some((root.block, "pkg".into()))
        },
        None,
    );
    assert_eq!(proof.scene.nodes.len(), 5);
    for id in ["one", "two"] {
        assert_eq!(get(&proof, id, "width"), "12mm");
        assert_eq!(get(&proof, id, "height"), "15mm");
        let place = &proof.places[id];
        assert_eq!(place.fields.len(), 1);
        assert_eq!(proof.field_scope(place.node_index, "width"), "host");
        assert_eq!(proof.field_scope(place.node_index, "height"), "pkg");
        let img = &proof.places[&format!("{id}/image")];
        assert!(img.fields.is_empty());
        assert_eq!(proof.scopes[img.node_index], "pkg");
        assert_eq!(
            proof.scene.nodes[img.node_index].parent_id.as_deref(),
            Some(id)
        );
    }
    assert!(
        matches!(proof.diagnostics.as_slice(),[CompileDiagnostic::CustomSourceUnavailable{block_id,..}] if block_id=="gone")
    );
}

#[test]
fn custom_depth_budget_on_distinct_sources() {
    let face = CardFace {
        children: vec![block(BlockKind::Custom, "start", &[("source", "0")])],
        ..Default::default()
    };
    let proof = compile_face_with(
        &face,
        50.0,
        50.0,
        "host",
        |src, _| {
            let mut template = CardBlock::defaults(BlockKind::SimpleContainer);
            let next = (src.parse::<usize>().unwrap() + 1).to_string();
            template
                .children
                .push(block(BlockKind::Custom, "c", &[("source", &next)]));
            Some((template, "host".into()))
        },
        None,
    );
    assert_eq!(proof.blocks.len(), MAX_DEPTH + 1);
    assert!(
        matches!(proof.diagnostics.as_slice(),[CompileDiagnostic::CustomExpansionLimited{source,..}] if source=="32")
    );
}

#[test]
fn expanded_face_stops_at_exact_node_budget() {
    let face = CardFace {
        children: vec![block(BlockKind::Custom, "template", &[("source", "many")])],
        ..Default::default()
    };
    let proof = compile_face_with(
        &face,
        50.0,
        50.0,
        "host",
        |_, _| {
            let mut template = CardBlock::defaults(BlockKind::SimpleContainer);
            let mut leaf = block(BlockKind::Slot, "s", &[]);
            leaf.block.fields.clear();
            template.children = (0..MAX_NODES).map(|_| leaf.clone()).collect();
            Some((template, "host".into()))
        },
        None,
    );
    assert_eq!(proof.scene.nodes.len(), MAX_NODES);
    assert_eq!(proof.places.len(), MAX_NODES);
    assert!(matches!(
        proof.diagnostics.as_slice(),
        [CompileDiagnostic::CustomExpansionLimited { .. }]
    ));
}

#[test]
fn instance_location_binding_and_read_ticket_share_one_snapshot() {
    let mut doc = CardDocument {
        name: Some("Deck".into()),
        ..Default::default()
    };
    let mut parent = block(
        BlockKind::SimpleContainer,
        "parent",
        &[("width", "50mm"), ("height", "50mm"), ("notes", "P")],
    );
    let text = "{{document:name}}/{{card:name}}/{{face:id}}/{{opposite:id}}/{{parent:notes}}/{{dictionary:title}}/{{price}}";
    parent.block.children.push(block(
        BlockKind::Text,
        "t",
        &[
            ("width", "calc({{price}}mm + 1mm)"),
            ("content", text),
            ("price", "2"),
            ("color", "#777"),
            ("name", "private"),
        ],
    ));
    doc.faces.get_mut(&CardFaceKey::Front).unwrap().id = "F".into();
    doc.faces.get_mut(&CardFaceKey::Back).unwrap().id = "B".into();
    doc.faces
        .get_mut(&CardFaceKey::Front)
        .unwrap()
        .children
        .push(parent);
    let mut base = CardInstanceRecord {
        id: "base".into(),
        name: "original".into(),
        amount: "1".into(),
        extends: vec![],
        exclude_from_export: None,
        data: Default::default(),
    };
    base.data
        .entry("t".into())
        .or_default()
        .insert("price".into(), TriField::Present("8".into()));
    let mut leaf = CardInstanceRecord {
        id: "leaf".into(),
        name: "Leaf".into(),
        extends: vec!["base".into()],
        data: Default::default(),
        ..base.clone()
    };
    doc.instances.push(base);
    let data = leaf.data.entry("t".into()).or_default();
    data.insert("id".into(), TriField::Present("wrong".into()));
    data.insert("name".into(), TriField::Present("wrong".into()));
    data.insert("color".into(), TriField::ExplicitNull);
    leaf.data
        .entry("t-loc".into())
        .or_default()
        .insert("x".into(), TriField::Present("{{price}}mm".into()));
    let mut ctx = BindingContext::default();
    ctx.project.insert("title".into(), "Book".into());
    ctx.dictionary
        .insert("title".into(), "{{project:title}}".into());
    let p = compile_card_with(
        &doc,
        CardFaceKey::Front,
        Some(&leaf),
        "host",
        ctx,
        |_, _| None,
    );
    assert_eq!(get(&p, "t", "content"), "Deck/Leaf/F/B/P/Book/8");
    assert_eq!(get(&p, "t", "name"), "private");
    assert_eq!(get(&p, "t", "color"), "#000000");
    let place = &p.places["t"];
    let rect = p.scene.nodes[place.node_index].local_rect;
    assert_eq!((rect.x, rect.width), (8.0, 9.0));
    assert_eq!(
        place.fields["price"].read_origin,
        ReadOrigin::Instance("base".into())
    );
    assert_eq!(
        place.fields["price"].write_target,
        WriteTarget::Instance("leaf".into())
    );
}

#[test]
fn hit_and_box_respect_nested_reflected_clip_and_singular_transform() {
    let mut outer = block(
        BlockKind::SimpleContainer,
        "o",
        &[
            ("clip", "true"),
            ("width", "20mm"),
            ("height", "20mm"),
            ("scaleX", "-1"),
        ],
    );
    let mut inner = block(
        BlockKind::SimpleContainer,
        "i",
        &[("clip", "true"), ("width", "12mm"), ("height", "15mm")],
    );
    inner.block.children.push(block(
        BlockKind::Shape,
        "s",
        &[("width", "40mm"), ("height", "40mm")],
    ));
    inner.block.children.push(block(
        BlockKind::Shape,
        "zero",
        &[("width", "40mm"), ("height", "40mm"), ("scaleX", "0")],
    ));
    outer.block.children.push(inner);
    let proof = compile_face(
        &CardFace {
            children: vec![outer],
            ..Default::default()
        },
        50.0,
        50.0,
    );
    let scene = &proof.scene;
    assert_eq!(proof.places["s"].clips, vec![1, 0]);
    assert_eq!(hit_test(scene, Point2D::new(17.0, 5.0)), Some(2));
    assert_eq!(hit_test(scene, Point2D::new(5.0, 5.0)), Some(0));
    let select = |x| {
        box_select(
            scene,
            Rect2D {
                x,
                y: 5.0,
                width: 1.0,
                height: 1.0,
            },
        )
    };
    assert_eq!(select(17.0), vec![0, 1, 2]);
    assert_eq!(select(5.0), vec![0]);
    assert!(select(-3.0).is_empty());
}

#[test]
fn flow_axes_hidden_gap_and_paint_order() {
    for (dir, first, second) in [
        ("lr", 0., 12.),
        ("rl", 40., 28.),
        ("tb", 0., 12.),
        ("bt", 40., 28.),
    ] {
        let mut flow = block(
            BlockKind::FlowContainer,
            "flow",
            &[("direction", dir), ("width", "50mm"), ("height", "50mm")],
        );
        for (index, name, z) in [
            ("2", "second", "1"),
            ("0", "first", "2"),
            ("1", "hidden", "0"),
        ] {
            let visible = if name == "hidden" { "false" } else { "true" };
            let mut cell = block(
                BlockKind::Shape,
                name,
                &[
                    ("visible", visible),
                    ("width", "10mm"),
                    ("height", "10mm"),
                    ("zIndex", z),
                ],
            );
            cell.location = ChildLocation::Flow {
                id: name.into(),
                index: index.into(),
                align: "center".into(),
            };
            flow.block.children.push(cell);
        }
        let proof = compile_face(
            &CardFace {
                children: vec![flow],
                ..Default::default()
            },
            50.0,
            50.0,
        );
        for (name, want) in [("first", first), ("second", second)] {
            let r = proof.scene.nodes[proof.places[name].node_index].local_rect;
            assert_eq!(
                if dir == "lr" || dir == "rl" {
                    (r.x, r.y)
                } else {
                    (r.y, r.x)
                },
                (want, 20.0)
            );
        }
        assert_eq!(
            proof
                .scene
                .paint_order
                .iter()
                .map(|&i| proof.blocks[i].id())
                .collect::<Vec<_>>(),
            ["flow", "second", "first"]
        );
    }
}

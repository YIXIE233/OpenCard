use oc_domain::project::*;
use oc_domain::project_json::*;

#[test]
fn profile_json_normalizes_hosts_cover_and_version() {
    let input = r#"{
        "name":" Deck ","cover":"covers\\front.png","openCardVersion":"v1.2.3",
        "remoteResources":{"mode":"allowlist","allowedHosts":["CDN.Example.","cdn.example"]}
    }"#;
    let profile = parse_project_profile_json(input).unwrap();
    assert_eq!(profile.cover.as_deref(), Some("covers/front.png"));
    assert_eq!(profile.open_card_version.as_deref(), Some("1.2.3"));
    assert_eq!(
        profile.remote_resources,
        Some(RemoteResources::Allowlist(vec!["cdn.example".into()]))
    );
    assert_eq!(
        parse_project_profile_json(&serialize_project_profile_json(&profile).unwrap()),
        Some(profile)
    );
    assert!(
        parse_project_profile_json(r#"{"remoteResources":{"mode":"deny","allowedHosts":[]}}"#)
            .is_none()
    );
    assert!(parse_project_profile_json(r#"{"name":1}"#).is_none());
    assert_eq!(
        parse_project_profile_json(r#"{"defaultDpi":144}"#),
        Some(ProjectProfile::default())
    );
}

#[test]
fn font_registry_json_keeps_six_slots_and_merges_composition_ranges() {
    let input = r#"{
        "families":[{"key":"brand","name":" Brand ","files":{
            "light":{"upright":"a.woff"},"normal":{"italic":"b.ttf"},
            "bold":{"upright":"c.otf","italic":"d.woff2"}}}],
        "compositions":[{"key":"mix","name":"Mix","members":[{"fontKey":"brand",
            "ranges":[{"start":65,"end":66},{"start":67,"end":68}]}]}]
    }"#;
    let registry = parse_font_registry_json(input).unwrap();
    assert_eq!(registry.families[0].file_entries().len(), 4);
    assert_eq!(
        registry.compositions[0].members[0].ranges,
        Some(vec![UnicodeRange { start: 65, end: 68 }])
    );
    let encoded = serialize_font_registry_json(&registry).unwrap();
    assert_eq!(parse_font_registry_json(&encoded), Some(registry));
    assert!(parse_font_registry_json(r#"{"families":{}}"#).is_none());
    let invalid = parse_font_registry_json(
        r#"{
        "families":[{"key":"bad key","name":"X","files":{"normal":{"upright":"x.exe"}}}]
    }"#,
    )
    .unwrap();
    assert!(invalid.families.is_empty());
}

#[test]
fn custom_block_json_normalizes_and_drops_invalid_entries() {
    let input = r#"{
        "collections":[{"key":"Hero","name":" Heroes ","blocks":[
            {"key":"Card","source":"blocks\\hero.ocblock"},{"key":"bad","source":"../evil.ocblock"}]}]
    }"#;
    let collections = parse_custom_block_registry_json(input).unwrap();
    assert_eq!(collections[0].key, "hero");
    assert_eq!(
        collections[0].blocks,
        vec![CustomBlockEntry {
            key: "card".into(),
            source: "blocks/hero.ocblock".into()
        }]
    );
    assert_eq!(
        parse_custom_block_registry_json(&serialize_custom_block_registry_json(&collections)),
        Some(collections)
    );
    assert!(parse_custom_block_registry_json("[]").is_none());
    assert!(
        parse_custom_block_registry_json(
            r#"{"collections":[{"key":"ok","name":"","blocks":[]}] }"#
        )
        .unwrap()
        .is_empty()
    );
}

#[test]
fn icon_manifest_json_enforces_set_paths_tint_and_crop() {
    let input = r#"{
        "name":" Main ","icons":[
          {"key":"vector","name":"V","source":"v.svg","tint":"original","pixelated":true},
          {"key":"pixel","name":"P","source":"p.png","tint":"context","pixelated":true,
            "crop":{"x":2,"y":3,"w":8,"h":9}},
          {"key":"bad","name":"B","source":"../x.png"}]
    }"#;
    let series = parse_icon_set_manifest_json("main", input).unwrap();
    assert_eq!(series.icons.len(), 2);
    assert_eq!(series.icons[0].tint, IconTint::Original);
    assert_eq!(
        (series.icons[0].pixelated, series.icons[0].crop),
        (None, None)
    );
    assert_eq!(series.icons[1].tint, IconTint::Original);
    let encoded = serialize_icon_set_manifest_json(&series).unwrap();
    assert_eq!(parse_icon_set_manifest_json("main", &encoded), Some(series));
    let bad_crop = r#"{"name":"Set","icons":[{"key":"x","name":"X","source":"x.png","crop":{"x":0,"y":0,"w":0,"h":1}}]}"#;
    assert!(
        parse_icon_set_manifest_json("set", bad_crop)
            .unwrap()
            .icons
            .is_empty()
    );
    let vector_with_ignored_crop = r#"{"name":"Set","icons":[{"key":"v","name":"V","source":"v.svg","crop":"not-applicable"}]}"#;
    assert_eq!(
        parse_icon_set_manifest_json("set", vector_with_ignored_crop)
            .unwrap()
            .icons
            .len(),
        1
    );
    assert!(parse_icon_set_manifest_json("bad key", input).is_none());
}

#[test]
fn locale_json_checks_keys_and_resolves_exact_primary_or_base() {
    let input = r#"{"active":"","base":{"Title":"Base","body":"Text"},"languages":{"en-US":{"title":"Hello"},"fr":{"Title":"Bonjour"}}}"#;
    let locale = parse_locale_registry_json(input).unwrap();
    assert_eq!(
        resolve_project_dictionary(&locale, Some("en-us")).values[0].1,
        "Hello"
    );
    assert_eq!(
        resolve_project_dictionary(&locale, Some("en-GB")).values[0].1,
        "Hello"
    );
    assert_eq!(
        resolve_project_dictionary(&locale, Some("de")).values[0].1,
        "Base"
    );
    assert_eq!(
        parse_locale_registry_json(&serialize_locale_registry_json(&locale).unwrap()),
        Some(locale)
    );
    assert!(parse_locale_registry_json(r#"{"base":{"1bad":"x"}}"#).is_none());
    assert!(
        parse_locale_registry_json(r#"{"base":{"title":"x"},"languages":{"fr":{"orphan":"x"}}}"#)
            .is_none()
    );
    assert!(parse_locale_registry_json(r#"{"unknown":true}"#).is_none());
}

#[test]
fn export_json_handles_paper_regions_and_preserves_one_trailing_lf() {
    let input = r#"{
        "name":"PDF","documents":["a.ocdocument","a.ocdocument"," "],"selection":"blueprint",
        "rule":{"kind":"pdf","fileName":"cards","dpi":20,"faces":"back","useAmount":false,
          "paper":{"size":"letter","orientation":"landscape","width":215.9,"height":279.4,"columns":2,
            "regions":{"lt":{"content":"Title","textAlign":"start","verticalAlign":"top"},"rb":{"content":"Tail"}}}},
        "output":{"directory":"out","conflict":"skip","openFolder":false},"errorPolicy":"stop",
        "watermark":{"enabled":true,"opacity":2,"size":4},"advanced":true
    }"#;
    let profile = parse_export_profile_json("print", input).unwrap();
    assert_eq!(profile.documents, vec!["a.ocdocument"]);
    match &profile.rule {
        ExportRule::Pdf { dpi, paper, .. } => {
            assert_eq!(*dpi, 300.0);
            assert_eq!(paper.size, ExportPaperSize::Letter);
            assert_eq!(paper.orientation, PaperOrientation::Landscape);
            assert_eq!(
                paper.region(PageRegion::Lt).unwrap().text_align,
                ExportTextAlign::Start
            );
            assert_eq!(
                paper.region(PageRegion::Rb).unwrap().vertical_align,
                ExportVerticalAlign::Center
            );
        }
        _ => panic!("pdf rule expected"),
    }
    let encoded = serialize_export_profile_json(&profile);
    assert!(encoded.ends_with("}\n"));
    let decoded = parse_export_profile_json("print", encoded.trim_end()).unwrap();
    assert_eq!(decoded, profile);
    assert!(parse_export_profile_json("x", "not json").is_none());
}

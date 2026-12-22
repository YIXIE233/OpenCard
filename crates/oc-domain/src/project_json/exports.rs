use super::common::*;
use crate::json_value::JsonValue as J;
use crate::project::*;

fn export_option<'a>(value: Option<&'a str>, options: &[&'a str], fallback: &'a str) -> &'a str {
    value
        .filter(|item| options.contains(item))
        .unwrap_or(fallback)
}
fn export_number(value: Option<&J>, fallback: f64, min: f64) -> f64 {
    value
        .and_then(number)
        .filter(|number| *number >= min)
        .unwrap_or(fallback)
}
fn export_string<'a>(value: Option<&'a J>, fallback: &'a str) -> &'a str {
    value.and_then(string).unwrap_or(fallback)
}
fn export_regions(value: Option<&J>) -> [Option<ExportRegion>; 9] {
    let mut regions = [const { None }; 9];
    for region in PageRegion::ALL {
        if let Some(item) = value.and_then(|value| value.get(region.as_str())) {
            if item.object().is_none() {
                continue;
            }
            let fallback = create_export_region(region);
            let index = PageRegion::ALL
                .iter()
                .position(|candidate| *candidate == region)
                .unwrap();
            regions[index] = Some(ExportRegion {
                content: export_string(field(item, "content"), "").to_owned(),
                text_align: match export_option(
                    text(item, "textAlign"),
                    &["start", "center", "end", "justify"],
                    match fallback.text_align {
                        ExportTextAlign::Start => "start",
                        ExportTextAlign::Center => "center",
                        _ => "end",
                    },
                ) {
                    "start" => ExportTextAlign::Start,
                    "center" => ExportTextAlign::Center,
                    "end" => ExportTextAlign::End,
                    _ => ExportTextAlign::Justify,
                },
                vertical_align: match export_option(
                    text(item, "verticalAlign"),
                    &["top", "center", "bottom"],
                    "center",
                ) {
                    "top" => ExportVerticalAlign::Top,
                    "bottom" => ExportVerticalAlign::Bottom,
                    _ => ExportVerticalAlign::Center,
                },
            });
        }
    }
    regions
}

fn parse_paper(value: Option<&J>) -> ExportPaper {
    let default = create_export_paper();
    let size = match export_option(
        value.and_then(|v| text(v, "size")),
        &[
            "a3", "a4", "a5", "b5", "letter", "legal", "tabloid", "custom",
        ],
        "a4",
    ) {
        "a3" => ExportPaperSize::A3,
        "a5" => ExportPaperSize::A5,
        "b5" => ExportPaperSize::B5,
        "letter" => ExportPaperSize::Letter,
        "legal" => ExportPaperSize::Legal,
        "tabloid" => ExportPaperSize::Tabloid,
        "custom" => ExportPaperSize::Custom,
        _ => ExportPaperSize::A4,
    };
    let get = |key: &str, fallback: (f64, f64)| -> f64 {
        value
            .and_then(|v| field(v, key))
            .and_then(number)
            .filter(|number| *number >= fallback.1)
            .unwrap_or(fallback.0)
    };
    let orientation = export_option(
        value.and_then(|v| text(v, "orientation")),
        &["portrait", "landscape"],
        "portrait",
    );
    let placement = export_option(
        value.and_then(|v| text(v, "placement")),
        &["center", "top-left", "distribute"],
        "center",
    );
    let duplex = export_option(
        value.and_then(|v| text(v, "duplex")),
        &["none", "long-edge", "short-edge"],
        "none",
    );
    let paper = ExportPaper {
        size,
        width: get("width", (default.width, 1.0)),
        height: get("height", (default.height, 1.0)),
        orientation: if orientation == "landscape" {
            PaperOrientation::Landscape
        } else {
            PaperOrientation::Portrait
        },
        margin_top: get("marginTop", (default.margin_top, 0.0)),
        margin_right: get("marginRight", (default.margin_right, 0.0)),
        margin_bottom: get("marginBottom", (default.margin_bottom, 0.0)),
        margin_left: get("marginLeft", (default.margin_left, 0.0)),
        gap_x: get("gapX", (default.gap_x, 0.0)),
        gap_y: get("gapY", (default.gap_y, 0.0)),
        columns: get("columns", (default.columns as f64, 0.0)).floor() as u32,
        rows: get("rows", (default.rows as f64, 0.0)).floor() as u32,
        placement: match placement {
            "top-left" => PaperPlacement::TopLeft,
            "distribute" => PaperPlacement::Distribute,
            _ => PaperPlacement::Center,
        },
        crop_marks: value
            .and_then(|v| field(v, "cropMarks"))
            .and_then(boolean)
            .unwrap_or(true),
        duplex: match duplex {
            "long-edge" => PaperDuplex::LongEdge,
            "short-edge" => PaperDuplex::ShortEdge,
            _ => PaperDuplex::None,
        },
        regions: export_regions(value.and_then(|v| field(v, "regions"))),
    };
    paper
}

fn parse_export_rule(value: Option<&J>) -> ExportRule {
    let kind = value.and_then(|v| text(v, "kind")).unwrap_or("");
    let dpi = export_number(value.and_then(|v| field(v, "dpi")), 300.0, 72.0);
    let faces = match export_option(
        value.and_then(|v| text(v, "faces")),
        &["front", "back", "both"],
        if kind == "pdf" { "front" } else { "both" },
    ) {
        "front" => ExportFaces::Front,
        "back" => ExportFaces::Back,
        _ => ExportFaces::Both,
    };
    if kind == "pdf" {
        ExportRule::Pdf {
            file_name: export_string(value.and_then(|v| field(v, "fileName")), "cards").to_owned(),
            dpi,
            faces,
            use_amount: value
                .and_then(|v| field(v, "useAmount"))
                .and_then(boolean)
                .unwrap_or(true),
            paper: parse_paper(value.and_then(|v| field(v, "paper"))),
        }
    } else {
        let kind = if kind == "objects" {
            ExportImageRuleKind::Objects
        } else {
            ExportImageRuleKind::Images
        };
        let file_name = export_string(
            value.and_then(|v| field(v, "fileName")),
            default_export_file_name(kind),
        )
        .to_owned();
        let format = if value.and_then(|v| text(v, "format")) == Some("jpeg") {
            ExportImageFormat::Jpeg
        } else {
            ExportImageFormat::Png
        };
        let quality = export_number(value.and_then(|v| field(v, "quality")), 0.92, 0.1).min(1.0);
        ExportRule::Images {
            kind,
            file_name,
            format,
            quality,
            dpi,
            faces,
        }
    }
}

fn parse_watermark(value: Option<&J>) -> ExportWatermark {
    let default = create_export_watermark();
    let density = match value.and_then(|v| text(v, "density")) {
        Some("sparse") => ExportWatermarkDensity::Sparse,
        Some("dense") => ExportWatermarkDensity::Dense,
        _ => ExportWatermarkDensity::Normal,
    };
    ExportWatermark {
        enabled: value
            .and_then(|v| field(v, "enabled"))
            .and_then(boolean)
            .unwrap_or(false),
        text: export_string(value.and_then(|v| field(v, "text")), "").to_owned(),
        angle: value
            .and_then(|v| field(v, "angle"))
            .and_then(number)
            .unwrap_or(default.angle),
        density,
        opacity: export_number(
            value.and_then(|v| field(v, "opacity")),
            default.opacity,
            0.0,
        )
        .min(1.0),
        size: export_number(value.and_then(|v| field(v, "size")), default.size, 1.0),
        color: export_string(value.and_then(|v| field(v, "color")), &default.color).to_owned(),
    }
}

pub fn parse_export_profile_json(id: &str, text_value: &str) -> Option<ExportProfile> {
    let value = parse_json(text_value).ok()?;
    let root = object(&value)?;
    let output = field(&value, "output");
    let output = ExportOutput {
        directory: export_string(output.and_then(|v| field(v, "directory")), "").to_owned(),
        conflict: if output.and_then(|v| text(v, "conflict")) == Some("skip") {
            ExportOutputConflict::Skip
        } else {
            ExportOutputConflict::Replace
        },
        open_folder: output
            .and_then(|v| field(v, "openFolder"))
            .and_then(boolean)
            .unwrap_or(true),
    };
    let documents = array(&value, "documents")
        .unwrap_or(&[])
        .iter()
        .filter_map(string)
        .filter(|path| !path.trim().is_empty())
        .map(str::to_owned)
        .collect::<Vec<_>>();
    let selection = match text(&value, "selection") {
        Some("instances") => ExportSelection::Instances,
        Some("blueprint") => ExportSelection::Blueprint,
        _ => ExportSelection::BlueprintAndInstances,
    };
    let profile = ExportProfile {
        id: id.to_owned(),
        name: export_string(field(&value, "name"), id).to_owned(),
        documents,
        selection,
        rule: parse_export_rule(field(&value, "rule")),
        output,
        error_policy: if text(&value, "errorPolicy") == Some("stop") {
            ExportErrorPolicy::Stop
        } else {
            ExportErrorPolicy::Continue
        },
        watermark: parse_watermark(field(&value, "watermark")),
        advanced: field(&value, "advanced").and_then(boolean).unwrap_or(false),
    };
    let _ = root;
    Some(normalize_export_profile(&profile))
}

fn paper_json(paper: &ExportPaper) -> J {
    let mut regions = Vec::new();
    for region in PageRegion::ALL {
        if let Some(value) = paper.region(region) {
            regions.push((
                region.as_str().to_string(),
                obj(vec![
                    ("content", string_value(value.content.clone())),
                    (
                        "textAlign",
                        string_value(match value.text_align {
                            ExportTextAlign::Start => "start",
                            ExportTextAlign::Center => "center",
                            ExportTextAlign::End => "end",
                            ExportTextAlign::Justify => "justify",
                        }),
                    ),
                    (
                        "verticalAlign",
                        string_value(match value.vertical_align {
                            ExportVerticalAlign::Top => "top",
                            ExportVerticalAlign::Center => "center",
                            ExportVerticalAlign::Bottom => "bottom",
                        }),
                    ),
                ]),
            ));
        }
    }
    obj(vec![
        (
            "size",
            string_value(match paper.size {
                ExportPaperSize::A3 => "a3",
                ExportPaperSize::A4 => "a4",
                ExportPaperSize::A5 => "a5",
                ExportPaperSize::B5 => "b5",
                ExportPaperSize::Letter => "letter",
                ExportPaperSize::Legal => "legal",
                ExportPaperSize::Tabloid => "tabloid",
                ExportPaperSize::Custom => "custom",
            }),
        ),
        ("width", number_value(paper.width)),
        ("height", number_value(paper.height)),
        (
            "orientation",
            string_value(if paper.orientation == PaperOrientation::Portrait {
                "portrait"
            } else {
                "landscape"
            }),
        ),
        ("marginTop", number_value(paper.margin_top)),
        ("marginRight", number_value(paper.margin_right)),
        ("marginBottom", number_value(paper.margin_bottom)),
        ("marginLeft", number_value(paper.margin_left)),
        ("gapX", number_value(paper.gap_x)),
        ("gapY", number_value(paper.gap_y)),
        ("columns", number_value(paper.columns)),
        ("rows", number_value(paper.rows)),
        (
            "placement",
            string_value(match paper.placement {
                PaperPlacement::Center => "center",
                PaperPlacement::TopLeft => "top-left",
                PaperPlacement::Distribute => "distribute",
            }),
        ),
        ("cropMarks", J::Bool(paper.crop_marks)),
        (
            "duplex",
            string_value(match paper.duplex {
                PaperDuplex::None => "none",
                PaperDuplex::LongEdge => "long-edge",
                PaperDuplex::ShortEdge => "short-edge",
            }),
        ),
        ("regions", J::Object(regions)),
    ])
}

fn rule_json(rule: &ExportRule) -> J {
    match rule {
        ExportRule::Images {
            kind,
            file_name,
            format,
            quality,
            dpi,
            faces,
        } => obj(vec![
            (
                "kind",
                string_value(if *kind == ExportImageRuleKind::Images {
                    "images"
                } else {
                    "objects"
                }),
            ),
            ("fileName", string_value(file_name.clone())),
            (
                "format",
                string_value(if *format == ExportImageFormat::Png {
                    "png"
                } else {
                    "jpeg"
                }),
            ),
            ("quality", number_value(*quality)),
            ("dpi", number_value(*dpi)),
            ("faces", string_value(export_faces(*faces))),
        ]),
        ExportRule::Pdf {
            file_name,
            dpi,
            faces,
            use_amount,
            paper,
        } => obj(vec![
            ("kind", string_value("pdf")),
            ("fileName", string_value(file_name.clone())),
            ("dpi", number_value(*dpi)),
            ("faces", string_value(export_faces(*faces))),
            ("useAmount", J::Bool(*use_amount)),
            ("paper", paper_json(paper)),
        ]),
    }
}

fn export_faces(faces: ExportFaces) -> &'static str {
    match faces {
        ExportFaces::Front => "front",
        ExportFaces::Back => "back",
        ExportFaces::Both => "both",
    }
}

pub fn serialize_export_profile_json(profile: &ExportProfile) -> String {
    let profile = normalize_export_profile(profile);
    let watermark = &profile.watermark;
    let root = obj(vec![
        ("name", string_value(profile.name)),
        (
            "documents",
            arr(profile.documents.into_iter().map(string_value)),
        ),
        (
            "selection",
            string_value(match profile.selection {
                ExportSelection::Instances => "instances",
                ExportSelection::Blueprint => "blueprint",
                ExportSelection::BlueprintAndInstances => "blueprint-and-instances",
            }),
        ),
        ("rule", rule_json(&profile.rule)),
        (
            "output",
            obj(vec![
                ("directory", string_value(profile.output.directory)),
                (
                    "conflict",
                    string_value(
                        if profile.output.conflict == ExportOutputConflict::Replace {
                            "replace"
                        } else {
                            "skip"
                        },
                    ),
                ),
                ("openFolder", J::Bool(profile.output.open_folder)),
            ]),
        ),
        (
            "errorPolicy",
            string_value(if profile.error_policy == ExportErrorPolicy::Continue {
                "continue"
            } else {
                "stop"
            }),
        ),
        (
            "watermark",
            obj(vec![
                ("enabled", J::Bool(watermark.enabled)),
                ("text", string_value(watermark.text.clone())),
                ("angle", number_value(watermark.angle)),
                (
                    "density",
                    string_value(match watermark.density {
                        ExportWatermarkDensity::Sparse => "sparse",
                        ExportWatermarkDensity::Normal => "normal",
                        ExportWatermarkDensity::Dense => "dense",
                    }),
                ),
                ("opacity", number_value(watermark.opacity)),
                ("size", number_value(watermark.size)),
                ("color", string_value(watermark.color.clone())),
            ]),
        ),
        ("advanced", J::Bool(profile.advanced)),
    ]);
    format!("{}\n", pretty(&root))
}

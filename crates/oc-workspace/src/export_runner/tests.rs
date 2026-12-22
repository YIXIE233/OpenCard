use super::*;
use oc_domain::{DocRev, source::Source};
use std::sync::atomic::AtomicUsize;

fn freeze() -> CommittedFreeze {
    let raw = concat!(
        r#"{"name":"Deck","width":"63","height":"88","bleed":"1","instances":["#,
        r#"{"id":"a","name":"{{dictionary:red}} / A","amount":"2.7"},"#,
        r#"{"id":"x","name":"X","excludeFromExport":"true"}]}"#
    );
    CommittedFreeze::new(
        DocRev(7),
        [("a.ocdocument".into(), Source::from_str(raw).unwrap())].into(),
    )
}

fn options(dir: &Path) -> ExportOptions {
    let mut opt = ExportOptions::default();
    opt.profile.output.directory = dir.to_string_lossy().into_owned();
    opt.dictionary.insert("red".into(), "红".into());
    opt
}

#[test]
fn front_back_duplicate_names_and_revision_guard() {
    let snap = freeze();
    let mut opts = options(Path::new("out"));
    for (selected, face) in [
        (ExportFaces::Front, ExportFace::Front),
        (ExportFaces::Back, ExportFace::Back),
    ] {
        if let ExportRule::Images {
            faces, file_name, ..
        } = &mut opts.profile.rule
        {
            *faces = selected;
            *file_name = "?:same".into();
        }
        let plan = ExportPlanner::prepare(&snap, &opts).unwrap();
        assert_eq!(plan.entries.len(), 2);
        assert!(plan.entries.iter().all(|e| e.face == face));
        assert!(plan.entries[1].output_path.ends_with("_same_2.png"));
        let stale = CommittedFreeze::new(snap.revision, Default::default());
        assert!(
            ExportRunner::new(None)
                .unwrap()
                .run(
                    &stale,
                    &plan,
                    &painter(None),
                    &CancelToken::default(),
                    "bad"
                )
                .is_err()
        );
    }
}

#[test]
fn selection_variables_suffixes_and_objects() {
    let snap = freeze();
    let mut opts = options(Path::new("out"));
    let plan = ExportPlanner::plan(&snap, &opts).unwrap();
    assert_eq!(plan.len(), 4);
    assert!(plan[2].output_path.ends_with("a_红___A_front.png"));
    opts.profile.rule = create_default_export_rule(ExportImageRuleKind::Objects);
    let plan = ExportPlanner::prepare(&snap, &opts).unwrap();
    assert_eq!(plan.entries.len(), 2);
    assert_eq!(plan.objects.len(), 1);
    assert!(plan.entries.iter().all(
        |e| e.bleed_mm == 0. && e.output_path.parent() == plan.objects[0].output_path.parent()
    ));
    if let ExportRule::Images { file_name, .. } = &mut opts.profile.rule {
        *file_name = "{{bad:key}}".into()
    }
    assert!(matches!(
        ExportPlanner::prepare(&snap, &opts),
        Err(ExportPlanError::UnknownVariable(_))
    ));
}

fn pdf(opts: &mut ExportOptions) {
    opts.profile.selection = ExportSelection::Instances;
    let mut paper = create_export_paper();
    paper.placement = PaperPlacement::TopLeft;
    paper.duplex = PaperDuplex::LongEdge;
    paper.columns = 1;
    paper.rows = 1;
    opts.profile.rule = ExportRule::Pdf {
        file_name: "cards".into(),
        dpi: 300.,
        faces: ExportFaces::Both,
        use_amount: true,
        paper,
    };
}

struct Painter {
    active: AtomicUsize,
    max: AtomicUsize,
    stop_after: Option<usize>,
    calls: AtomicUsize,
}

impl PageRasterizer for Painter {
    fn rasterize(
        &self,
        _: &CommittedFreeze,
        _: &ExportPlan,
        _: ExportPage<'_>,
        token: &CancelToken,
    ) -> Result<RasterizedPage, String> {
        let n = self.active.fetch_add(1, Ordering::AcqRel) + 1;
        self.max.fetch_max(n, Ordering::AcqRel);
        std::thread::sleep(std::time::Duration::from_millis(3));
        if Some(self.calls.fetch_add(1, Ordering::AcqRel)) == self.stop_after {
            token.cancel()
        }
        self.active.fetch_sub(1, Ordering::AcqRel);
        Ok(RasterizedPage {
            encoded: vec![0xff, 0xd8, 0xff, 0xd9],
            slots: vec![("hidden".into(), None)],
        })
    }
}
fn painter(stop_after: Option<usize>) -> Painter {
    Painter {
        active: 0.into(),
        max: 0.into(),
        calls: 0.into(),
        stop_after,
    }
}

#[tokio::test]
async fn two_inflight_pdf_order_amount_duplex_latest_and_cancel_cleanup() {
    let dir = tempfile::tempdir().unwrap();
    let snap = freeze();
    let mut opts = options(dir.path());
    pdf(&mut opts);
    let plan = ExportPlanner::prepare(&snap, &opts).unwrap();
    assert_eq!(plan.sheets.len(), 4);
    assert_eq!(plan.sheets[1].placements[0].x, 210. - 10. - 65.);
    assert_eq!(plan.sheets[0].crop_marks.len(), 8);
    let (handle, mut events) = WorkspaceHandle::new();
    let runner = ExportRunner::new(Some(handle)).unwrap();
    let p = painter(None);
    let report = runner
        .run(&snap, &plan, &p, &CancelToken::default(), "pdf")
        .unwrap();
    assert_eq!(report.completed, 4);
    assert!(p.max.load(Ordering::Acquire) <= 2);
    let body = fs::read(dir.path().join("cards.pdf")).unwrap();
    let text = String::from_utf8_lossy(&body);
    assert!(text.contains("/MediaBox [0 0 595.276 841.890]") && text.contains("xref"));
    assert_eq!(
        events.next_batch().await.unwrap(),
        [crate::EventEnvelope::LatestProgress(LatestProgress {
            job_id: "pdf".into(),
            completed: 4,
            total: 4
        })]
    );
    let result = runner
        .run(
            &snap,
            &plan,
            &painter(Some(2)),
            &CancelToken::default(),
            "cancel",
        )
        .unwrap();
    assert!(result.cancelled);
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    assert_eq!(fs::read(dir.path().join("cards.pdf")).unwrap(), body);
}

#[test]
fn objects_include_both_faces_and_hidden_slots() {
    let dir = tempfile::tempdir().unwrap();
    let snap = freeze();
    let mut opts = options(dir.path());
    opts.profile.rule = create_default_export_rule(ExportImageRuleKind::Objects);
    let plan = ExportPlanner::prepare(&snap, &opts).unwrap();
    ExportRunner::new(None)
        .unwrap()
        .run(
            &snap,
            &plan,
            &painter(None),
            &CancelToken::default(),
            "objects",
        )
        .unwrap();
    let json = fs::read_to_string(&plan.objects[0].output_path).unwrap();
    assert!(
        json.contains("hidden")
            && json.contains("front.png")
            && json.contains("back.png")
            && json.ends_with('\n')
    );
}

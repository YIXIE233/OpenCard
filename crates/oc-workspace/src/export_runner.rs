mod planner;
pub mod raster_bridge;
mod sheets;
use crate::{CommittedFreeze, LatestProgress, WorkspaceHandle};
use oc_domain::{
    ocstate::{OcObject, OcObjectFace, OcstateLayoutSlot, create_ocobject_json, is_ocstate_name},
    project::*,
};
pub use planner::*;
use rayon::prelude::*;
use sheets::{Pdf, impose};
pub use sheets::{Placement, Sheet};
use std::{
    fs,
    io::Write,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use tempfile::NamedTempFile;

pub const EXPORT_MAX_IN_FLIGHT: usize = 2;

#[derive(Clone, Default)]
pub struct CancelToken(Arc<AtomicBool>);
impl CancelToken {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Release)
    }
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }
}

pub enum ExportPage<'a> {
    Image(&'a ExportPlanEntry),
    Sheet(&'a Sheet),
}

/// The painter owns geometry, including visibility, transformed slot AABBs and masks.
/// A hidden slot has no layout but is still declared in the object.
pub struct RasterizedPage {
    pub encoded: Vec<u8>,
    pub slots: Vec<(String, Option<OcstateLayoutSlot>)>,
}

pub trait PageRasterizer: Send + Sync {
    /// Return PNG/JPEG for an image or an opaque RGB JPEG (quality .95) for a sheet.
    /// Poll cancel before each placement in a sheet.
    fn rasterize(
        &self,
        freeze: &CommittedFreeze,
        plan: &ExportPlan,
        page: ExportPage<'_>,
        cancel: &CancelToken,
    ) -> Result<RasterizedPage, String>;
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExportReport {
    pub completed: usize,
    pub total: usize,
    pub cancelled: bool,
}

pub struct ExportRunner {
    events: Option<WorkspaceHandle>,
    permits: tokio::sync::Semaphore,
    pool: rayon::ThreadPool,
}

impl ExportRunner {
    pub fn new(events: Option<WorkspaceHandle>) -> Result<Self, String> {
        let cpus = std::thread::available_parallelism()
            .map(usize::from)
            .unwrap_or(1);
        let pool = rayon::ThreadPoolBuilder::new()
            .num_threads(cpus.saturating_sub(1).max(1))
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            events,
            pool,
            permits: tokio::sync::Semaphore::new(EXPORT_MAX_IN_FLIGHT),
        })
    }

    /// A permit covers both raster and pending write. Acquire each batch together:
    /// no worker waits on a sibling, and concurrent jobs cannot allocate a third page.
    pub fn run(
        &self,
        freeze: &CommittedFreeze,
        plan: &ExportPlan,
        painter: &dyn PageRasterizer,
        cancel: &CancelToken,
        job_id: &str,
    ) -> Result<ExportReport, String> {
        if plan.revision != freeze.revision
            || plan.entries.is_empty()
            || plan.documents.iter().any(|(key, hash)| {
                freeze
                    .sources()
                    .get(key)
                    .is_none_or(|s| blake3::hash(s.as_bytes()) != *hash)
            })
        {
            return Err("invalid or stale export plan".into());
        }
        let pdf = matches!(plan.profile.rule, ExportRule::Pdf { .. });
        let total = if pdf {
            plan.sheets.len()
        } else {
            plan.entries.len()
        };
        let mut report = ExportReport {
            completed: 0,
            total,
            cancelled: false,
        };
        if cancel.is_cancelled() {
            report.cancelled = true;
            return Ok(report);
        }
        let path = &plan.entries[0].output_path;
        let skip = plan.profile.output.conflict == ExportOutputConflict::Skip;
        if pdf && skip && path.exists() {
            return Ok(report);
        }
        let mut temp = if pdf { Some(temporary(path)?) } else { None };
        let mut writer = temp
            .as_mut()
            .map(|f| Pdf::start(f.as_file_mut(), total))
            .transpose()
            .map_err(io_error)?;
        let mut object = OcObject::default();
        for start in (0..total).step_by(EXPORT_MAX_IN_FLIGHT) {
            if cancel.is_cancelled() {
                break;
            }
            let end = (start + EXPORT_MAX_IN_FLIGHT).min(total);
            let _window = self
                .permits
                .try_acquire_many((end - start) as u32)
                .map_err(|_| "export runner busy")?;
            let batch: Vec<_> = self.pool.install(|| {
                (start..end)
                    .into_par_iter()
                    .map(|index| {
                        if cancel.is_cancelled() {
                            return Ok(None);
                        }
                        let page = if pdf {
                            ExportPage::Sheet(&plan.sheets[index])
                        } else {
                            ExportPage::Image(&plan.entries[index])
                        };
                        painter.rasterize(freeze, plan, page, cancel).map(Some)
                    })
                    .collect()
            });
            for (i, result) in (start..end).zip(batch) {
                if cancel.is_cancelled() {
                    break;
                }
                let Some(page) = result? else { break };
                if let Some(writer) = writer.as_mut() {
                    let ExportRule::Pdf { dpi, .. } = plan.profile.rule else {
                        unreachable!()
                    };
                    writer
                        .push(&plan.sheets[i], &page.encoded, dpi)
                        .map_err(io_error)?;
                } else {
                    let entry = &plan.entries[i];
                    let dest = &entry.output_path;
                    if !plan.objects.is_empty() {
                        let mut face = OcObjectFace {
                            w: entry.width_mm,
                            h: entry.height_mm,
                            image: dest.file_name().unwrap().to_string_lossy().into_owned(),
                            layout: Default::default(),
                        };
                        let mut names = std::collections::HashSet::new();
                        for (name, layout) in page.slots {
                            if !is_ocstate_name(&name) || !names.insert(name.clone()) {
                                return Err(format!("invalid-slot: {name}"));
                            }
                            if !object.slots.contains(&name) {
                                object.slots.push(name.clone())
                            }
                            if let Some(layout) = layout {
                                face.layout.insert(name, layout);
                            }
                        }
                        object.faces.insert(entry.face.as_str().into(), face);
                    }
                    write_output(dest, &page.encoded, cancel, skip)?;
                    if !plan.objects.is_empty() && entry.face == ExportFace::Back {
                        let def = &plan.objects[i / 2];
                        write_output(
                            &def.output_path,
                            create_ocobject_json(&object)?.as_bytes(),
                            cancel,
                            skip,
                        )?;
                        object = OcObject::default();
                    }
                }
                if cancel.is_cancelled() {
                    break;
                }
                report.completed += 1;
                if let Some(events) = &self.events {
                    let _ = events.publish_progress(LatestProgress {
                        job_id: job_id.into(),
                        completed: report.completed as u64,
                        total: total as u64,
                    });
                }
            }
        }
        if let Some(writer) = writer
            && !cancel.is_cancelled()
        {
            writer.finish().map_err(io_error)?
        }
        if let Some(file) = temp {
            persist(file, path, cancel)?
        }
        report.cancelled = cancel.is_cancelled();
        Ok(report)
    }
}

fn io_error(e: std::io::Error) -> String {
    e.to_string()
}

fn temporary(path: &Path) -> Result<NamedTempFile, String> {
    let dir = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(dir).map_err(io_error)?;
    tempfile::Builder::new()
        .prefix(".oc-export-")
        .tempfile_in(dir)
        .map_err(io_error)
}

fn persist(file: NamedTempFile, path: &Path, cancel: &CancelToken) -> Result<(), String> {
    file.as_file().sync_all().map_err(io_error)?;
    if !cancel.is_cancelled() {
        file.persist(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn write_output(path: &Path, data: &[u8], cancel: &CancelToken, skip: bool) -> Result<(), String> {
    if skip && path.exists() {
        return Ok(());
    }
    let mut temp = temporary(path)?;
    for chunk in data.chunks(65536) {
        if cancel.is_cancelled() {
            return Ok(());
        }
        temp.write_all(chunk).map_err(io_error)?;
    }
    persist(temp, path, cancel)
}

#[cfg(test)]
mod tests;

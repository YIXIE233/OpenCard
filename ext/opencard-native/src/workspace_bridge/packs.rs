//! .ocpack bridge: inspect, entry read, cover read, and blocking build.

use super::OcWorkspaceSession;
use nsh_core::prelude::{Instance, JsObject};
use oc_host::package::{
    BuildProgress, ReadResourcePackageRequest, ResourcePackageBuildRequest, build_resource_package_blocking,
    read_resource_package, read_resource_package_cover,
};
use oc_workspace::{LatestProgress, ReliableEvent, WorkspaceHandle};
use serde_json::{Value, json};
use std::path::Path;

const BUILD_JOB_ID: &str = "ocpack-build";

#[derive(JsObject)]
pub struct PackageListing {
    pub packages: Vec<PackageSummary>,
    pub unreadable: Vec<UnreadablePackage>,
}

#[derive(JsObject)]
pub struct UnreadablePackage {
    pub relative: String,
    pub reason: String,
}

#[derive(JsObject)]
pub struct PackageSummary {
    pub relative: String,
    pub fingerprint: String,
    pub coordinate: String,
    pub title: String,
    pub cover: String,
    pub fonts: Vec<PackageResource>,
    pub icon_series: Vec<PackageResource>,
    pub block_collections: Vec<PackageResource>,
}

#[derive(JsObject)]
pub struct PackageResource {
    pub key: String,
    pub title: String,
    pub count: i64,
}

fn resources(entries: &[oc_workspace::PublicResource]) -> Vec<PackageResource> {
    entries.iter().map(|item| PackageResource {
        key: item.key.clone(), title: item.title.clone(), count: item.count.into(),
    }).collect()
}

fn listing(env: &oc_workspace::ProjectResourceEnv) -> PackageListing {
    let mut result = PackageListing { packages: vec![], unreadable: vec![] };
    for entry in env.package_listing() {
        let relative = entry.relative.clone();
        match &entry.inspection {
            Err(reason) => result.unreadable.push(UnreadablePackage { relative, reason: reason.clone() }),
            Ok(pkg) => result.packages.push(PackageSummary {
                relative,
                fingerprint: pkg.fingerprint.clone(),
                coordinate: pkg.coordinate.clone(),
                title: pkg.title.clone(),
                cover: pkg.cover.clone(),
                fonts: resources(&pkg.fonts),
                icon_series: resources(&pkg.icon_series),
                block_collections: resources(&pkg.block_collections),
            }),
        }
    }
    result
}

pub(super) async fn project_packages(this: Instance<OcWorkspaceSession>, refresh: bool) -> Result<PackageListing, String> {
    if this.is_disposed() {
        return Err("Workspace closed before reading packages".into());
    }
    if !refresh {
        return this.with(|s| s.project_ref().map(|p| listing(&p.env)));
    }
    let (epoch, request, mut env) = this.with_mut(|s| s.project_mut().map(|p| {
        p.package_epoch += 1;
        (p.epoch, p.package_epoch, p.env.clone())
    }))?;
    let updated = tokio::task::spawn_blocking(move || {
        env.reload_packages().map(|()| env).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())??;
    // The JS owner may have released this instance while the archive checks were running.
    if this.is_disposed() {
        return Err("Workspace closed while reading packages".into());
    }
    this.with_mut(|s| {
        let p = s.project_mut()?;
        if p.epoch != epoch {
            return Err("Project changed while reading packages".into());
        }
        if p.package_epoch == request {
            p.env = updated;
        }
        Ok(listing(&p.env))
    })
}

impl OcWorkspaceSession {
    /// Read one entry from a package through the project mmap VFS.
    pub(super) fn pack_read_entry_sync(&mut self, path: &str, entry: &str) -> Result<String, String> {
        self.flush_pending_reliable();
        let mapped = self.project_ref()?.packs.open(Path::new(path)).map_err(|e| e.to_string())?;
        let bytes = mapped.read_entry(entry).map_err(|e| e.to_string())?;
        Ok(entry_json(path, Some(entry), Some(mapped.fingerprint()), &bytes))
    }

    /// Synchronous build core for tests and non-async callers.
    #[cfg(test)]
    pub(super) fn pack_build_blocking_sync(
        &mut self,
        request: ResourcePackageBuildRequest,
    ) -> Result<oc_host::package::ResourcePackageBuildResult, String> {
        let mut noop = |_progress: BuildProgress| {};
        build_resource_package_blocking(request, &mut noop)
    }
}

/// Inspect a package and encode manifest plus fingerprint as JSON.
pub(super) async fn pack_inspect_json(path: &str) -> Result<String, String> {
    let inspection = read_resource_package(ReadResourcePackageRequest { source_path: path.to_string() }).await?;
    let manifest: Value = serde_json::from_str(&inspection.manifest_json)
        .unwrap_or_else(|_| Value::String(inspection.manifest_json.clone()));
    Ok(json!({
        "path": path,
        "fingerprint": inspection.fingerprint,
        "manifest": manifest,
        "manifestJson": inspection.manifest_json,
    })
    .to_string())
}

pub(super) async fn pack_cover_image(path: &str, mime: &str) -> Result<Option<nsh_core::element::ImageSrc>, String> {
    let svg = mime == "image/svg+xml";
    let bytes = read_resource_package_cover(ReadResourcePackageRequest { source_path: path.to_string() }).await?;
    if bytes.is_empty() {
        return Ok(None);
    }
    tokio::task::spawn_blocking(move || {
        if svg {
            return Ok(oc_render::painter::render_svg(&bytes, 512.0).map(|pix| {
                nsh_core::element::ImageSrc::rgba(pix.width(), pix.height(), crate::frame::straighten(pix.data()))
            }));
        }
        let reader =
            image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().map_err(|e| e.to_string())?;
        let mut limits = image::Limits::default();
        limits.max_alloc = Some(64 << 20);
        limits.max_image_width = Some(4096);
        limits.max_image_height = Some(4096);
        let mut reader = reader;
        reader.limits(limits);
        let cover = reader.decode().map_err(|e| e.to_string())?.thumbnail(1024, 1024).into_rgba8();
        Ok(Some(nsh_core::element::ImageSrc::rgba(cover.width(), cover.height(), cover.into_raw())))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Build a package on a blocking thread; progress rides the progress lane.
pub(super) async fn pack_build_json(request_json: String, handle: WorkspaceHandle) -> Result<String, String> {
    let request: ResourcePackageBuildRequest =
        serde_json::from_str(&request_json).map_err(|e| format!("invalid pack build request JSON: {e}"))?;
    let progress_handle = handle.clone();
    let joined = tokio::task::spawn_blocking(move || {
        let mut progress = |p: BuildProgress| {
            let _ = progress_handle.publish_progress(LatestProgress {
                job_id: BUILD_JOB_ID.to_string(),
                completed: p.done as u64,
                total: p.total as u64,
            });
        };
        build_resource_package_blocking(request, &mut progress)
    })
    .await
    .map_err(|e| format!("pack build task failed: {e}"))?;
    let result = joined?;
    let _ = handle.send_reliable(ReliableEvent::JobFinished { job_id: BUILD_JOB_ID.to_string() }).await;
    Ok(json!({
        "outputPath": result.output_path,
        "fingerprint": result.fingerprint,
    })
    .to_string())
}

/// Binary entries stay in the mmap VFS, addressed by path + entry.
fn entry_json(path: &str, entry: Option<&str>, fingerprint: Option<&str>, bytes: &[u8]) -> String {
    let mut value = json!({ "path": path, "size": bytes.len() });
    if let Some(entry) = entry {
        value["entry"] = Value::String(entry.to_string());
    }
    if let Some(fingerprint) = fingerprint {
        value["fingerprint"] = Value::String(fingerprint.to_string());
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => {
            value["encoding"] = Value::String("utf8".to_string());
            value["text"] = Value::String(text.to_string());
        }
        Err(_) => {
            value["encoding"] = Value::String("resource".to_string());
            value["source"] = Value::String(format!("{}#{}", path, entry.unwrap_or_default()));
        }
    }
    value.to_string()
}

//! External-open queue plus OS shell, fonts, measuring, and icon services.

use super::OcWorkspaceSession;
use oc_host::{
    app_storage::measure_directories_bytes,
    external_open::{ExternalOpenState, take_external_open_requests},
    file_type_icons::{register_custom_block_icon, register_resource_package_icon},
    os_shell::{
        list_system_font_families, list_system_fonts, open_external_url, open_path, reveal_path,
        trash_path,
    },
};
use oc_workspace::ReliableEvent;
use serde_json::json;
use std::path::{Path, PathBuf};

impl OcWorkspaceSession {
    /// Queue supported external paths and publish OpenRequest events.
    ///
    /// Each path is enqueued individually so only accepted paths become
    /// reliable-lane events; unsent events stay queued, never dropped.
    pub(crate) fn queue_external_open(&mut self, paths: Vec<String>) -> bool {
        self.flush_pending_reliable();
        let mut queued = false;
        for path in &paths {
            let candidate = PathBuf::from(path);
            if self.external.enqueue_paths([candidate.clone()]) {
                queued = true;
                self.pending_reliable
                    .push_back(ReliableEvent::OpenRequest(candidate));
            }
        }
        self.flush_pending_reliable();
        queued
    }

    /// Seed the queue from this process argv (call once at startup).
    ///
    /// Paths arrive pre-filtered by oc-host; they are published on the
    /// reliable lane only, not merged into the drainable startup queue.
    pub(crate) fn seed_external_from_process(&mut self) -> bool {
        let state = ExternalOpenState::from_current_process();
        let paths = take_external_open_requests(&state);
        if paths.is_empty() {
            return false;
        }
        for path in paths {
            self.pending_reliable
                .push_back(ReliableEvent::OpenRequest(PathBuf::from(path)));
        }
        self.flush_pending_reliable();
        true
    }

    /// Parse a JSON string array and queue it as external-open paths.
    pub(super) fn enqueue_external_open_sync(
        &mut self,
        paths_json: &str,
    ) -> Result<String, String> {
        let paths: Vec<String> =
            serde_json::from_str(paths_json).map_err(|e| format!("invalid paths JSON: {e}"))?;
        let queued = self.queue_external_open(paths);
        Ok(json!({ "queued": queued }).to_string())
    }

    /// Drain the startup queue as a JSON string array (recovery path only).
    pub(super) fn drain_external_open_sync(&mut self) -> String {
        let paths = take_external_open_requests(&self.external);
        json!(paths).to_string()
    }
}

/// Reveal a path in the OS file manager.
pub(super) fn reveal_path_sync(path: String) -> Result<(), String> {
    reveal_path(path)
}

/// Open a path with its default OS application.
pub(super) fn open_path_sync(path: String) -> Result<(), String> {
    open_path(path)
}

/// Move a path to the OS trash.
pub(super) fn trash_path_sync(path: String) -> Result<(), String> {
    trash_path(path)
}

/// Register .ocpack and .ocblock icons from a shipped icon directory.
pub(super) fn register_file_type_icons_sync(icon_dir: &str) -> Result<String, String> {
    let dir = Path::new(icon_dir);
    let ocpack = register_resource_package_icon(&dir.join("ocpack.ico"))?;
    let ocblock = register_custom_block_icon(&dir.join("ocblock.ico"))?;
    Ok(json!({ "ocpack": ocpack, "ocblock": ocblock }).to_string())
}

/// Measure directories; byte counts encode as strings (u64 precision).
pub(super) async fn measure_directories_json(directories_json: &str) -> Result<String, String> {
    let directories: Vec<String> = serde_json::from_str(directories_json)
        .map_err(|e| format!("invalid directories JSON: {e}"))?;
    let sizes = measure_directories_bytes(directories).await?;
    let encoded: Vec<String> = sizes.iter().map(u64::to_string).collect();
    Ok(json!(encoded).to_string())
}

pub(super) fn open_url(url: String) -> Result<(), String> {
    open_external_url(url)
}

/// List system font faces as a JSON string.
pub(super) async fn list_system_fonts_json() -> Result<String, String> {
    let fonts = list_system_fonts().await?;
    serde_json::to_string(&fonts).map_err(|e| e.to_string())
}

/// List system font families as a JSON string array.
pub(super) async fn list_system_font_families_json() -> Result<String, String> {
    let families = list_system_font_families().await?;
    Ok(json!(families).to_string())
}

//! Project lifecycle: open/close, file watching, directory pagination.

use super::{OcWorkspaceSession, ProjectState};
use nsh_core::prelude::{Instance, JsObject};
use oc_host::{
    OcPackMmapVfs,
    project_directory::DirectoryScans,
    watcher::{ChangeKind, watch_directory},
};
use oc_workspace::{AddressAdapter, PathChangeKind, ProjectResourceEnv, is_project_contained};
use serde_json::json;
use std::path::{Path, PathBuf};

#[derive(JsObject)]
pub struct ProjectIndexEntry {
    pub name: String,
    pub is_directory: bool,
    pub is_file: bool,
    pub is_symlink: bool,
}

#[derive(JsObject)]
pub struct ProjectIndexPage {
    pub entries: Vec<ProjectIndexEntry>,
    pub done: bool,
}

pub(super) async fn index_page(
    this: Instance<OcWorkspaceSession>,
    path: String,
    request_id: String,
) -> Result<ProjectIndexPage, String> {
    // Keep only this project's cursor store alive while the filesystem blocks.
    if this.is_disposed() {
        return Err("Workspace closed before reading a directory".into());
    }
    let (root, scans, epoch) = this.with(|s| s.project_ref().map(|p| (p.root.clone(), p.scans.clone(), p.epoch)))?;
    let batch = tokio::task::spawn_blocking(move || {
        let dir = resolve_directory(&root, &path)?;
        scans
            .read_project_directory(dir, &request_id, false)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    if this.is_disposed() || this.with(|s| s.project_ref().map(|p| p.epoch))? != epoch {
        return Err("Project changed while reading a directory".into());
    }
    Ok(ProjectIndexPage {
        entries: batch
            .entries
            .into_iter()
            .map(|entry| ProjectIndexEntry {
                name: entry.name,
                is_directory: entry.is_directory,
                is_file: entry.is_file,
                is_symlink: entry.is_symlink,
            })
            .collect(),
        done: batch.done,
    })
}

impl OcWorkspaceSession {
    /// Borrow the open project state or explain why there is none.
    pub(super) fn project_ref(&self) -> Result<&ProjectState, String> {
        self.project.as_ref().ok_or_else(|| "no project is open".to_string())
    }

    /// Borrow the open project state mutably or explain why there is none.
    pub(super) fn project_mut(&mut self) -> Result<&mut ProjectState, String> {
        self.project.as_mut().ok_or_else(|| "no project is open".to_string())
    }

    /// Open a project root and start forwarding watcher batches to the lanes.
    pub(super) fn open_project_sync(&mut self, root: &str) -> Result<String, String> {
        let root = std::fs::canonicalize(root).map_err(|e| format!("cannot canonicalize project root: {e}"))?;
        let env = ProjectResourceEnv::open(root.clone()).map_err(|e| e.to_string())?;
        self.install_project(root, env)
    }

    pub(super) fn install_project(&mut self, root: PathBuf, env: ProjectResourceEnv) -> Result<String, String> {
        if !root.is_dir() {
            return Err(format!("project root is not a directory: {}", root.display()));
        }
        self.flush_pending_reliable();
        if self.project.is_some() {
            let dirty = self.sessions.values().any(|s| !super::documents::detached(s) && s.is_dirty());
            if dirty {
                return Err("project has unsaved sessions; save or close them first".into());
            }
            self.close_project_sync()?;
        }
        let adapter = AddressAdapter::new(root.clone());
        let events = self.events.clone();
        let rescan_root = root.clone();
        let watcher = watch_directory(&root, adapter.echoes(), move |batch| {
            for change in batch.changes {
                let kind = match change.kind {
                    ChangeKind::Content => PathChangeKind::Content,
                    _ => PathChangeKind::Structure,
                };
                let _ = events.publish_path(change.path, kind);
                if let Some(old) = change.old_path {
                    let _ = events.publish_path(old, PathChangeKind::Structure);
                }
            }
            if batch.needs_full_rescan {
                let _ = events.publish_path(rescan_root.clone(), PathChangeKind::Structure);
            }
        })
        .map_err(|e| format!("cannot watch project directory: {e}"))?;
        let epoch = self.next_epoch;
        self.next_epoch += 1;
        self.project = Some(ProjectState {
            root: root.clone(),
            epoch,
            package_epoch: 0,
            adapter,
            env,
            scans: DirectoryScans::default(),
            _watcher: watcher,
            packs: OcPackMmapVfs::new(),
        });
        Ok(json!({
            "root": root.to_string_lossy(), "epoch": epoch
        })
        .to_string())
    }

    /// Close the project; dropping state stops the watcher via its Drop.
    pub(super) fn close_project_sync(&mut self) -> Result<String, String> {
        self.flush_pending_reliable();
        self.project = None;
        self.sessions.retain(|_, s| super::documents::detached(s));
        Ok(json!({ "closed": true }).to_string())
    }

    /// Report open/root/epoch and the live session count.
    pub(super) fn project_info_sync(&mut self) -> Result<String, String> {
        self.flush_pending_reliable();
        let (open, root, epoch) = match &self.project {
            Some(p) => (true, Some(p.root.to_string_lossy().into_owned()), Some(p.epoch)),
            None => (false, None, None),
        };
        Ok(json!({
            "open": open,
            "root": root,
            "epoch": epoch,
            "sessionCount": self.sessions.len(),
        })
        .to_string())
    }

    /// Read one directory page; relative paths resolve under the root.
    pub(super) fn read_project_directory_sync(
        &mut self,
        path: &str,
        request_id: &str,
        include_child_counts: bool,
    ) -> Result<String, String> {
        self.flush_pending_reliable();
        let root = self.project_ref()?.root.clone();
        let candidate = resolve_directory(&root, path)?;
        let batch = self
            .project_mut()?
            .scans
            .read_project_directory(&candidate, request_id, include_child_counts)
            .map_err(|e| e.to_string())?;
        serde_json::to_string(&batch).map_err(|e| e.to_string())
    }

    /// Cancel a paged directory scan.
    pub(super) fn cancel_project_directory_sync(&mut self, request_id: &str) -> Result<String, String> {
        self.project_mut()?.scans.cancel_project_directory(request_id);
        Ok(json!({ "cancelled": true }).to_string())
    }
}

/// Resolve a directory path, refusing anything escaping the project root.
fn resolve_directory(root: &Path, path: &str) -> Result<PathBuf, String> {
    let candidate = if Path::new(path).is_absolute() { PathBuf::from(path) } else { root.join(path) };
    match std::fs::canonicalize(&candidate) {
        Ok(resolved) => {
            if is_project_contained(root, &resolved) {
                Ok(resolved)
            } else {
                Err(format!("directory escapes the project root: {path}"))
            }
        }
        Err(_) => {
            if path.split('/').any(|part| part == "..") || path.contains(char::from(92u8)) {
                Err(format!("directory escapes the project root: {path}"))
            } else {
                Ok(candidate)
            }
        }
    }
}

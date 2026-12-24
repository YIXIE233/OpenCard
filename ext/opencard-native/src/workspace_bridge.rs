//! Thin NSH bridge over oc-workspace / oc-host for the project workspace.

//! Rust stays the single writer: JS sends structured intents carrying
//! (session_id, session_epoch, base_rev, client_seq); no whole-document
//! mirror is ever pushed into JS. Revisions travel as decimal strings.

mod documents;
mod managed;
mod os;
mod packs;
mod project;
#[cfg(test)]
mod tests;

use nsh_core::prelude::*;
use oc_host::{OcPackMmapVfs, project_directory::DirectoryScans, watcher::DirectoryWatcher};
use oc_workspace::{AddressAdapter, CommittedFreeze, ProjectResourceEnv, ReliableEvent, Session, WorkspaceHandle};
use serde_json::json;
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    path::PathBuf,
};

/// State bound to one open project root.
pub(super) struct ProjectState {
    pub(super) root: PathBuf,
    pub(super) epoch: u64,
    pub(super) package_epoch: u64,
    pub(super) adapter: AddressAdapter,
    pub(super) env: ProjectResourceEnv,
    pub(super) scans: DirectoryScans,
    pub(super) _watcher: DirectoryWatcher,
    pub(super) packs: OcPackMmapVfs,
}

#[class]
/// A cover is valid until the owning album or manifest releases it.
pub struct OcPackageCover {
    image: Option<crate::NativeFrame>,
}

#[class]
impl OcPackageCover {
    /// Opaque native frame id, or zero when the package has no usable cover.
    pub fn frame(&self) -> i64 {
        self.image.as_ref().map_or(0, |image| image.id().into())
    }
}

/// Project workspace session exposed to NSH/JS.
#[class]
/// Thin bridge: every method delegates to oc-workspace / oc-host.
pub struct OcWorkspaceSession {
    events: WorkspaceHandle,
    project: Option<ProjectState>,
    pub(crate) sessions: HashMap<String, Session>,
    external: oc_host::external_open::ExternalOpenState,
    pending_reliable: VecDeque<ReliableEvent>,
    next_session: u64,
    freeze_seq: std::cell::Cell<u64>,
    next_epoch: u64,
    temp: Option<tempfile::TempDir>,
    layer_clipboard: Vec<serde_json::Value>,
    limits: oc_render::scene::CustomBlockLimits,
}

#[class]
impl OcWorkspaceSession {
    /// Apply app settings to newly frozen viewport and export environments, including after project switches.
    pub fn set_render_limits(&mut self, depth: i64, nodes: i64) {
        self.limits.max_depth = depth.clamp(1, 128) as usize;
        self.limits.max_nodes = nodes.clamp(1000, 100000) as usize;
    }

    /// Prepare per-user storage or an isolated, lifetime-bound temporary workspace.
    pub fn desktop(&mut self, temporary: bool) -> Result<String, String> {
        crate::desktop::bootstrap(temporary, &mut self.temp)
    }

    /// Read one original OpenCard LazyStore key without flattening its JSON envelope.
    pub fn app_storage_load(&self, path: String, key: String) -> Result<String, String> {
        crate::desktop::load_storage(&path, &key)
    }

    /// Merge one original OpenCard LazyStore key while preserving unknown JSON fields.
    pub fn app_storage_save(&self, path: String, key: String, value: String) -> Result<(), String> {
        crate::desktop::save_storage(&path, &key, &value)
    }

    /// Scan user locale JSON files, including stable parse and size diagnostics.
    pub fn scan_user_locales(&self, path: String) -> Result<String, String> {
        crate::desktop::scan_user_locales(&path)
    }

    /// Repair and atomically replace a supported TrueType font after a native render check.
    pub fn repair_font(&self, path: String) -> Result<String, String> {
        crate::media_bridge::repair_font(&path)
    }

    /// Save a verified repair separately, without changing the source.
    pub fn repair_font_copy(&self, source:String, destination:String) -> Result<String,String> {
        if std::path::Path::new(&destination).try_exists().map_err(|e|e.to_string())? {
            return Err("Choose a new filename for the repaired copy".into());
        }
        crate::media_bridge::repair_font_to(&source,&destination)
    }

    /// Request printing via the installed system PDF handler.
    pub fn print_pdf(&self, path:String) -> Result<(),String> {
        oc_host::os_shell::print_pdf(std::path::Path::new(&path))
    }

    /// Copy an opened PDF to a confirmed user-selected destination.
    pub fn save_pdf_as(&self, source:String, destination:String) -> Result<(),String> {
        let data=std::fs::read(&source).map_err(|e|e.to_string())?;
        if !data.starts_with(b"%PDF-") { return Err("Expected PDF data".into()); }
        crate::desktop::write(std::path::Path::new(&destination),&data)
    }

    /// Create a project from an embedded or imported template in a staging directory.
    pub async fn create_project(this: Instance<Self>, request: String, home: String) -> Result<String, String> {
        this.with_mut(|s| s.flush_pending_reliable());
        tokio::task::spawn_blocking(move || crate::desktop::create(&request, &home))
            .await.map_err(|e| e.to_string())?
    }

    /// Read the adaptation plan before activation, without creating files or opening a repository.
    pub async fn inspect_project_adaptation(this: Instance<Self>, root: String) -> Result<String, String> {
        this.with_mut(|s| s.flush_pending_reliable());
        tokio::task::spawn_blocking(move || {
            let plan = oc_host::project_adaptation::inspect(std::path::Path::new(&root)).map_err(|e| e.to_string())?;
            serde_json::to_string(&plan).map_err(|e| e.to_string())
        }).await.map_err(|e| e.to_string())?
    }

    /// Index package archives off the UI thread before attaching the project watcher.
    pub async fn activate_project(this: Instance<Self>, root: String) -> Result<String, String> {
        let (path, env) = tokio::task::spawn_blocking(move || {
            let path = std::fs::canonicalize(root).map_err(|e| e.to_string())?;
            let env = ProjectResourceEnv::open(path.clone()).map_err(|e| e.to_string())?;
            Ok::<_, String>((path, env))
        }).await.map_err(|e| e.to_string())??;
        this.with_mut(|s| s.install_project(path, env))
    }

    /// Import or export a local .octemplate archive.
    pub fn template_archive(&self, home: String, request: String, importing: bool) -> Result<String, String> {
        crate::templates::archive(&home, &request, importing)
    }

    /// List the direct entries of a directory, excluding symlinks.
    pub fn files(&self, path: String) -> Result<String, String> {
        crate::desktop::files(&path)
    }

    /// Return directory, file, or the empty string when absent.
    pub fn file_kind(&self, path: String) -> String {
        crate::desktop::file_kind(std::path::Path::new(&path)).into()
    }

    /// Read a size-limited UTF-8 editor file.
    pub fn read_file(&self, path: String) -> Result<String, String> {
        if let Some(key) = crate::desktop::profile_store(&path, &self.temp) {
            let value = crate::desktop::load_storage(&path, key)?;
            let store: serde_json::Value = serde_json::from_str(&value).map_err(|e| e.to_string())?;
            return Ok(store["value"].to_string());
        }
        crate::desktop::read_text(&path)
    }

    /// Move without saving. Return the clean session IDs retired due to a storage format change.
    pub fn rename_project_entry(&mut self, path: String, name: String) -> Result<String, String> {
        self.rename_project_entry_sync(&path, &name)
    }

    /// Move a project entry to an existing project-relative destination path.
    /// Open sessions are retargeted together with the filesystem entry.
    pub fn move_project_entry(&mut self, path: String, destination: String) -> Result<String, String> {
        self.move_project_entry_sync(&path, &destination)
    }

    /// Perform an explicit explorer operation, using atomic replacement for writes.
    pub fn file_action(&self, action: String, path: String, argument: String) -> Result<(), String> {
        if action == "create-card" {
            // The display name comes from the localized base, not its collision suffix.
            return crate::desktop::file_action("create", &path, &documents::blank_card(&argument)?);
        }
        if action == "create-state" {
            return crate::desktop::file_action("create", &path, oc_domain::ocstate::create_default_ocstate_content());
        }
        if action == "write" && let Some(key) = crate::desktop::profile_store(&path, &self.temp) {
            return crate::desktop::save_storage(&path, key, &argument);
        }
        crate::desktop::file_action(&action, &path, &argument)
    }

    /// Write a snapshot without changing the active session's target.
    pub fn save_copy(&self, session_id: String, path: String) -> Result<(), String> {
        let session = self.sessions.get(&session_id).ok_or("Session closed")?;
        crate::desktop::write(std::path::Path::new(&path), session.source().as_bytes())
    }

    /// Project the current face, layers and instance metadata.
    pub fn designer(&self, session_id: String, face: String) -> Result<String, String> {
        let session = self.sessions.get(&session_id).ok_or("Session closed")?;
        crate::studio::summary(session, &face)
    }

    /// Resolve a project's active language to the bindings consumed by exports and editor labels.
    pub fn dictionary_values(&self, language: String) -> Result<String, String> {
        let Some(project) = self.project.as_ref() else { return Ok("{}".into()) };
        if !project.root.join(".opencard/locale.json").is_file() {
            return Ok("{}".into());
        }
        let source = project.adapter.read_text(".opencard/locale.json").map_err(|e| e.to_string())?;
        let Some(locale) = oc_domain::project_json::parse_locale_registry_json(&source) else {
            return Ok("{}".into());
        };
        let resolved = oc_domain::project::resolve_project_dictionary(&locale, Some(&language));
        let pairs: BTreeMap<_, _> = resolved.values.into_iter().collect();
        Ok(json!(pairs).to_string())
    }

    /// Apply an edit only if the displayed revision still matches.
    pub fn design_edit(&mut self, session_id: String, revision: String, request: String) -> Result<(), String> {
        let session = self.sessions.get_mut(&session_id).ok_or("Session closed")?;
        crate::studio::edit(session, &revision, &request, &mut self.layer_clipboard)
    }

    /// Serialize the last explicitly copied layers for Clipboard.writeText.
    pub fn layer_clipboard_text(&self) -> Result<String,String> {
        managed::clipboard_text(&self.layer_clipboard)
    }

    /// Accept only an OpenCard version-one clipboard envelope from an explicit paste event.
    pub fn set_layer_clipboard_text(&mut self, text:String) -> Result<(),String> {
        self.layer_clipboard = managed::clipboard_layers(&text)?;
        Ok(())
    }

    /// Copy selected physical font faces into the open project's private fonts directory.
    pub async fn import_project_font_files(this: Instance<Self>, project_root:String, files_json:String) -> Result<String,String> {
        let root = this.with(|s|s.project_ref().map(|p|p.root.clone()))?;
        tokio::task::spawn_blocking(move || managed::fonts(&root, &project_root, &files_json)).await.map_err(|e|e.to_string())?
    }

    /// Copy icon files to the named managed set; return slash-separated project references.
    pub async fn import_project_icon_files(
        this: Instance<Self>, project_root:String, set_key:String, files_json:String,
    ) -> Result<String,String> {
        let root = this.with(|s|s.project_ref().map(|p|p.root.clone()))?;
        tokio::task::spawn_blocking(move || managed::icons(&root, &project_root, &set_key, &files_json)).await.map_err(|e|e.to_string())?
    }

    /// Plan the export against the current committed freeze.
    pub fn export_plan(&self, profile: String) -> Result<String, String> {
        crate::studio::plan(self, &profile)
    }

    /// Project just the requested sheet, not the entire export plan.
    pub fn export_preview_page(&self, profile: String, index: i64) -> Result<String, String> {
        crate::studio::preview(self, &profile, index.try_into().map_err(|_| "Invalid page")?)
    }

    /// Open a project root (absolute path); starts the file watcher.
    pub fn open_project(&mut self, root: String) -> Result<String, String> {
        self.open_project_sync(&root)
    }

    /// Close the project, stop watching, and drop its sessions.
    pub fn close_project(&mut self) -> Result<String, String> {
        self.close_project_sync()
    }

    /// Return open/root/epoch/sessionCount as JSON.
    pub fn project_info(&mut self) -> Result<String, String> {
        self.project_info_sync()
    }

    /// Read one directory page; reuse request_id to page further.
    pub fn read_project_directory(
        &mut self,
        path: String,
        request_id: String,
        include_child_counts: bool,
    ) -> Result<String, String> {
        self.read_project_directory_sync(&path, &request_id, include_child_counts)
    }

    /// Read a page for an unexpanded folder off the UI thread, without probing child counts.
    pub async fn read_project_index_page(
        this: Instance<Self>,
        path: String,
        request_id: String,
    ) -> Result<project::ProjectIndexPage, String> {
        project::index_page(this, path, request_id).await
    }

    /// Cancel a paged directory scan by request id.
    pub fn cancel_project_directory(&mut self, request_id: String) -> Result<String, String> {
        self.cancel_project_directory_sync(&request_id)
    }

    /// Open a structured document session; returns ids and rev 0 as JSON.
    pub fn open_document(&mut self, path: String) -> Result<String, String> {
        self.open_document_sync(&path)
    }

    /// Create a clean, in-memory OpenCard even without a project.
    pub fn create_card_draft(&mut self, name: String) -> Result<String, String> {
        self.create_card_draft_sync(&name)
    }

    /// Bind the live session to the chosen file only after a successful write.
    pub fn save_card_as(&mut self, session_id: String, path: String) -> Result<(), String> {
        self.save_card_as_sync(&session_id, &path)
    }

    /// Drop a document session (unsaved edits are discarded).
    pub fn close_document(&mut self, session_id: String) -> Result<String, String> {
        self.close_document_sync(&session_id)
    }

    /// Return session epoch, path, family, rev, dirty and history depths.
    pub fn document_info(&mut self, session_id: String) -> Result<String, String> {
        self.document_info_sync(&session_id)
    }

    /// Dispatch one structured intent JSON; returns the Ack as JSON.
    pub fn dispatch_intent(&mut self, intent_json: String) -> Result<String, String> {
        self.dispatch_intent_sync(&intent_json)
    }

    /// Undo once in a session; returns changed/rev/dirty as JSON.
    pub fn undo_document(&mut self, session_id: String) -> Result<String, String> {
        self.undo_document_sync(&session_id)
    }

    /// Redo once in a session; returns changed/rev/dirty as JSON.
    pub fn redo_document(&mut self, session_id: String) -> Result<String, String> {
        self.redo_document_sync(&session_id)
    }

    /// Save a session atomically, then publish SaveFinished on the stream.
    pub async fn save_document(this: Instance<Self>, session_id: String) -> Result<String, String> {
        let saved = this.with_mut(|s| s.save_document_sync(&session_id))?;
        let handle = this.with(|s| s.events_handle());
        let reliable =
            handle.send_reliable(ReliableEvent::SaveFinished(oc_domain::SessionId(session_id.clone()))).await.is_ok();
        Ok(json!({
            "saved": saved, "sessionId": session_id, "reliableDelivered": reliable
        })
        .to_string())
    }

    /// Read one field token by segments JSON; returns raw token text.
    pub fn read_field(&mut self, session_id: String, segments_json: String) -> Result<String, String> {
        self.read_field_sync(&session_id, &segments_json)
    }

    /// Read a structured config/text file as raw text (registry-validated families).
    pub fn read_text(&mut self, path: String) -> Result<String, String> {
        self.read_text_sync(&path)
    }

    /// Replace a structured config file whole; registry validation applies.
    pub fn write_text(&mut self, path: String, text: String) -> Result<String, String> {
        self.write_text_sync(&path, &text)?;
        Ok(json!({ "path": path, "written": true }).to_string())
    }

    /// Read .opencard/project.json as raw text.
    pub fn read_project_config(&mut self) -> Result<String, String> {
        self.read_text_sync(".opencard/project.json")
    }

    /// Replace .opencard/project.json (registry-validated).
    pub fn write_project_config(&mut self, text: String) -> Result<String, String> {
        self.write_text_sync(".opencard/project.json", &text)?;
        Ok(json!({ "path": ".opencard/project.json", "written": true }).to_string())
    }

    /// Read .opencard/fonts/fonts.json as raw text.
    pub fn read_fonts(&mut self) -> Result<String, String> {
        self.read_text_sync(".opencard/fonts/fonts.json")
    }

    /// Replace .opencard/fonts/fonts.json (registry-validated).
    pub fn write_fonts(&mut self, text: String) -> Result<String, String> {
        self.write_text_sync(".opencard/fonts/fonts.json", &text)?;
        Ok(json!({ "path": ".opencard/fonts/fonts.json", "written": true }).to_string())
    }

    /// Read the aggregated icon-series document as JSON text.
    pub fn read_icons(&mut self) -> Result<String, String> {
        self.read_text_sync(".opencard/icons")
    }

    /// Replace the icon-series aggregate (per-series backing files).
    pub fn write_icons(&mut self, text: String) -> Result<String, String> {
        self.write_text_sync(".opencard/icons", &text)?;
        Ok(json!({ "path": ".opencard/icons", "written": true }).to_string())
    }

    /// Read .opencard/blocks/blocks.json as raw text.
    pub fn read_blocks(&mut self) -> Result<String, String> {
        self.read_text_sync(".opencard/blocks/blocks.json")
    }

    /// Replace .opencard/blocks/blocks.json (registry-validated).
    pub fn write_blocks(&mut self, text: String) -> Result<String, String> {
        self.write_text_sync(".opencard/blocks/blocks.json", &text)?;
        Ok(json!({ "path": ".opencard/blocks/blocks.json", "written": true }).to_string())
    }

    /// Read .opencard/locale.json as raw text.
    pub fn read_locale(&mut self) -> Result<String, String> {
        self.read_text_sync(".opencard/locale.json")
    }

    /// Replace .opencard/locale.json (registry-validated).
    pub fn write_locale(&mut self, text: String) -> Result<String, String> {
        self.write_text_sync(".opencard/locale.json", &text)?;
        Ok(json!({ "path": ".opencard/locale.json", "written": true }).to_string())
    }

    /// Read one .opencard/exports/<name>.json as raw text.
    pub fn read_export(&mut self, name: String) -> Result<String, String> {
        let path = export_path(&name)?;
        self.read_text_sync(&path)
    }

    /// Replace one export JSON file (export family, trailing LF on write).
    pub fn write_export(&mut self, name: String, text: String) -> Result<String, String> {
        let path = export_path(&name)?;
        self.write_text_sync(&path, &text)?;
        Ok(json!({ "path": path, "written": true }).to_string())
    }

    /// Inspect a .ocpack: manifest JSON plus declared fingerprint.
    pub async fn pack_inspect(this: Instance<Self>, path: String) -> Result<String, String> {
        this.with_mut(|s| s.flush_pending_reliable());
        packs::pack_inspect_json(&path).await
    }

    /// Use the activation snapshot or rescan after a package directory change.
    pub async fn project_packages(this: Instance<Self>, refresh: bool) -> Result<packs::PackageListing, String> {
        packs::project_packages(this, refresh).await
    }

    /// Read a UTF-8 entry or return a resource reference for binary entries.
    pub fn pack_read_entry(&mut self, path: String, entry: String) -> Result<String, String> {
        self.pack_read_entry_sync(&path, &entry)
    }

    /// The subscriber owns the frame. A ninth card must not evict the first card's cover.
    pub async fn pack_cover(this: Instance<Self>, path: String, mime: String) -> Result<Instance<OcPackageCover>, String> {
        if this.is_disposed() {
            return Err("Workspace closed before reading cover".into());
        }
        let src = packs::pack_cover_image(&path, &mime).await?;
        if this.is_disposed() {
            return Err("Workspace closed while reading cover".into());
        }
        Ok(Instance::new(OcPackageCover { image: src.map(crate::NativeFrame::new) }))
    }

    /// Build a .ocpack from request JSON; progress rides the progress lane.
    pub async fn pack_build(this: Instance<Self>, request_json: String) -> Result<String, String> {
        this.with_mut(|s| s.flush_pending_reliable());
        let handle = this.with(|s| s.events_handle());
        packs::pack_build_json(request_json, handle).await
    }

    /// Queue external-open paths (JSON array); delivers OpenRequest events.
    pub fn enqueue_external_open(&mut self, paths_json: String) -> Result<String, String> {
        self.enqueue_external_open_sync(&paths_json)
    }

    /// Drain startup external-open queue as a JSON string array.
    pub fn drain_external_open_requests(&mut self) -> String {
        self.drain_external_open_sync()
    }

    /// Reveal a path in the OS file manager.
    pub fn reveal_path(&self, path: String) -> Result<(), String> {
        os::reveal_path_sync(path)
    }

    /// Open a path with its default OS application.
    pub fn open_path(&self, path: String) -> Result<(), String> {
        os::open_path_sync(path)
    }

    /// Open an HTTP, HTTPS, or mailto URL directly with the platform shell.
    pub fn open_external_url(&self, url: String) -> Result<(), String> {
        os::open_url(url)
    }

    /// Convert an explicitly typed local file URI once, not a raw path.
    pub fn file_uri_to_local_path(&self, uri: String) -> Result<String, String> {
        oc_host::external_open::file_uri_to_local_path(&uri).map(|p| p.to_string_lossy().into_owned())
    }

    /// Stable comparison key; never use this key as an I/O path.
    pub fn file_identity(&self, path: String) -> String {
        oc_host::external_open::file_identity(std::path::Path::new(&path))
    }

    /// Clear only known disposable cache categories with no project open.
    pub fn clear_app_cache(&self) -> Result<(), String> {
        crate::desktop::clear_cache(&self.temp, self.project.is_some())
    }

    /// Move a path to the OS trash.
    pub fn trash_path(&self, path: String) -> Result<(), String> {
        if let Some(root) = crate::desktop::profile(&self.temp)
            && root.join("cache") == std::path::Path::new(&path) {
            return self.clear_app_cache();
        }
        os::trash_path_sync(path)
    }

    /// Measure directory sizes; returns a JSON array of byte-count strings.
    pub async fn measure_directories_bytes(this: Instance<Self>, directories_json: String) -> Result<String, String> {
        this.with_mut(|s| s.flush_pending_reliable());
        os::measure_directories_json(&directories_json).await
    }

    /// List installed system font faces as JSON.
    pub async fn list_system_fonts(this: Instance<Self>) -> Result<String, String> {
        this.with_mut(|s| s.flush_pending_reliable());
        os::list_system_fonts_json().await
    }

    /// List installed system font family names as a JSON array.
    pub async fn list_system_font_families(this: Instance<Self>) -> Result<String, String> {
        this.with_mut(|s| s.flush_pending_reliable());
        os::list_system_font_families_json().await
    }

    /// Register .ocpack/.ocblock file-type icons from a directory.
    pub fn register_file_type_icons(&self, icon_dir: String) -> Result<String, String> {
        os::register_file_type_icons_sync(&icon_dir)
    }
}

impl OcWorkspaceSession {
    /// Create a session bridged to an existing workspace event handle.
    pub(crate) fn new(events: WorkspaceHandle) -> Self {
        Self {
            events,
            project: None,
            sessions: HashMap::new(),
            external: oc_host::external_open::ExternalOpenState::default(),
            pending_reliable: VecDeque::new(),
            next_session: 1,
            freeze_seq: std::cell::Cell::new(0),
            next_epoch: 1,
            temp: None,
            layer_clipboard: Vec::new(),
            limits: Default::default(),
        }
    }

    /// Clone of the shared workspace handle (same one the stream owns).
    pub(crate) fn events_handle(&self) -> WorkspaceHandle {
        self.events.clone()
    }

    /// Resource environment of the open project, if any.
    pub(crate) fn resource_env(&self) -> Option<ProjectResourceEnv> {
        self.project.as_ref().map(|p| {
            let mut env = p.env.clone();
            env.custom_block_limits = self.limits;
            env
        })
    }

    /// Freeze one session for export; Overlay is never included.
    pub(crate) fn freeze(&self, session_id: String) -> Result<CommittedFreeze, String> {
        let session = self.sessions.get(&session_id).ok_or_else(|| format!("Unknown session: {session_id}"))?;
        Ok(session.freeze())
    }

    /// Capture every open card under one immutable engine borrow. Per-document
    /// revision counters are independent; only the aggregate gets a new id.
    pub(crate) fn freeze_all(&self) -> Result<CommittedFreeze, String> {
        let mut sources = BTreeMap::new();
        for session in self.sessions.values().filter(|s| {
            s.target.family == oc_workspace::ResourceFamily::Card && !documents::detached(s)
        }) {
            for (path, source) in session.freeze().sources() {
                if sources.insert(path.clone(), source.clone()).is_some() {
                    return Err(format!("duplicate source path in freeze: {path}"));
                }
            }
        }
        if sources.is_empty() {
            return Err("no open cards to freeze".into());
        }
        let seq = self.freeze_seq.get().checked_add(1).ok_or("freeze counter exhausted")?;
        self.freeze_seq.set(seq);
        Ok(CommittedFreeze::new(oc_domain::DocRev(seq), sources))
    }

    /// Push queued reliable events without blocking; stops at Full/Closed.
    pub(super) fn flush_pending_reliable(&mut self) {
        loop {
            let Some(event) = self.pending_reliable.front().cloned() else {
                break;
            };
            if self.events.try_send_reliable(event).is_err() {
                break;
            }
            self.pending_reliable.pop_front();
        }
    }
}

/// Validate an export name and map it under .opencard/exports/.
pub(super) fn export_path(name: &str) -> Result<String, String> {
    let bad = name.is_empty() || name.contains('/') || name.contains(char::from(92u8)) || name.contains("..");
    if bad {
        return Err(format!("Invalid export name: {name}"));
    }
    Ok(format!(".opencard/exports/{name}.json"))
}

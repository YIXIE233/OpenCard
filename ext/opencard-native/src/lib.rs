use nsh_core::prelude::*;

// Keep the tested consumer intact. The engine alone can clone its producer.
mod event_stream {
    include!("event_stream.rs");

    pub(super) fn producer(stream: &OcEventStream) -> WorkspaceHandle {
        stream.handle.clone()
    }
}
mod desktop;
mod studio;
mod templates;
mod frame;
#[cfg(target_os = "linux")]
mod linux;
mod grid_git_export_bridge;
mod media_bridge;
mod richtext_bridge;
mod viewport_bridge;
#[cfg(windows)]
mod windows;
mod workspace_bridge;

pub use event_stream::OcEventStream;
use frame::{NativeFrame, OcNativeCover, OcNativeImage, OcNativeNearestImage};
pub use grid_git_export_bridge::{OcExportHandle, OcGitHandle, OcTransposedGridHandle};
pub use media_bridge::{OcCodeMinimapHandle, OcFontSpecimenHandle, OcPdfHandle};
pub use richtext_bridge::OcRichTextHandle;
pub use viewport_bridge::OcCardViewportHandle;
pub use workspace_bridge::{OcPackageCover, OcWorkspaceSession};

// NSH calls this on the GTK thread after display initialization, before the first surface.
// Do not require GTK or the platform crate in the standalone bridge/describe build.
#[cfg(target_os = "linux")]
#[native_components(linux)]
fn linux_components(_: &dyn std::any::Any) {
    linux::set_window_class();
}

#[native_module("opencard-native")]
fn register(registry: &mut Registry) {
    #[cfg(windows)]
    windows::init();
    registry
        .module::<OpenCardNative>()
        .class::<OcEventStream>()
        .class::<OcWorkspaceSession>()
        .class::<OcPackageCover>()
        .class::<OcCardViewportHandle>()
        .class::<OcRichTextHandle>()
        .class::<OcPdfHandle>()
        .class::<OcFontSpecimenHandle>()
        .class::<OcCodeMinimapHandle>()
        .class::<OcTransposedGridHandle>()
        .class::<OcGitHandle>()
        .class::<OcExportHandle>()
        .register::<OcNativeImage>()
        .register::<OcNativeCover>()
        .register::<OcNativeNearestImage>();
}

#[module]
/// OpenCard's narrow native bridge.
pub struct OpenCardNative;

#[module]
impl OpenCardNative {
    /// Package version compiled into the native extension.
    pub fn version() -> String {
        env!("CARGO_PKG_VERSION").into()
    }

    /// Explicit GTK renderer overrides are independent of wgpu adapter availability.
    pub fn linux_renderer() -> String {
        #[cfg(target_os = "linux")]
        return std::env::var("GSK_RENDERER").unwrap_or_default();
        #[cfg(not(target_os = "linux"))]
        String::new()
    }

    /// Create one single-consumer, Waker-driven event stream.
    pub fn create_event_stream() -> Instance<OcEventStream> {
        Instance::new(OcEventStream::new())
    }

    /// Bind a project/session owner to the application's event stream.
    pub fn create_workspace(stream: Instance<OcEventStream>) -> Instance<OcWorkspaceSession> {
        let mut workspace = OcWorkspaceSession::new(stream.with(event_stream::producer));
        workspace.seed_external_from_process();
        Instance::new(workspace)
    }

    /// Create a tile renderer for one card or board.
    pub fn create_card_viewport() -> Instance<OcCardViewportHandle> {
        Instance::new(OcCardViewportHandle::new())
    }

    /// Read-only projection of a Git side. Never register a snapshot as an editable session.
    pub fn designer_snapshot(root: String, path: String, face: String) -> Result<String, String> {
        studio::snapshot(&root, &path, &face)
    }

    /// Use the painter's length grammar for the active rich-text block and its parent boxes.
    pub fn resolve_length(expression: String, parent_mm: f64, fallback_mm: f64) -> f64 {
        oc_domain::geometry::evaluate_render_length(&expression, parent_mm, fallback_mm)
    }

    /// Start a markup editor, with its own history, composition state and paint cache.
    pub fn create_rich_text(source: String) -> Instance<OcRichTextHandle> {
        Instance::new(OcRichTextHandle::new(source))
    }

    /// Allocate an independent syntax minimap cache.
    pub fn create_code_minimap() -> Instance<OcCodeMinimapHandle> {
        Instance::new(OcCodeMinimapHandle::new())
    }

    /// Open a PDF off the engine thread. Page indices start at zero.
    pub async fn open_pdf(path: String) -> Result<Instance<OcPdfHandle>, String> {
        let pdf = tokio::task::spawn_blocking(move || OcPdfHandle::open(std::fs::read(path).map_err(|e| e.to_string())?))
            .await
            .map_err(|e| e.to_string())??;
        Ok(Instance::new(pdf))
    }

    /// Create a two-sided, byte-isolated specimen viewer.
    pub fn create_font_specimen() -> Instance<OcFontSpecimenHandle> {
        Instance::new(OcFontSpecimenHandle::new())
    }

    /// Parse Markdown, including project icons, into JSON events.
    pub fn markdown_ast(source: String) -> String {
        media_bridge::markdown_ast(&source)
    }

    /// Project a card or dictionary session for grid edits; publish via commitGrid.
    pub fn create_grid(
        workspace: Instance<OcWorkspaceSession>,
        session_id: String,
        selection: String,
        column_width: f64,
    ) -> Result<Instance<OcTransposedGridHandle>, String> {
        let selected = serde_json::from_str(&selection).map_err(|e| e.to_string())?;
        let session = workspace.with(|s| s.sessions.get(&session_id).cloned()).ok_or("unknown grid session")?;
        OcTransposedGridHandle::from_session(session, selected, column_width).map(Instance::new)
    }

    /// Publish a batch only if the workspace still owns the revision it was based on.
    pub fn commit_grid(
        workspace: Instance<OcWorkspaceSession>,
        grid: Instance<OcTransposedGridHandle>,
    ) -> Result<String, String> {
        grid.with_mut(|g| workspace.with_mut(|s| g.commit_to(s)))
    }

    /// Create an asynchronous Git command handle.
    pub fn create_git() -> Instance<OcGitHandle> {
        Instance::new(OcGitHandle::new())
    }

    /// Allocate a cancellable export worker.
    pub fn create_export() -> Instance<OcExportHandle> {
        Instance::new(OcExportHandle::new())
    }

    /// Start the bounded, finite Wave 0 diagnostic producer.
    pub fn push_test_burst(stream: Instance<OcEventStream>) -> Result<(), String> {
        stream.with_mut(OcEventStream::start_probe)
    }

    /// Report the current native window backdrop and verified DXC directory.
    pub fn window_backdrop_info() -> String {
        #[cfg(windows)]
        return windows::backdrop_info();
        #[cfg(not(windows))]
        serde_json::json!({"hwnd": false, "backdrop": null, "dxc": "not-windows"}).to_string()
    }
}

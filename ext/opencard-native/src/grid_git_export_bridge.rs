mod git;
mod grid;

pub use git::OcGitHandle;
pub use grid::OcTransposedGridHandle;

use crate::OcWorkspaceSession;
use nsh_core::prelude::*;
use oc_domain::project_json::parse_export_profile_json;
use oc_render::scene::BindingContext;
use oc_workspace::{
    CancelToken, ExportOptions, ExportRunner, ReliableEvent, export_runner::raster_bridge::OcRenderPageRasterizer,
};
use serde_json::json;

/// One bounded export job at a time, with an immutable session revision.
#[class]
pub struct OcExportHandle {
    active: Option<CancelToken>,
}

impl OcExportHandle {
    pub(crate) fn new() -> Self {
        Self { active: None }
    }
}

impl Drop for OcExportHandle {
    fn drop(&mut self) {
        self.cancel();
    }
}

#[class]
impl OcExportHandle {
    /// Profile.rule selects images, objects or imposed PDF. Empty session = all open documents.
    pub async fn run(
        this: Instance<Self>,
        workspace: Instance<OcWorkspaceSession>,
        session_id: String,
        job_id: String,
        profile_json: String,
        variables_json: String,
        dictionary_json: String,
    ) -> Result<String, String> {
        let mut profile = parse_export_profile_json(&job_id, &profile_json).ok_or("invalid export profile")?;
        let (freeze, env, events) = workspace.with(|s| {
            let freeze = if session_id.is_empty() { s.freeze_all() } else { s.freeze(session_id) };
            (freeze, s.resource_env(), s.events_handle())
        });
        let freeze = freeze?;
        let env = env.ok_or("open a project before exporting")?;
        profile.output.directory = env.root().join(profile.output.directory).to_string_lossy().into_owned();
        let options = ExportOptions {
            profile,
            variables: serde_json::from_str(&variables_json).map_err(|e| e.to_string())?,
            dictionary: serde_json::from_str(&dictionary_json).map_err(|e| e.to_string())?,
        };
        let cancel = CancelToken::default();
        this.with_mut(|s| {
            if s.active.is_some() {
                return Err("another export is active");
            }
            s.active = Some(cancel.clone());
            Ok(())
        })?;
        let worker_events = events.clone();
        let id = job_id.clone();
        let outcome = tokio::task::spawn_blocking(move || {
            let runner = ExportRunner::new(Some(worker_events))?;
            let mut ctx = BindingContext { dictionary: options.dictionary.clone(), ..Default::default() };
            for (k, v) in &options.variables {
                if let Some(field) = k.strip_prefix("project:") {
                    ctx.project.insert(field.into(), v.clone());
                }
            }
            let painter = OcRenderPageRasterizer::new(env, ctx);
            painter.export(&runner, &freeze, &options, &cancel, &id)
        })
        .await;
        this.with_mut(|s| s.active = None);
        let _ = events.send_reliable(ReliableEvent::JobFinished { job_id: job_id.clone() }).await;
        let report = outcome.map_err(|e| e.to_string())??;
        Ok(json!({
            "jobId":job_id, "completed":report.completed, "total":report.total, "cancelled":report.cancelled
        })
        .to_string())
    }

    /// Request cancellation of the current job. False if idle.
    pub fn cancel(&self) -> bool {
        if let Some(token) = &self.active {
            token.cancel();
            true
        } else {
            false
        }
    }
}

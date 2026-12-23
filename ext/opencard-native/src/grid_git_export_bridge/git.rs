use nsh_core::prelude::*;
use oc_host::git::{
    AddRemoteRequest, CloneRequest, CommitRequest, ConfigRequest, CreateBranchRequest, CreateStashRequest,
    CreateTagRequest, DiffRequest, FetchRequest, FileHistoryRequest, Git2Service, GitCommandResult, GitIdentity,
    HistoryRequest, MaterializeRevisionRequest, MergeRequest, NamedRequest, PathRequest, PullRequest, PushRequest,
    RebaseRequest, RenameRequest, ResetRequest, RevisionFileRequest, RevisionRequest, StashIndexRequest,
};
use serde::{Serialize, de::DeserializeOwned};
use serde_json::json;

/// Decode one structured JSON payload into its typed Git request.
fn decode<T: DeserializeOwned>(payload: String) -> Result<T, String> {
    let message = "invalid request json";
    serde_json::from_str(&payload).map_err(|error| format!("{message}: {error}"))
}

/// Run one blocking Git command and encode its typed result envelope as JSON.
async fn run<R, F>(work: F) -> Result<String, String>
where
    R: Serialize + Send + 'static,
    F: FnOnce() -> GitCommandResult<R> + Send + 'static,
{
    let result = tokio::task::spawn_blocking(work).await.map_err(|error| format!("git task failed: {error}"))?;
    serde_json::to_string(&result).map_err(|error| error.to_string())
}

/// Decode a payload, then run one typed Git command off the async runtime.
async fn invoke<T, R, F>(service: Git2Service, root: String, payload: String, work: F) -> Result<String, String>
where
    T: DeserializeOwned + Send + 'static,
    R: Serialize + Send + 'static,
    F: FnOnce(Git2Service, String, T) -> GitCommandResult<R> + Send + 'static,
{
    let request = decode::<T>(payload)?;
    run(move || work(service, root, request)).await
}

/// Run one payload-free Git command off the async runtime.
async fn invoke_plain<R, F>(service: Git2Service, root: String, work: F) -> Result<String, String>
where
    R: Serialize + Send + 'static,
    F: FnOnce(Git2Service, String) -> GitCommandResult<R> + Send + 'static,
{
    run(move || work(service, root)).await
}

/// Thin native handle over the oc-host Git2Service command surface.
#[class]
pub struct OcGitHandle {
    service: Git2Service,
}

impl OcGitHandle {
    /// Create a handle backed by a fresh Git2Service.
    pub(crate) fn new() -> Self {
        Self { service: Git2Service::new() }
    }
}

#[class]
impl OcGitHandle {
    /// Inspect the repository at the project root.
    pub async fn git_inspect(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_inspect(root)).await
    }

    /// Initialize a repository with the given identity.
    pub async fn git_initialize(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: GitIdentity| {
            svc.git_initialize(root, req)
        })
        .await
    }

    /// Read working tree and index status.
    pub async fn git_status(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_status(root)).await
    }

    /// Stage the given paths.
    pub async fn git_stage(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: PathRequest| svc.git_stage(root, req))
            .await
    }

    /// Stage every change in the working tree.
    pub async fn git_stage_all(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_stage_all(root)).await
    }

    /// Unstage the given paths.
    pub async fn git_unstage(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: PathRequest| svc.git_unstage(root, req))
            .await
    }

    /// Unstage every staged change.
    pub async fn git_unstage_all(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_unstage_all(root)).await
    }

    /// Discard working tree changes for the given paths.
    pub async fn git_discard(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: PathRequest| svc.git_discard(root, req))
            .await
    }

    /// Create a commit from the staged changes.
    pub async fn git_commit(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: CommitRequest| svc.git_commit(root, req))
            .await
    }

    /// Amend the current commit.
    pub async fn git_amend(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: CommitRequest| svc.git_amend(root, req))
            .await
    }

    /// Read commit history, newest first.
    pub async fn git_history(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: HistoryRequest| {
            svc.git_history(root, req)
        })
        .await
    }

    /// Read one commit summary by revision.
    pub async fn git_commit_summary(
        this: Instance<Self>,
        project_root: String,
        payload: String,
    ) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: RevisionRequest| {
            svc.git_commit_summary(root, req)
        })
        .await
    }

    /// Read a diff between the requested targets.
    pub async fn git_diff(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: DiffRequest| svc.git_diff(root, req))
            .await
    }

    /// List local and remote-tracking branches.
    pub async fn git_branches(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_branches(root)).await
    }

    /// Create a branch at the requested start point.
    pub async fn git_create_branch(
        this: Instance<Self>,
        project_root: String,
        payload: String,
    ) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: CreateBranchRequest| {
            svc.git_create_branch(root, req)
        })
        .await
    }

    /// Delete a branch by name.
    pub async fn git_delete_branch(
        this: Instance<Self>,
        project_root: String,
        payload: String,
    ) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: NamedRequest| {
            svc.git_delete_branch(root, req)
        })
        .await
    }

    /// Rename a branch.
    pub async fn git_rename_branch(
        this: Instance<Self>,
        project_root: String,
        payload: String,
    ) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: RenameRequest| {
            svc.git_rename_branch(root, req)
        })
        .await
    }

    /// List tags.
    pub async fn git_tags(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_tags(root)).await
    }

    /// Create a tag, optionally annotated with a message.
    pub async fn git_create_tag(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: CreateTagRequest| {
            svc.git_create_tag(root, req)
        })
        .await
    }

    /// Delete a tag by name.
    pub async fn git_delete_tag(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: NamedRequest| {
            svc.git_delete_tag(root, req)
        })
        .await
    }

    /// List stashes, newest first.
    pub async fn git_stashes(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_stashes(root)).await
    }

    /// Create a stash of the current changes.
    pub async fn git_create_stash(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: CreateStashRequest| {
            svc.git_create_stash(root, req)
        })
        .await
    }

    /// Apply one stash by index.
    pub async fn git_apply_stash(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: StashIndexRequest| {
            svc.git_apply_stash(root, req)
        })
        .await
    }

    /// Drop one stash by index.
    pub async fn git_drop_stash(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: StashIndexRequest| {
            svc.git_drop_stash(root, req)
        })
        .await
    }

    /// Reset HEAD to a revision in the requested mode.
    pub async fn git_reset(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: ResetRequest| svc.git_reset(root, req))
            .await
    }

    /// Cherry-pick one revision.
    pub async fn git_cherry_pick(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: RevisionRequest| {
            svc.git_cherry_pick(root, req)
        })
        .await
    }

    /// Revert one revision with a new commit.
    pub async fn git_revert(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: RevisionRequest| {
            svc.git_revert(root, req)
        })
        .await
    }

    /// Restore one path from a revision.
    pub async fn git_restore_path(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: RevisionFileRequest| {
            svc.git_restore_path(root, req)
        })
        .await
    }

    /// Clear leftover merge, cherry-pick or rebase state.
    pub async fn git_cleanup_state(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_cleanup_state(root)).await
    }

    /// List configured remotes.
    pub async fn git_remotes(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_remotes(root)).await
    }

    /// Add a remote with a URL.
    pub async fn git_add_remote(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: AddRemoteRequest| {
            svc.git_add_remote(root, req)
        })
        .await
    }

    /// Delete a remote by name.
    pub async fn git_delete_remote(
        this: Instance<Self>,
        project_root: String,
        payload: String,
    ) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: NamedRequest| {
            svc.git_delete_remote(root, req)
        })
        .await
    }

    /// Rename a remote.
    pub async fn git_rename_remote(
        this: Instance<Self>,
        project_root: String,
        payload: String,
    ) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: RenameRequest| {
            svc.git_rename_remote(root, req)
        })
        .await
    }

    /// Fetch from a remote with the requested refspecs.
    pub async fn git_fetch(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: FetchRequest| svc.git_fetch(root, req))
            .await
    }

    /// Push to a remote with the requested refspecs.
    pub async fn git_push(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: PushRequest| svc.git_push(root, req))
            .await
    }

    /// Pull from a remote using the requested strategy.
    pub async fn git_pull(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: PullRequest| svc.git_pull(root, req))
            .await
    }

    /// Clone a repository into the project root path.
    pub async fn git_clone(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: CloneRequest| svc.git_clone(root, req))
            .await
    }

    /// Read all git configuration entries.
    pub async fn git_read_config(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_read_config(root)).await
    }

    /// Write one git configuration entry.
    pub async fn git_write_config(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: ConfigRequest| {
            svc.git_write_config(root, req)
        })
        .await
    }

    /// Read history for one file path.
    pub async fn git_file_history(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: FileHistoryRequest| {
            svc.git_file_history(root, req)
        })
        .await
    }

    /// Read one file as stored at a revision.
    pub async fn git_read_file_at_revision(
        this: Instance<Self>,
        project_root: String,
        payload: String,
    ) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: RevisionFileRequest| {
            svc.git_read_file_at_revision(root, req)
        })
        .await
    }

    /// Materialize a revision snapshot directory.
    pub async fn git_materialize_revision(
        this: Instance<Self>,
        project_root: String,
        payload: String,
    ) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: MaterializeRevisionRequest| {
            svc.git_materialize_revision(root, req)
        })
        .await
    }

    /// List unresolved conflict entries.
    pub async fn git_conflicts(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_conflicts(root)).await
    }

    /// Merge a revision, optionally fast-forward only.
    pub async fn git_merge(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: MergeRequest| svc.git_merge(root, req))
            .await
    }

    /// Start an interactive-free rebase onto an upstream.
    pub async fn git_rebase_start(this: Instance<Self>, project_root: String, payload: String) -> Result<String, String> {
        invoke(this.with(|h| h.service), project_root, payload, |svc, root, req: RebaseRequest| {
            svc.git_rebase_start(root, req)
        })
        .await
    }

    /// Continue a rebase after conflict resolution.
    pub async fn git_rebase_continue(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_rebase_continue(root)).await
    }

    /// Abort the in-progress merge, cherry-pick or rebase.
    pub async fn git_abort_operation(this: Instance<Self>, project_root: String) -> Result<String, String> {
        invoke_plain(this.with(|handle| handle.service), project_root, |svc, root| svc.git_abort_operation(root)).await
    }

    /// Release a materialized revision snapshot directory.
    pub async fn git_release_revision_snapshot(this: Instance<Self>, root_path: String) -> Result<String, String> {
        let service = this.with(|handle| handle.service);
        let result = tokio::task::spawn_blocking(move || service.git_release_revision_snapshot(root_path))
            .await
            .map_err(|error| format!("git task failed: {error}"))?;
        result.map(|()| json!({"ok": true}).to_string())
    }
}

#[cfg(test)]
mod tests;

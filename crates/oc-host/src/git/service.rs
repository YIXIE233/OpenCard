use super::error::{GitErrorKind, GitServiceError, GitServiceResult};
use super::ops::read_file_bytes_at_revision;
use super::types::*;
use oc_domain::OcError;
use std::path::{Path, PathBuf};

/// git2-backed implementation of the host git commands.
///
/// Inherent methods mirror the free core operations in this module
/// (they return GitServiceResult); the git_* methods in
/// service_commands mirror the command wrappers and return
/// GitCommandResult. Both lock like the originals: shared for reads,
/// exclusive for writes, per repository.
#[derive(Debug, Clone, Copy, Default)]
pub struct Git2Service;

impl Git2Service {
    pub fn new() -> Self {
        Self
    }

    pub fn inspect_repository(&self, project_root: &str) -> GitServiceResult<RepositorySummary> {
        super::repo::inspect_repository(project_root)
    }

    pub fn initialize_repository(
        &self,
        project_root: &str,
        identity: &GitIdentity,
    ) -> GitServiceResult<RepositorySummary> {
        super::repo::initialize_repository(project_root, identity)
    }

    pub fn read_status(&self, project_root: &str) -> GitServiceResult<GitStatusResult> {
        super::repo::read_status(project_root)
    }

    pub fn stage_paths(
        &self,
        project_root: &str,
        request: &PathRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::stage::stage_paths(project_root, request)
    }

    pub fn stage_all(&self, project_root: &str) -> GitServiceResult<RepositorySummary> {
        super::stage::stage_all(project_root)
    }

    pub fn unstage_paths(
        &self,
        project_root: &str,
        request: &PathRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::stage::unstage_paths(project_root, request)
    }

    pub fn unstage_all(&self, project_root: &str) -> GitServiceResult<RepositorySummary> {
        super::stage::unstage_all(project_root)
    }

    pub fn discard_paths(
        &self,
        project_root: &str,
        request: &PathRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::stage::discard_paths(project_root, request)
    }

    pub fn create_commit(
        &self,
        project_root: &str,
        request: &CommitRequest,
    ) -> GitServiceResult<CommitSummary> {
        super::history::create_commit(project_root, request)
    }

    pub fn amend_commit(
        &self,
        project_root: &str,
        request: &CommitRequest,
    ) -> GitServiceResult<CommitSummary> {
        super::history::amend_commit(project_root, request)
    }

    pub fn read_history(
        &self,
        project_root: &str,
        request: &HistoryRequest,
    ) -> GitServiceResult<Vec<CommitSummary>> {
        super::history::read_history(project_root, request)
    }

    pub fn read_commit_summary(
        &self,
        project_root: &str,
        request: &RevisionRequest,
    ) -> GitServiceResult<CommitSummary> {
        super::history::read_commit_summary(project_root, request)
    }

    pub fn read_diff(
        &self,
        project_root: &str,
        request: &DiffRequest,
    ) -> GitServiceResult<DiffResult> {
        super::history::read_diff(project_root, request)
    }

    pub fn list_branches(&self, project_root: &str) -> GitServiceResult<Vec<BranchSummary>> {
        super::refs::list_branches(project_root)
    }

    pub fn create_branch(
        &self,
        project_root: &str,
        request: &CreateBranchRequest,
    ) -> GitServiceResult<BranchSummary> {
        super::refs::create_branch(project_root, request)
    }

    pub fn checkout_revision(
        &self,
        project_root: &str,
        request: &CheckoutRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::refs::checkout_revision(project_root, request)
    }

    pub fn delete_branch(
        &self,
        project_root: &str,
        request: &NamedRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::refs::delete_branch(project_root, request)
    }

    pub fn rename_branch(
        &self,
        project_root: &str,
        request: &RenameRequest,
    ) -> GitServiceResult<BranchSummary> {
        super::refs::rename_branch(project_root, request)
    }

    pub fn list_tags(&self, project_root: &str) -> GitServiceResult<Vec<TagSummary>> {
        super::refs::list_tags(project_root)
    }

    pub fn create_tag(
        &self,
        project_root: &str,
        request: &CreateTagRequest,
    ) -> GitServiceResult<TagSummary> {
        super::refs::create_tag(project_root, request)
    }

    pub fn delete_tag(
        &self,
        project_root: &str,
        request: &NamedRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::refs::delete_tag(project_root, request)
    }

    pub fn list_stashes(&self, project_root: &str) -> GitServiceResult<Vec<StashSummary>> {
        super::refs::list_stashes(project_root)
    }

    pub fn create_stash(
        &self,
        project_root: &str,
        request: &CreateStashRequest,
    ) -> GitServiceResult<StashSummary> {
        super::refs::create_stash(project_root, request)
    }

    pub fn apply_stash(
        &self,
        project_root: &str,
        request: &StashIndexRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::refs::apply_stash(project_root, request)
    }

    pub fn drop_stash(
        &self,
        project_root: &str,
        request: &StashIndexRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::refs::drop_stash(project_root, request)
    }

    pub fn reset_repository(
        &self,
        project_root: &str,
        request: &ResetRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::refs::reset_repository(project_root, request)
    }

    pub fn cherry_pick(
        &self,
        project_root: &str,
        request: &RevisionRequest,
    ) -> GitServiceResult<OperationState> {
        super::ops::cherry_pick(project_root, request)
    }

    pub fn revert_commit(
        &self,
        project_root: &str,
        request: &RevisionRequest,
    ) -> GitServiceResult<OperationState> {
        super::ops::revert_commit(project_root, request)
    }

    pub fn restore_path_at_revision(
        &self,
        project_root: &str,
        request: &RevisionFileRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::ops::restore_path_at_revision(project_root, request)
    }

    pub fn cleanup_operation_state(
        &self,
        project_root: &str,
    ) -> GitServiceResult<RepositorySummary> {
        super::ops::cleanup_operation_state(project_root)
    }

    pub fn read_file_history(
        &self,
        project_root: &str,
        request: &FileHistoryRequest,
    ) -> GitServiceResult<Vec<CommitSummary>> {
        super::ops::read_file_history(project_root, request)
    }

    pub fn read_file_at_revision(
        &self,
        project_root: &str,
        request: &RevisionFileRequest,
    ) -> GitServiceResult<RevisionFileContent> {
        super::ops::read_file_at_revision(project_root, request)
    }

    pub fn materialize_revision(
        &self,
        project_root: &str,
        request: &MaterializeRevisionRequest,
    ) -> GitServiceResult<RevisionSnapshot> {
        super::snapshot::materialize_revision(project_root, request)
    }

    pub fn release_revision_snapshot(&self, root_path: String) -> Result<(), String> {
        super::snapshot::git_release_revision_snapshot(root_path)
    }

    pub fn read_conflicts(&self, project_root: &str) -> GitServiceResult<Vec<ConflictEntry>> {
        super::snapshot::read_conflicts(project_root)
    }

    pub fn merge_revision(
        &self,
        project_root: &str,
        request: &MergeRequest,
    ) -> GitServiceResult<OperationState> {
        super::merge::merge_revision(project_root, request)
    }

    pub fn start_rebase(
        &self,
        project_root: &str,
        request: &RebaseRequest,
    ) -> GitServiceResult<OperationState> {
        super::merge::start_rebase(project_root, request)
    }

    pub fn continue_rebase(&self, project_root: &str) -> GitServiceResult<OperationState> {
        super::merge::continue_rebase(project_root)
    }

    pub fn abort_operation(&self, project_root: &str) -> GitServiceResult<RepositorySummary> {
        super::merge::abort_operation(project_root)
    }

    pub fn list_remotes(&self, project_root: &str) -> GitServiceResult<Vec<RemoteSummary>> {
        super::remote::list_remotes(project_root)
    }

    pub fn add_remote(
        &self,
        project_root: &str,
        request: &AddRemoteRequest,
    ) -> GitServiceResult<RemoteSummary> {
        super::remote::add_remote(project_root, request)
    }

    pub fn delete_remote(
        &self,
        project_root: &str,
        request: &NamedRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::remote::delete_remote(project_root, request)
    }

    pub fn rename_remote(
        &self,
        project_root: &str,
        request: &RenameRequest,
    ) -> GitServiceResult<RemoteSummary> {
        super::remote::rename_remote(project_root, request)
    }

    pub fn fetch_remote(
        &self,
        project_root: &str,
        request: &FetchRequest,
    ) -> GitServiceResult<RemoteOperationResult> {
        super::remote::fetch_remote(project_root, request)
    }

    pub fn push_remote(
        &self,
        project_root: &str,
        request: &PushRequest,
    ) -> GitServiceResult<RemoteOperationResult> {
        super::remote::push_remote(project_root, request)
    }

    pub fn clone_repository(
        &self,
        project_root: &str,
        request: &CloneRequest,
    ) -> GitServiceResult<RepositorySummary> {
        super::remote::clone_repository(project_root, request)
    }

    pub fn pull_remote(
        &self,
        project_root: &str,
        request: &PullRequest,
    ) -> GitServiceResult<RemoteOperationResult> {
        super::remote::pull_remote(project_root, request)
    }

    pub fn read_repository_config(&self, project_root: &str) -> GitServiceResult<Vec<ConfigEntry>> {
        super::remote::read_repository_config(project_root)
    }

    pub fn write_repository_config(
        &self,
        project_root: &str,
        request: &ConfigRequest,
    ) -> GitServiceResult<ConfigEntry> {
        super::remote::write_repository_config(project_root, request)
    }
}

fn oc_error(error: GitServiceError) -> OcError {
    let code = match error.kind {
        GitErrorKind::NotInitialized => "not-initialized",
        GitErrorKind::AlreadyInitialized => "already-initialized",
        GitErrorKind::InvalidProjectRoot => "invalid-project-root",
        GitErrorKind::PathOutsideProject => "path-outside-project",
        GitErrorKind::NotFound => "not-found",
        GitErrorKind::AlreadyExists => "already-exists",
        GitErrorKind::AuthenticationRequired => "authentication-required",
        GitErrorKind::Conflict => "conflict",
        GitErrorKind::Locked => "locked",
        GitErrorKind::InvalidInput => "invalid-input",
        GitErrorKind::NonFastForward => "non-fast-forward",
        GitErrorKind::Network => "network",
        GitErrorKind::Git => "git",
        GitErrorKind::Io => "io",
    };
    OcError {
        code,
        message: error.message,
    }
}

impl crate::GitService for Git2Service {
    fn read_revision(&self, repo: &Path, revision: &str, path: &Path) -> Result<Vec<u8>, OcError> {
        let root = repo.to_str().ok_or_else(|| OcError {
            code: "invalid-project-root",
            message: "Project root is not valid UTF-8".to_string(),
        })?;
        let relative: PathBuf = if path.is_absolute() {
            path.strip_prefix(repo)
                .map_err(|_| OcError {
                    code: "path-outside-project",
                    message: "Path must remain inside the project root".to_string(),
                })?
                .to_path_buf()
        } else {
            path.to_path_buf()
        };
        read_file_bytes_at_revision(root, revision, &relative).map_err(oc_error)
    }
}

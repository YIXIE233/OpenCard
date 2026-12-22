use super::*;

impl Git2Service {
    pub fn git_inspect(&self, project_root: String) -> GitCommandResult<RepositorySummary> {
        super::commands::git_inspect(project_root)
    }

    pub fn git_initialize(
        &self,
        project_root: String,
        identity: GitIdentity,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_initialize(project_root, identity)
    }

    pub fn git_status(&self, project_root: String) -> GitCommandResult<GitStatusResult> {
        super::commands::git_status(project_root)
    }

    pub fn git_stage(
        &self,
        project_root: String,
        request: PathRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_stage(project_root, request)
    }

    pub fn git_stage_all(&self, project_root: String) -> GitCommandResult<RepositorySummary> {
        super::commands::git_stage_all(project_root)
    }

    pub fn git_unstage(
        &self,
        project_root: String,
        request: PathRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_unstage(project_root, request)
    }

    pub fn git_unstage_all(&self, project_root: String) -> GitCommandResult<RepositorySummary> {
        super::commands::git_unstage_all(project_root)
    }

    pub fn git_discard(
        &self,
        project_root: String,
        request: PathRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_discard(project_root, request)
    }

    pub fn git_commit(
        &self,
        project_root: String,
        request: CommitRequest,
    ) -> GitCommandResult<CommitSummary> {
        super::commands::git_commit(project_root, request)
    }

    pub fn git_amend(
        &self,
        project_root: String,
        request: CommitRequest,
    ) -> GitCommandResult<CommitSummary> {
        super::commands::git_amend(project_root, request)
    }

    pub fn git_history(
        &self,
        project_root: String,
        request: HistoryRequest,
    ) -> GitCommandResult<Vec<CommitSummary>> {
        super::commands::git_history(project_root, request)
    }

    pub fn git_commit_summary(
        &self,
        project_root: String,
        request: RevisionRequest,
    ) -> GitCommandResult<CommitSummary> {
        super::commands::git_commit_summary(project_root, request)
    }

    pub fn git_diff(
        &self,
        project_root: String,
        request: DiffRequest,
    ) -> GitCommandResult<DiffResult> {
        super::commands::git_diff(project_root, request)
    }

    pub fn git_branches(&self, project_root: String) -> GitCommandResult<Vec<BranchSummary>> {
        super::commands::git_branches(project_root)
    }

    pub fn git_create_branch(
        &self,
        project_root: String,
        request: CreateBranchRequest,
    ) -> GitCommandResult<BranchSummary> {
        super::commands::git_create_branch(project_root, request)
    }

    pub fn git_delete_branch(
        &self,
        project_root: String,
        request: NamedRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_delete_branch(project_root, request)
    }

    pub fn git_rename_branch(
        &self,
        project_root: String,
        request: RenameRequest,
    ) -> GitCommandResult<BranchSummary> {
        super::commands::git_rename_branch(project_root, request)
    }

    pub fn git_tags(&self, project_root: String) -> GitCommandResult<Vec<TagSummary>> {
        super::commands::git_tags(project_root)
    }

    pub fn git_create_tag(
        &self,
        project_root: String,
        request: CreateTagRequest,
    ) -> GitCommandResult<TagSummary> {
        super::commands::git_create_tag(project_root, request)
    }

    pub fn git_delete_tag(
        &self,
        project_root: String,
        request: NamedRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_delete_tag(project_root, request)
    }

    pub fn git_stashes(&self, project_root: String) -> GitCommandResult<Vec<StashSummary>> {
        super::commands::git_stashes(project_root)
    }

    pub fn git_create_stash(
        &self,
        project_root: String,
        request: CreateStashRequest,
    ) -> GitCommandResult<StashSummary> {
        super::commands::git_create_stash(project_root, request)
    }

    pub fn git_apply_stash(
        &self,
        project_root: String,
        request: StashIndexRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_apply_stash(project_root, request)
    }

    pub fn git_drop_stash(
        &self,
        project_root: String,
        request: StashIndexRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_drop_stash(project_root, request)
    }

    pub fn git_reset(
        &self,
        project_root: String,
        request: ResetRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_reset(project_root, request)
    }

    pub fn git_cherry_pick(
        &self,
        project_root: String,
        request: RevisionRequest,
    ) -> GitCommandResult<OperationState> {
        super::commands::git_cherry_pick(project_root, request)
    }

    pub fn git_revert(
        &self,
        project_root: String,
        request: RevisionRequest,
    ) -> GitCommandResult<OperationState> {
        super::commands::git_revert(project_root, request)
    }

    pub fn git_restore_path(
        &self,
        project_root: String,
        request: RevisionFileRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_restore_path(project_root, request)
    }

    pub fn git_cleanup_state(&self, project_root: String) -> GitCommandResult<RepositorySummary> {
        super::commands::git_cleanup_state(project_root)
    }

    pub fn git_remotes(&self, project_root: String) -> GitCommandResult<Vec<RemoteSummary>> {
        super::commands::git_remotes(project_root)
    }

    pub fn git_add_remote(
        &self,
        project_root: String,
        request: AddRemoteRequest,
    ) -> GitCommandResult<RemoteSummary> {
        super::commands::git_add_remote(project_root, request)
    }

    pub fn git_delete_remote(
        &self,
        project_root: String,
        request: NamedRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_delete_remote(project_root, request)
    }

    pub fn git_rename_remote(
        &self,
        project_root: String,
        request: RenameRequest,
    ) -> GitCommandResult<RemoteSummary> {
        super::commands::git_rename_remote(project_root, request)
    }

    pub fn git_fetch(
        &self,
        project_root: String,
        request: FetchRequest,
    ) -> GitCommandResult<RemoteOperationResult> {
        super::commands::git_fetch(project_root, request)
    }

    pub fn git_push(
        &self,
        project_root: String,
        request: PushRequest,
    ) -> GitCommandResult<RemoteOperationResult> {
        super::commands::git_push(project_root, request)
    }

    pub fn git_pull(
        &self,
        project_root: String,
        request: PullRequest,
    ) -> GitCommandResult<RemoteOperationResult> {
        super::commands::git_pull(project_root, request)
    }

    pub fn git_clone(
        &self,
        project_root: String,
        request: CloneRequest,
    ) -> GitCommandResult<RepositorySummary> {
        super::commands::git_clone(project_root, request)
    }

    pub fn git_read_config(&self, project_root: String) -> GitCommandResult<Vec<ConfigEntry>> {
        super::commands::git_read_config(project_root)
    }

    pub fn git_write_config(
        &self,
        project_root: String,
        request: ConfigRequest,
    ) -> GitCommandResult<ConfigEntry> {
        super::commands::git_write_config(project_root, request)
    }

    pub fn git_file_history(
        &self,
        project_root: String,
        request: FileHistoryRequest,
    ) -> GitCommandResult<Vec<CommitSummary>> {
        super::commands::git_file_history(project_root, request)
    }

    pub fn git_read_file_at_revision(
        &self,
        project_root: String,
        request: RevisionFileRequest,
    ) -> GitCommandResult<RevisionFileContent> {
        super::commands::git_read_file_at_revision(project_root, request)
    }

    pub fn git_materialize_revision(
        &self,
        project_root: String,
        request: MaterializeRevisionRequest,
    ) -> GitCommandResult<RevisionSnapshot> {
        super::commands::git_materialize_revision(project_root, request)
    }

    pub fn git_conflicts(&self, project_root: String) -> GitCommandResult<Vec<ConflictEntry>> {
        super::commands::git_conflicts(project_root)
    }

    pub fn git_merge(
        &self,
        project_root: String,
        request: MergeRequest,
    ) -> GitCommandResult<OperationState> {
        super::commands::git_merge(project_root, request)
    }

    pub fn git_rebase_start(
        &self,
        project_root: String,
        request: RebaseRequest,
    ) -> GitCommandResult<OperationState> {
        super::commands::git_rebase_start(project_root, request)
    }

    pub fn git_rebase_continue(&self, project_root: String) -> GitCommandResult<OperationState> {
        super::commands::git_rebase_continue(project_root)
    }

    pub fn git_abort_operation(&self, project_root: String) -> GitCommandResult<RepositorySummary> {
        super::commands::git_abort_operation(project_root)
    }

    pub fn git_release_revision_snapshot(&self, root_path: String) -> Result<(), String> {
        super::snapshot::git_release_revision_snapshot(root_path)
    }
}

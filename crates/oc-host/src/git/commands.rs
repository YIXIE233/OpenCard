use super::*;

pub fn git_inspect(project_root: String) -> GitCommandResult<RepositorySummary> {
    run_shared(&project_root, || inspect_repository(&project_root)).into()
}

pub fn git_initialize(
    project_root: String,
    identity: GitIdentity,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || {
        initialize_repository(&project_root, &identity)
    })
    .into()
}

pub fn git_status(project_root: String) -> GitCommandResult<GitStatusResult> {
    command_result_with_conflicts(
        run_shared(&project_root, || read_status(&project_root)),
        |value| value.repository.has_conflicts,
    )
}

pub fn git_stage(
    project_root: String,
    request: PathRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || stage_paths(&project_root, &request)).into()
}

pub fn git_stage_all(project_root: String) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || stage_all(&project_root)).into()
}

pub fn git_unstage(
    project_root: String,
    request: PathRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || unstage_paths(&project_root, &request)).into()
}

pub fn git_unstage_all(project_root: String) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || unstage_all(&project_root)).into()
}

pub fn git_discard(
    project_root: String,
    request: PathRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || discard_paths(&project_root, &request)).into()
}

pub fn git_commit(project_root: String, request: CommitRequest) -> GitCommandResult<CommitSummary> {
    run_exclusive(&project_root, || create_commit(&project_root, &request)).into()
}

pub fn git_amend(project_root: String, request: CommitRequest) -> GitCommandResult<CommitSummary> {
    run_exclusive(&project_root, || amend_commit(&project_root, &request)).into()
}

pub fn git_history(
    project_root: String,
    request: HistoryRequest,
) -> GitCommandResult<Vec<CommitSummary>> {
    run_shared(&project_root, || read_history(&project_root, &request)).into()
}

pub fn git_commit_summary(
    project_root: String,
    request: RevisionRequest,
) -> GitCommandResult<CommitSummary> {
    run_shared(&project_root, || {
        read_commit_summary(&project_root, &request)
    })
    .into()
}

pub fn git_diff(project_root: String, request: DiffRequest) -> GitCommandResult<DiffResult> {
    run_shared(&project_root, || read_diff(&project_root, &request)).into()
}

pub fn git_branches(project_root: String) -> GitCommandResult<Vec<BranchSummary>> {
    run_shared(&project_root, || list_branches(&project_root)).into()
}

pub fn git_create_branch(
    project_root: String,
    request: CreateBranchRequest,
) -> GitCommandResult<BranchSummary> {
    run_exclusive(&project_root, || create_branch(&project_root, &request)).into()
}

pub fn git_delete_branch(
    project_root: String,
    request: NamedRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || delete_branch(&project_root, &request)).into()
}

pub fn git_rename_branch(
    project_root: String,
    request: RenameRequest,
) -> GitCommandResult<BranchSummary> {
    run_exclusive(&project_root, || rename_branch(&project_root, &request)).into()
}

pub fn git_tags(project_root: String) -> GitCommandResult<Vec<TagSummary>> {
    run_shared(&project_root, || list_tags(&project_root)).into()
}

pub fn git_create_tag(
    project_root: String,
    request: CreateTagRequest,
) -> GitCommandResult<TagSummary> {
    run_exclusive(&project_root, || create_tag(&project_root, &request)).into()
}

pub fn git_delete_tag(
    project_root: String,
    request: NamedRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || delete_tag(&project_root, &request)).into()
}

pub fn git_stashes(project_root: String) -> GitCommandResult<Vec<StashSummary>> {
    run_shared(&project_root, || list_stashes(&project_root)).into()
}

pub fn git_create_stash(
    project_root: String,
    request: CreateStashRequest,
) -> GitCommandResult<StashSummary> {
    run_exclusive(&project_root, || create_stash(&project_root, &request)).into()
}

pub fn git_apply_stash(
    project_root: String,
    request: StashIndexRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || apply_stash(&project_root, &request)).into()
}

pub fn git_drop_stash(
    project_root: String,
    request: StashIndexRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || drop_stash(&project_root, &request)).into()
}

pub fn git_reset(
    project_root: String,
    request: ResetRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || reset_repository(&project_root, &request)).into()
}

pub fn git_cherry_pick(
    project_root: String,
    request: RevisionRequest,
) -> GitCommandResult<OperationState> {
    command_result_with_conflicts(
        run_exclusive(&project_root, || cherry_pick(&project_root, &request)),
        |value| value.repository.has_conflicts,
    )
}

pub fn git_revert(
    project_root: String,
    request: RevisionRequest,
) -> GitCommandResult<OperationState> {
    command_result_with_conflicts(
        run_exclusive(&project_root, || revert_commit(&project_root, &request)),
        |value| value.repository.has_conflicts,
    )
}

pub fn git_restore_path(
    project_root: String,
    request: RevisionFileRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || {
        restore_path_at_revision(&project_root, &request)
    })
    .into()
}

pub fn git_cleanup_state(project_root: String) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || cleanup_operation_state(&project_root)).into()
}

pub fn git_remotes(project_root: String) -> GitCommandResult<Vec<RemoteSummary>> {
    run_shared(&project_root, || list_remotes(&project_root)).into()
}

pub fn git_add_remote(
    project_root: String,
    request: AddRemoteRequest,
) -> GitCommandResult<RemoteSummary> {
    run_exclusive(&project_root, || add_remote(&project_root, &request)).into()
}

pub fn git_delete_remote(
    project_root: String,
    request: NamedRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || delete_remote(&project_root, &request)).into()
}

pub fn git_rename_remote(
    project_root: String,
    request: RenameRequest,
) -> GitCommandResult<RemoteSummary> {
    run_exclusive(&project_root, || rename_remote(&project_root, &request)).into()
}

pub fn git_fetch(
    project_root: String,
    request: FetchRequest,
) -> GitCommandResult<RemoteOperationResult> {
    run_exclusive(&project_root, || fetch_remote(&project_root, &request)).into()
}

pub fn git_push(
    project_root: String,
    request: PushRequest,
) -> GitCommandResult<RemoteOperationResult> {
    run_exclusive(&project_root, || push_remote(&project_root, &request)).into()
}

pub fn git_pull(
    project_root: String,
    request: PullRequest,
) -> GitCommandResult<RemoteOperationResult> {
    command_result_with_conflicts(
        run_exclusive(&project_root, || pull_remote(&project_root, &request)),
        |value| value.repository.has_conflicts || !value.conflicts.is_empty(),
    )
}

pub fn git_clone(
    project_root: String,
    request: CloneRequest,
) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || clone_repository(&project_root, &request)).into()
}

pub fn git_read_config(project_root: String) -> GitCommandResult<Vec<ConfigEntry>> {
    run_shared(&project_root, || read_repository_config(&project_root)).into()
}

pub fn git_write_config(
    project_root: String,
    request: ConfigRequest,
) -> GitCommandResult<ConfigEntry> {
    run_exclusive(&project_root, || {
        write_repository_config(&project_root, &request)
    })
    .into()
}

pub fn git_file_history(
    project_root: String,
    request: FileHistoryRequest,
) -> GitCommandResult<Vec<CommitSummary>> {
    run_shared(&project_root, || read_file_history(&project_root, &request)).into()
}

pub fn git_read_file_at_revision(
    project_root: String,
    request: RevisionFileRequest,
) -> GitCommandResult<RevisionFileContent> {
    run_shared(&project_root, || {
        read_file_at_revision(&project_root, &request)
    })
    .into()
}

pub fn git_materialize_revision(
    project_root: String,
    request: MaterializeRevisionRequest,
) -> GitCommandResult<RevisionSnapshot> {
    run_shared(&project_root, || {
        materialize_revision(&project_root, &request)
    })
    .into()
}

pub fn git_conflicts(project_root: String) -> GitCommandResult<Vec<ConflictEntry>> {
    command_result_with_conflicts(
        run_shared(&project_root, || read_conflicts(&project_root)),
        |value| !value.is_empty(),
    )
}

pub fn git_merge(project_root: String, request: MergeRequest) -> GitCommandResult<OperationState> {
    command_result_with_conflicts(
        run_exclusive(&project_root, || merge_revision(&project_root, &request)),
        |value| value.repository.has_conflicts,
    )
}

pub fn git_rebase_start(
    project_root: String,
    request: RebaseRequest,
) -> GitCommandResult<OperationState> {
    command_result_with_conflicts(
        run_exclusive(&project_root, || start_rebase(&project_root, &request)),
        |value| value.repository.has_conflicts,
    )
}

pub fn git_rebase_continue(project_root: String) -> GitCommandResult<OperationState> {
    command_result_with_conflicts(
        run_exclusive(&project_root, || continue_rebase(&project_root)),
        |value| value.repository.has_conflicts,
    )
}

pub fn git_abort_operation(project_root: String) -> GitCommandResult<RepositorySummary> {
    run_exclusive(&project_root, || abort_operation(&project_root)).into()
}

use super::*;
use git2::{RepositoryState, ResetType};
use std::path::Path;

pub fn merge_revision(
    project_root: &str,
    request: &MergeRequest,
) -> GitServiceResult<OperationState> {
    let (root, repository) = open_exact_repository(project_root)?;
    if repository_summary(&root, &repository)?.has_changes {
        return Err(GitServiceError::new(
            GitErrorKind::Conflict,
            "Merge requires a clean index and worktree",
        ));
    }
    let object = repository
        .revparse_single(request.revision.trim())
        .map_err(GitServiceError::from_git)?;
    let target = repository
        .find_annotated_commit(object.id())
        .map_err(GitServiceError::from_git)?;
    let (analysis, _) = repository
        .merge_analysis(&[&target])
        .map_err(GitServiceError::from_git)?;
    if analysis.is_up_to_date() {
        return operation_state(&root, &repository, "up-to-date");
    }
    if analysis.is_fast_forward() {
        let branch = repository
            .head()
            .ok()
            .and_then(|head| head.shorthand().ok().map(str::to_owned))
            .ok_or_else(|| {
                GitServiceError::new(
                    GitErrorKind::InvalidInput,
                    "Fast-forward requires a current branch",
                )
            })?;
        fast_forward_branch(&repository, &branch, target.id())?;
        return operation_state(&root, &repository, "fast-forwarded");
    }
    if request.fast_forward_only {
        return Err(GitServiceError::new(
            GitErrorKind::NonFastForward,
            "The histories have diverged",
        ));
    }
    repository
        .merge(&[&target], None, None)
        .map_err(GitServiceError::from_git)?;
    operation_state(&root, &repository, "merge-pending")
}

pub fn start_rebase(
    project_root: &str,
    request: &RebaseRequest,
) -> GitServiceResult<OperationState> {
    let (root, repository) = open_exact_repository(project_root)?;
    if repository_summary(&root, &repository)?.has_changes {
        return Err(GitServiceError::new(
            GitErrorKind::Conflict,
            "Rebase requires a clean index and worktree",
        ));
    }
    let upstream_object = repository
        .revparse_single(request.upstream.trim())
        .map_err(GitServiceError::from_git)?;
    let upstream = repository
        .find_annotated_commit(upstream_object.id())
        .map_err(GitServiceError::from_git)?;
    let onto = request
        .onto
        .as_deref()
        .map(|revision| {
            let object = repository
                .revparse_single(revision)
                .map_err(GitServiceError::from_git)?;
            repository
                .find_annotated_commit(object.id())
                .map_err(GitServiceError::from_git)
        })
        .transpose()?;
    let mut rebase = repository
        .rebase(None, Some(&upstream), onto.as_ref(), None)
        .map_err(GitServiceError::from_git)?;
    let outcome = match rebase.next() {
        Some(operation) => {
            operation.map_err(GitServiceError::from_git)?;
            "rebase-step"
        }
        None => {
            let signature = repository.signature().map_err(GitServiceError::from_git)?;
            rebase
                .finish(Some(&signature))
                .map_err(GitServiceError::from_git)?;
            "rebased"
        }
    };
    drop(rebase);
    operation_state(&root, &repository, outcome)
}

pub fn continue_rebase(project_root: &str) -> GitServiceResult<OperationState> {
    let (root, repository) = open_exact_repository(project_root)?;
    let signature = repository.signature().map_err(GitServiceError::from_git)?;
    let mut rebase = repository
        .open_rebase(None)
        .map_err(GitServiceError::from_git)?;
    rebase
        .commit(None, &signature, None)
        .map_err(GitServiceError::from_git)?;
    let outcome = match rebase.next() {
        Some(operation) => {
            operation.map_err(GitServiceError::from_git)?;
            "rebase-step"
        }
        None => {
            rebase
                .finish(Some(&signature))
                .map_err(GitServiceError::from_git)?;
            "rebased"
        }
    };
    drop(rebase);
    operation_state(&root, &repository, outcome)
}

pub fn abort_operation(project_root: &str) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    if repository.state() == RepositoryState::Rebase
        || repository.state() == RepositoryState::RebaseInteractive
        || repository.state() == RepositoryState::RebaseMerge
    {
        let mut rebase = repository
            .open_rebase(None)
            .map_err(GitServiceError::from_git)?;
        rebase.abort().map_err(GitServiceError::from_git)?;
    } else if repository.state() != RepositoryState::Clean {
        let original = repository
            .revparse_single("ORIG_HEAD")
            .map_err(GitServiceError::from_git)?;
        repository
            .reset(&original, ResetType::Hard, None)
            .map_err(GitServiceError::from_git)?;
        repository
            .cleanup_state()
            .map_err(GitServiceError::from_git)?;
    }
    repository_summary(&root, &repository)
}

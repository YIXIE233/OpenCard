use super::*;
use git2::{DiffOptions, Sort, build::CheckoutBuilder};
use std::path::{Path, PathBuf};

pub(crate) fn operation_state(
    root: &Path,
    repository: &Repository,
    operation: &str,
) -> GitServiceResult<OperationState> {
    let conflicts = read_status(root.to_string_lossy().as_ref())?
        .entries
        .into_iter()
        .filter(|entry| entry.conflicted)
        .map(|entry| entry.path)
        .collect();
    Ok(OperationState {
        repository: repository_summary(root, repository)?,
        operation: operation.to_string(),
        conflicts,
    })
}

pub fn cherry_pick(
    project_root: &str,
    request: &RevisionRequest,
) -> GitServiceResult<OperationState> {
    let (root, repository) = open_exact_repository(project_root)?;
    let commit = repository
        .find_commit(resolve_oid(&repository, request.revision.trim())?)
        .map_err(GitServiceError::from_git)?;
    repository
        .cherrypick(&commit, None)
        .map_err(GitServiceError::from_git)?;
    operation_state(&root, &repository, "cherry-pick")
}

pub fn revert_commit(
    project_root: &str,
    request: &RevisionRequest,
) -> GitServiceResult<OperationState> {
    let (root, repository) = open_exact_repository(project_root)?;
    let commit = repository
        .find_commit(resolve_oid(&repository, request.revision.trim())?)
        .map_err(GitServiceError::from_git)?;
    repository
        .revert(&commit, None)
        .map_err(GitServiceError::from_git)?;
    operation_state(&root, &repository, "revert")
}

/// Puts one path back as it was at a revision, in the working tree and the index, leaving every other
/// path as it is. A path the revision does not have is left alone rather than deleted.
pub fn restore_path_at_revision(
    project_root: &str,
    request: &RevisionFileRequest,
) -> GitServiceResult<RepositorySummary> {
    let path = validate_relative_path(&request.path)?.to_path_buf();
    let (root, repository) = open_exact_repository(project_root)?;
    let object = repository
        .revparse_single(request.revision.trim())
        .map_err(GitServiceError::from_git)?;
    let mut checkout = CheckoutBuilder::new();
    checkout.force().path(&path);
    repository
        .checkout_tree(&object, Some(&mut checkout))
        .map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn cleanup_operation_state(project_root: &str) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    repository
        .cleanup_state()
        .map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn read_file_history(
    project_root: &str,
    request: &FileHistoryRequest,
) -> GitServiceResult<Vec<CommitSummary>> {
    let path = validate_relative_path(&request.path)?.to_path_buf();
    let (_, repository) = open_exact_repository(project_root)?;
    let mut walk = repository.revwalk().map_err(GitServiceError::from_git)?;
    walk.push_head().map_err(GitServiceError::from_git)?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
        .map_err(GitServiceError::from_git)?;
    let limit = request.limit.unwrap_or(100).clamp(1, 1000);
    let mut result = Vec::new();
    for oid in walk {
        let commit = repository
            .find_commit(oid.map_err(GitServiceError::from_git)?)
            .map_err(GitServiceError::from_git)?;
        let tree = commit.tree().map_err(GitServiceError::from_git)?;
        let parent_tree = commit.parent(0).ok().and_then(|parent| parent.tree().ok());
        let mut options = DiffOptions::new();
        options.pathspec(&path);
        let diff = repository
            .diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut options))
            .map_err(GitServiceError::from_git)?;
        if diff.deltas().len() > 0 {
            result.push(commit_summary(&commit));
            if result.len() >= limit {
                break;
            }
        }
    }
    Ok(result)
}

pub fn read_file_at_revision(
    project_root: &str,
    request: &RevisionFileRequest,
) -> GitServiceResult<RevisionFileContent> {
    let relative_path = validate_relative_path(&request.path)?;
    let (_, repository) = open_exact_repository(project_root)?;
    let object = repository
        .revparse_single(request.revision.trim())
        .map_err(GitServiceError::from_git)?;
    let commit = object.peel_to_commit().map_err(GitServiceError::from_git)?;
    let tree = commit.tree().map_err(GitServiceError::from_git)?;
    let entry = tree
        .get_path(relative_path)
        .map_err(GitServiceError::from_git)?;
    let blob = repository
        .find_blob(entry.id())
        .map_err(GitServiceError::from_git)?;
    let binary = blob.is_binary();
    let content = if binary {
        String::new()
    } else {
        match std::str::from_utf8(blob.content()) {
            Ok(content) => content.to_string(),
            Err(_) => String::new(),
        }
    };
    Ok(RevisionFileContent {
        path: request.path.replace('\\', "/"),
        binary: binary || (content.is_empty() && !blob.content().is_empty()),
        content,
    })
}

pub(crate) fn read_file_bytes_at_revision(
    project_root: &str,
    revision: &str,
    relative_path: &Path,
) -> GitServiceResult<Vec<u8>> {
    let normalized = relative_path.to_string_lossy().replace('\\', "/");
    let path = validate_relative_path(&normalized)?.to_path_buf();
    let (_, repository) = open_exact_repository(project_root)?;
    let object = repository
        .revparse_single(revision.trim())
        .map_err(GitServiceError::from_git)?;
    let commit = object.peel_to_commit().map_err(GitServiceError::from_git)?;
    let tree = commit.tree().map_err(GitServiceError::from_git)?;
    let entry = tree.get_path(&path).map_err(GitServiceError::from_git)?;
    let blob = repository
        .find_blob(entry.id())
        .map_err(GitServiceError::from_git)?;
    Ok(blob.content().to_vec())
}

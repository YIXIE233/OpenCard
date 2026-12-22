use super::*;
use git2::{DiffFormat, DiffOptions, RepositoryState, Sort};
use std::collections::HashSet;

pub fn create_commit(
    project_root: &str,
    request: &CommitRequest,
) -> GitServiceResult<CommitSummary> {
    if request.message.trim().is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "Commit message is required",
        ));
    }
    let (_, mut repository) = open_exact_repository(project_root)?;
    let operation_state = repository.state();
    if !matches!(
        operation_state,
        RepositoryState::Clean
            | RepositoryState::Merge
            | RepositoryState::CherryPick
            | RepositoryState::Revert
    ) {
        return Err(GitServiceError::new(
            GitErrorKind::Conflict,
            "The current Git operation must be continued through its dedicated command",
        ));
    }
    let signature = repository.signature().map_err(GitServiceError::from_git)?;
    let mut index = repository.index().map_err(GitServiceError::from_git)?;
    let tree_id = index.write_tree().map_err(GitServiceError::from_git)?;
    let head_details = repository
        .head()
        .ok()
        .and_then(|head| head.peel_to_commit().ok())
        .map(|commit| (commit.id(), commit.tree_id()));
    if operation_state == RepositoryState::Clean
        && head_details
            .as_ref()
            .is_some_and(|(_, parent_tree_id)| *parent_tree_id == tree_id)
    {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "There are no staged changes to commit",
        ));
    }
    let mut parent_oids = head_details
        .as_ref()
        .map(|(parent_id, _)| vec![*parent_id])
        .unwrap_or_default();
    if operation_state == RepositoryState::Merge {
        repository
            .mergehead_foreach(|oid| {
                if !parent_oids.contains(oid) {
                    parent_oids.push(*oid);
                }
                true
            })
            .map_err(GitServiceError::from_git)?;
    }
    let tree = repository
        .find_tree(tree_id)
        .map_err(GitServiceError::from_git)?;
    let parent_commits = parent_oids
        .into_iter()
        .map(|oid| {
            repository
                .find_commit(oid)
                .map_err(GitServiceError::from_git)
        })
        .collect::<GitServiceResult<Vec<_>>>()?;
    let parents = parent_commits.iter().collect::<Vec<_>>();
    let oid = repository
        .commit(
            Some("HEAD"),
            &signature,
            &signature,
            request.message.trim(),
            &tree,
            &parents,
        )
        .map_err(GitServiceError::from_git)?;
    if operation_state != RepositoryState::Clean {
        repository
            .cleanup_state()
            .map_err(GitServiceError::from_git)?;
    }
    let commit = repository
        .find_commit(oid)
        .map_err(GitServiceError::from_git)?;
    Ok(commit_summary(&commit))
}

pub fn amend_commit(
    project_root: &str,
    request: &CommitRequest,
) -> GitServiceResult<CommitSummary> {
    let (_, repository) = open_exact_repository(project_root)?;
    let head = repository
        .head()
        .and_then(|head| head.peel_to_commit())
        .map_err(GitServiceError::from_git)?;
    let signature = repository.signature().map_err(GitServiceError::from_git)?;
    let mut index = repository.index().map_err(GitServiceError::from_git)?;
    let tree_id = index.write_tree().map_err(GitServiceError::from_git)?;
    let tree = repository
        .find_tree(tree_id)
        .map_err(GitServiceError::from_git)?;
    let message = if request.message.trim().is_empty() {
        head.message().unwrap_or_default()
    } else {
        request.message.trim()
    };
    let oid = head
        .amend(
            Some("HEAD"),
            Some(&signature),
            Some(&signature),
            None,
            Some(message),
            Some(&tree),
        )
        .map_err(GitServiceError::from_git)?;
    let commit = repository
        .find_commit(oid)
        .map_err(GitServiceError::from_git)?;
    Ok(commit_summary(&commit))
}

pub fn read_history(
    project_root: &str,
    request: &HistoryRequest,
) -> GitServiceResult<Vec<CommitSummary>> {
    let (_, repository) = open_exact_repository(project_root)?;
    let mut walk = repository.revwalk().map_err(GitServiceError::from_git)?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
        .map_err(GitServiceError::from_git)?;
    if let Some(start) = request.start.as_deref() {
        walk.push(resolve_oid(&repository, start)?)
            .map_err(GitServiceError::from_git)?;
    } else {
        walk.push_head().map_err(GitServiceError::from_git)?;
    }
    let limit = request.limit.unwrap_or(100).clamp(1, 1000);
    walk.take(limit)
        .map(|oid| {
            let commit = repository
                .find_commit(oid.map_err(GitServiceError::from_git)?)
                .map_err(GitServiceError::from_git)?;
            let mut summary = commit_summary(&commit);
            summary.changed_files = commit_changed_files(&repository, &commit)?;
            Ok(summary)
        })
        .collect()
}

pub fn read_commit_summary(
    project_root: &str,
    revision: &RevisionRequest,
) -> GitServiceResult<CommitSummary> {
    let (_, repository) = open_exact_repository(project_root)?;
    let commit = repository
        .find_commit(resolve_oid(&repository, revision.revision.trim())?)
        .map_err(GitServiceError::from_git)?;
    Ok(commit_summary(&commit))
}

pub fn read_diff(project_root: &str, request: &DiffRequest) -> GitServiceResult<DiffResult> {
    let (_, repository) = open_exact_repository(project_root)?;
    let mut options = DiffOptions::new();
    if let Some(path) = request.path.as_deref() {
        options.pathspec(validate_relative_path(path)?);
    }
    let from_tree = match request.from.as_deref() {
        Some(revision) => Some(
            repository
                .find_commit(resolve_oid(&repository, revision)?)
                .and_then(|commit| commit.tree())
                .map_err(GitServiceError::from_git)?,
        ),
        None => repository
            .head()
            .ok()
            .and_then(|head| head.peel_to_tree().ok()),
    };
    let diff = match request.to {
        DiffTarget::Worktree => {
            repository.diff_tree_to_workdir_with_index(from_tree.as_ref(), Some(&mut options))
        }
        DiffTarget::Index => {
            repository.diff_tree_to_index(from_tree.as_ref(), None, Some(&mut options))
        }
        DiffTarget::Commit => {
            let revision = request.to_commit.as_deref().ok_or_else(|| {
                GitServiceError::new(GitErrorKind::InvalidInput, "toCommit is required")
            })?;
            let to_tree = repository
                .find_commit(resolve_oid(&repository, revision)?)
                .and_then(|commit| commit.tree())
                .map_err(GitServiceError::from_git)?;
            repository.diff_tree_to_tree(from_tree.as_ref(), Some(&to_tree), Some(&mut options))
        }
    }
    .map_err(GitServiceError::from_git)?;
    let mut binary_paths = HashSet::new();
    let mut file_callback = |_delta: git2::DiffDelta<'_>, _progress: f32| true;
    let mut binary_callback = |delta: git2::DiffDelta<'_>, _binary: git2::DiffBinary<'_>| {
        if let Some(path) = delta.new_file().path().or_else(|| delta.old_file().path()) {
            binary_paths.insert(path.to_path_buf());
        }
        true
    };
    diff.foreach(&mut file_callback, Some(&mut binary_callback), None, None)
        .map_err(GitServiceError::from_git)?;
    let mut patch = Vec::new();
    diff.print(DiffFormat::Patch, |_delta, _hunk, line| {
        patch.extend_from_slice(line.content());
        true
    })
    .map_err(GitServiceError::from_git)?;
    let files = diff
        .deltas()
        .map(|delta| DiffFileSummary {
            old_path: delta
                .old_file()
                .path()
                .map(|path| path.to_string_lossy().replace('\\', "/")),
            new_path: delta
                .new_file()
                .path()
                .map(|path| path.to_string_lossy().replace('\\', "/")),
            status: format!("{:?}", delta.status()).to_lowercase(),
            binary: delta
                .new_file()
                .path()
                .or_else(|| delta.old_file().path())
                .is_some_and(|path| binary_paths.contains(path)),
        })
        .collect();
    Ok(DiffResult {
        files,
        patch: String::from_utf8_lossy(&patch).into_owned(),
    })
}

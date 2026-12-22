use super::*;
use git2::{Oid, Repository, RepositoryState, Status, StatusOptions};
use std::path::{Component, Path, PathBuf};

const DEFAULT_GITIGNORE: &str = "\
.opencard-init-*
.DS_Store
._*
Thumbs.db
ehthumbs.db
Desktop.ini
/exports/
";

pub(crate) fn canonical_project_root(project_root: &str) -> GitServiceResult<PathBuf> {
    if project_root.trim().is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidProjectRoot,
            "Project root is required",
        ));
    }
    let root = std::fs::canonicalize(project_root).map_err(GitServiceError::from_io)?;
    if !root.is_dir() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidProjectRoot,
            "Project root must be an existing directory",
        ));
    }
    Ok(root)
}

pub(crate) fn normalized_path_string(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

pub(crate) fn open_exact_repository(project_root: &str) -> GitServiceResult<(PathBuf, Repository)> {
    let root = canonical_project_root(project_root)?;
    let git_path = root.join(".git");
    if !git_path.exists() {
        return Err(GitServiceError::new(
            GitErrorKind::NotInitialized,
            "The project root does not contain a Git repository",
        ));
    }
    let git_metadata = std::fs::symlink_metadata(&git_path).map_err(GitServiceError::from_io)?;
    if git_metadata.file_type().is_symlink() || !git_metadata.is_dir() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidProjectRoot,
            "The project .git path must be a directory owned by the project root",
        ));
    }
    let repository = Repository::open(&root).map_err(GitServiceError::from_git)?;
    let workdir = repository.workdir().ok_or_else(|| {
        GitServiceError::new(
            GitErrorKind::InvalidProjectRoot,
            "Bare repositories cannot be used as OpenCard projects",
        )
    })?;
    let canonical_workdir = std::fs::canonicalize(workdir).map_err(GitServiceError::from_io)?;
    if canonical_workdir != root {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidProjectRoot,
            "Git repository work directory does not match the project root",
        ));
    }
    Ok((root, repository))
}

pub(crate) fn validate_relative_path(path: &str) -> GitServiceResult<&Path> {
    let candidate = Path::new(path);
    if path.trim().is_empty() || candidate.is_absolute() {
        return Err(GitServiceError::new(
            GitErrorKind::PathOutsideProject,
            "A non-empty project-relative path is required",
        ));
    }
    if candidate.components().any(|component| {
        matches!(
            component,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        )
    }) {
        return Err(GitServiceError::new(
            GitErrorKind::PathOutsideProject,
            "Path must remain inside the project root",
        ));
    }
    Ok(candidate)
}

pub(crate) fn repository_state_name(state: RepositoryState) -> String {
    format!("{state:?}").to_lowercase()
}

pub(crate) fn repository_summary(
    root: &Path,
    repository: &Repository,
) -> GitServiceResult<RepositorySummary> {
    let head = repository.head().ok();
    let head_oid = head
        .as_ref()
        .and_then(|reference| reference.target())
        .map(|oid| oid.to_string());
    let current_branch = head
        .as_ref()
        .filter(|reference| reference.is_branch())
        .and_then(|reference| reference.shorthand().ok())
        .map(str::to_owned);
    let statuses = repository
        .statuses(None)
        .map_err(GitServiceError::from_git)?;
    let has_conflicts = statuses.iter().any(|entry| entry.status().is_conflicted());
    Ok(RepositorySummary {
        initialized: true,
        project_root: root.to_string_lossy().replace('\\', "/"),
        head: head_oid,
        current_branch,
        state: repository_state_name(repository.state()),
        has_conflicts,
        has_changes: !statuses.is_empty(),
    })
}

pub fn inspect_repository(project_root: &str) -> GitServiceResult<RepositorySummary> {
    let root = canonical_project_root(project_root)?;
    if !root.join(".git").exists() {
        return Ok(RepositorySummary {
            initialized: false,
            project_root: root.to_string_lossy().replace('\\', "/"),
            head: None,
            current_branch: None,
            state: "none".to_string(),
            has_conflicts: false,
            has_changes: false,
        });
    }
    let (_, repository) = open_exact_repository(project_root)?;
    repository_summary(&root, &repository)
}

pub fn initialize_repository(
    project_root: &str,
    identity: &GitIdentity,
) -> GitServiceResult<RepositorySummary> {
    let root = canonical_project_root(project_root)?;
    if root.join(".git").exists() {
        return Err(GitServiceError::new(
            GitErrorKind::AlreadyInitialized,
            "The project root already contains a Git repository",
        ));
    }
    if identity.name.trim().is_empty() || identity.email.trim().is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "Commit author name and email are required",
        ));
    }
    let ignore_path = root.join(".gitignore");
    if ignore_path.exists() {
        let metadata = std::fs::symlink_metadata(&ignore_path).map_err(GitServiceError::from_io)?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(GitServiceError::new(
                GitErrorKind::InvalidInput,
                "Existing .gitignore must be a regular file",
            ));
        }
    }

    let repository = Repository::init(&root).map_err(GitServiceError::from_git)?;
    let mut config = repository.config().map_err(GitServiceError::from_git)?;
    config
        .set_str("user.name", identity.name.trim())
        .map_err(GitServiceError::from_git)?;
    config
        .set_str("user.email", identity.email.trim())
        .map_err(GitServiceError::from_git)?;

    if !ignore_path.exists() {
        std::fs::write(ignore_path, DEFAULT_GITIGNORE).map_err(GitServiceError::from_io)?;
    }
    repository_summary(&root, &repository)
}

pub fn read_status(project_root: &str) -> GitServiceResult<GitStatusResult> {
    let (root, repository) = open_exact_repository(project_root)?;
    let mut options = StatusOptions::new();
    options
        .include_untracked(true)
        // 不递归列出未跟踪目录的内容：项目里一旦放进成百上千个资源文件（导入图标包、装资源包），
        // 逐文件扫描会让状态查询要好几秒，界面上就是"更改列表半天出不来"。
        // 未跟踪目录仍会作为一个条目出现，点开或提交时再逐文件处理。
        .recurse_untracked_dirs(false)
        .include_ignored(false)
        .renames_head_to_index(true)
        .renames_index_to_workdir(true);
    let statuses = repository
        .statuses(Some(&mut options))
        .map_err(GitServiceError::from_git)?;
    let entries = statuses
        .iter()
        .filter_map(|entry| {
            let path = entry.path().ok()?.replace('\\', "/");
            let status = entry.status();
            Some(GitStatusEntry {
                path,
                index_new: status.contains(Status::INDEX_NEW),
                index_modified: status.intersects(
                    Status::INDEX_MODIFIED | Status::INDEX_RENAMED | Status::INDEX_TYPECHANGE,
                ),
                index_deleted: status.contains(Status::INDEX_DELETED),
                worktree_new: status.contains(Status::WT_NEW),
                worktree_modified: status
                    .intersects(Status::WT_MODIFIED | Status::WT_RENAMED | Status::WT_TYPECHANGE),
                worktree_deleted: status.contains(Status::WT_DELETED),
                conflicted: status.is_conflicted(),
                ignored: status.is_ignored(),
            })
        })
        .collect();
    Ok(GitStatusResult {
        repository: repository_summary(&root, &repository)?,
        entries,
    })
}

pub(crate) fn resolve_oid(repository: &Repository, revision: &str) -> GitServiceResult<Oid> {
    repository
        .revparse_single(revision)
        .map(|object| object.id())
        .map_err(GitServiceError::from_git)
}

pub(crate) fn commit_summary(commit: &git2::Commit<'_>) -> CommitSummary {
    let author = commit.author();
    let id = commit.id().to_string();
    CommitSummary {
        short_id: id.chars().take(8).collect(),
        id,
        summary: commit
            .summary()
            .ok()
            .flatten()
            .unwrap_or_default()
            .to_string(),
        message: commit.message().unwrap_or_default().to_string(),
        author_name: author.name().unwrap_or_default().to_string(),
        author_email: author.email().unwrap_or_default().to_string(),
        authored_at_seconds: author.when().seconds(),
        parent_ids: commit.parent_ids().map(|id| id.to_string()).collect(),
        changed_files: Vec::new(),
    }
}

pub(crate) fn commit_changed_files(
    repository: &Repository,
    commit: &git2::Commit<'_>,
) -> GitServiceResult<Vec<CommitChangedFile>> {
    let tree = commit.tree().map_err(GitServiceError::from_git)?;
    let parent_tree = commit.parent(0).ok().and_then(|parent| parent.tree().ok());
    let diff = repository
        .diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), None)
        .map_err(GitServiceError::from_git)?;
    let mut files = diff
        .deltas()
        .filter_map(|delta| {
            let path = delta
                .new_file()
                .path()
                .or_else(|| delta.old_file().path())?;
            let status = match delta.status() {
                git2::Delta::Added | git2::Delta::Untracked => "added",
                git2::Delta::Deleted => "deleted",
                _ => "modified",
            };
            Some(CommitChangedFile {
                path: normalized_path_string(path),
                status: status.to_string(),
            })
        })
        .collect::<Vec<_>>();
    files.sort_by(|left, right| left.path.cmp(&right.path));
    files.dedup_by(|left, right| left.path == right.path);
    Ok(files)
}

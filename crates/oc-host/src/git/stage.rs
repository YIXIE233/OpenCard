use super::*;
use git2::{ErrorCode, IndexAddOption, ResetType, Status, build::CheckoutBuilder};
use std::path::{Path, PathBuf};

pub fn stage_paths(
    project_root: &str,
    request: &PathRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    let mut index = repository.index().map_err(GitServiceError::from_git)?;
    for raw_path in &request.paths {
        // 更改列表里未跟踪的目录是一条以 `/` 结尾的整体条目，索引与工作区里的路径都不带它。
        let relative = raw_path
            .trim_end_matches(|character| character == '/' || character == '\\')
            .replace('\\', "/");
        let path = validate_relative_path(&relative)?;
        if index.get_path(path, 0).is_none()
            && repository
                .status_should_ignore(path)
                .map_err(GitServiceError::from_git)?
        {
            return Err(GitServiceError::new(
                GitErrorKind::InvalidInput,
                format!("Path is ignored by Git: {}", path.to_string_lossy()),
            ));
        }
        let status = repository.status_file(path).unwrap_or(Status::CURRENT);
        if status.contains(Status::WT_DELETED) {
            index.remove_path(path).map_err(GitServiceError::from_git)?;
        } else if root.join(path).is_dir() {
            // 一个目录（整条未跟踪目录）要递归加入：`add_path` 只认单个文件。
            index
                .add_all([relative.as_str()].iter(), IndexAddOption::DEFAULT, None)
                .map_err(GitServiceError::from_git)?;
            index
                .update_all([relative.as_str()].iter(), None)
                .map_err(GitServiceError::from_git)?;
        } else {
            index.add_path(path).map_err(GitServiceError::from_git)?;
        }
    }
    index.write().map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn stage_all(project_root: &str) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    let mut index = repository.index().map_err(GitServiceError::from_git)?;
    index
        .add_all(["*"].iter(), IndexAddOption::DEFAULT, None)
        .map_err(GitServiceError::from_git)?;
    index
        .update_all(["*"].iter(), None)
        .map_err(GitServiceError::from_git)?;
    index.write().map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn unstage_paths(
    project_root: &str,
    request: &PathRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    let paths = request
        .paths
        .iter()
        .map(|path| validate_relative_path(path).map(Path::to_path_buf))
        .collect::<GitServiceResult<Vec<_>>>()?;
    match repository.head() {
        Ok(head) => {
            let target = head.peel_to_commit().map_err(GitServiceError::from_git)?;
            repository
                .reset_default(Some(target.as_object()), paths.iter())
                .map_err(GitServiceError::from_git)?;
        }
        Err(error)
            if error.code() == ErrorCode::UnbornBranch || error.code() == ErrorCode::NotFound =>
        {
            let mut index = repository.index().map_err(GitServiceError::from_git)?;
            for path in paths {
                if index.get_path(&path, 0).is_some() {
                    index
                        .remove_path(&path)
                        .map_err(GitServiceError::from_git)?;
                }
            }
            index.write().map_err(GitServiceError::from_git)?;
        }
        Err(error) => return Err(GitServiceError::from_git(error)),
    }
    repository_summary(&root, &repository)
}

pub fn unstage_all(project_root: &str) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    match repository.head() {
        Ok(head) => {
            let target = head.peel_to_commit().map_err(GitServiceError::from_git)?;
            repository
                .reset(target.as_object(), ResetType::Mixed, None)
                .map_err(GitServiceError::from_git)?;
        }
        Err(error)
            if error.code() == ErrorCode::UnbornBranch || error.code() == ErrorCode::NotFound =>
        {
            let mut index = repository.index().map_err(GitServiceError::from_git)?;
            index.clear().map_err(GitServiceError::from_git)?;
            index.write().map_err(GitServiceError::from_git)?;
        }
        Err(error) => return Err(GitServiceError::from_git(error)),
    }
    repository_summary(&root, &repository)
}

/**
 * 放弃更改：把给定路径的索引与工作区一起恢复到 HEAD，等价于 `git checkout HEAD -- <path>`。
 * HEAD 里不存在的路径（新增的文件）没有可恢复的版本，只把它从索引里摘掉，磁盘上的文件由调用方处理；
 * 一个路径都不匹配时什么都不做——绝不能退化成"整棵工作区重置"。
 */
pub fn discard_paths(
    project_root: &str,
    request: &PathRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    let head_tree = repository
        .head()
        .ok()
        .and_then(|head| head.peel_to_tree().ok());
    let mut checkout = CheckoutBuilder::new();
    checkout.force();
    let mut matched = false;
    let mut unstaged: Vec<PathBuf> = Vec::new();
    for raw_path in &request.paths {
        let relative = raw_path
            .trim_end_matches(|character| character == '/' || character == '\\')
            .replace('\\', "/");
        let path = validate_relative_path(&relative)?;
        if head_tree
            .as_ref()
            .is_some_and(|tree| tree.get_path(path).is_ok())
        {
            matched = true;
            checkout.path(path);
        } else {
            unstaged.push(path.to_path_buf());
        }
    }
    if matched {
        repository
            .checkout_head(Some(&mut checkout))
            .map_err(GitServiceError::from_git)?;
    }
    if !unstaged.is_empty() {
        let mut index = repository.index().map_err(GitServiceError::from_git)?;
        let mut changed = false;
        for path in &unstaged {
            if index.get_path(path, 0).is_some() {
                index.remove_path(path).map_err(GitServiceError::from_git)?;
                changed = true;
            }
        }
        if changed {
            index.write().map_err(GitServiceError::from_git)?;
        }
    }
    repository_summary(&root, &repository)
}

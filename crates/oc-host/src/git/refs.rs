use super::*;
use git2::{BranchType, ResetType, StashApplyOptions, StashFlags, build::CheckoutBuilder};

pub fn list_branches(project_root: &str) -> GitServiceResult<Vec<BranchSummary>> {
    let (_, repository) = open_exact_repository(project_root)?;
    let branches = repository
        .branches(None)
        .map_err(GitServiceError::from_git)?
        .map(|entry| {
            let (branch, branch_type) = entry.map_err(GitServiceError::from_git)?;
            let name = branch
                .name()
                .map_err(GitServiceError::from_git)?
                .unwrap_or_default()
                .to_string();
            Ok(BranchSummary {
                name,
                target: branch.get().target().map(|oid| oid.to_string()),
                local: branch_type == BranchType::Local,
                current: branch.is_head(),
            })
        })
        .collect();
    branches
}

pub fn create_branch(
    project_root: &str,
    request: &CreateBranchRequest,
) -> GitServiceResult<BranchSummary> {
    if request.name.trim().is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "Branch name is required",
        ));
    }
    let (_, repository) = open_exact_repository(project_root)?;
    let target = match request.start.as_deref() {
        Some(revision) => repository
            .find_commit(resolve_oid(&repository, revision)?)
            .map_err(GitServiceError::from_git)?,
        None => repository
            .head()
            .and_then(|head| head.peel_to_commit())
            .map_err(GitServiceError::from_git)?,
    };
    let branch = repository
        .branch(request.name.trim(), &target, request.force)
        .map_err(GitServiceError::from_git)?;
    Ok(BranchSummary {
        name: branch
            .name()
            .map_err(GitServiceError::from_git)?
            .unwrap_or_default()
            .to_string(),
        target: branch.get().target().map(|oid| oid.to_string()),
        local: true,
        current: false,
    })
}

pub fn checkout_revision(
    project_root: &str,
    request: &CheckoutRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    let mut checkout = CheckoutBuilder::new();
    if request.force {
        checkout.force();
    } else {
        checkout.safe();
    }
    if let Ok(branch) = repository.find_branch(request.revision.trim(), BranchType::Local) {
        let reference_name = branch
            .get()
            .name()
            .map_err(GitServiceError::from_git)?
            .to_string();
        let target = branch
            .get()
            .peel(git2::ObjectType::Commit)
            .map_err(GitServiceError::from_git)?;
        repository
            .checkout_tree(&target, Some(&mut checkout))
            .map_err(GitServiceError::from_git)?;
        repository
            .set_head(&reference_name)
            .map_err(GitServiceError::from_git)?;
    } else {
        let object = repository
            .revparse_single(request.revision.trim())
            .map_err(GitServiceError::from_git)?;
        repository
            .checkout_tree(&object, Some(&mut checkout))
            .map_err(GitServiceError::from_git)?;
        repository
            .set_head_detached(object.id())
            .map_err(GitServiceError::from_git)?;
    }
    repository_summary(&root, &repository)
}

pub fn delete_branch(
    project_root: &str,
    request: &NamedRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    let mut branch = repository
        .find_branch(request.name.trim(), BranchType::Local)
        .map_err(GitServiceError::from_git)?;
    branch.delete().map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn rename_branch(
    project_root: &str,
    request: &RenameRequest,
) -> GitServiceResult<BranchSummary> {
    let (_, repository) = open_exact_repository(project_root)?;
    let mut branch = repository
        .find_branch(request.name.trim(), BranchType::Local)
        .map_err(GitServiceError::from_git)?;
    let branch = branch
        .rename(request.new_name.trim(), request.force)
        .map_err(GitServiceError::from_git)?;
    Ok(BranchSummary {
        name: branch
            .name()
            .map_err(GitServiceError::from_git)?
            .unwrap_or_default()
            .to_string(),
        target: branch.get().target().map(|oid| oid.to_string()),
        local: true,
        current: branch.is_head(),
    })
}

pub fn list_tags(project_root: &str) -> GitServiceResult<Vec<TagSummary>> {
    let (_, repository) = open_exact_repository(project_root)?;
    let names = repository
        .tag_names(None)
        .map_err(GitServiceError::from_git)?;
    names
        .iter()
        .map(|entry| {
            let name = entry.map_err(GitServiceError::from_git)?.ok_or_else(|| {
                GitServiceError::new(GitErrorKind::InvalidInput, "Tag name is not valid UTF-8")
            })?;
            let reference = repository
                .find_reference(&format!("refs/tags/{name}"))
                .map_err(GitServiceError::from_git)?;
            let target = reference
                .peel(git2::ObjectType::Any)
                .map_err(GitServiceError::from_git)?
                .id()
                .to_string();
            Ok(TagSummary {
                name: name.to_string(),
                target,
            })
        })
        .collect()
}

pub fn create_tag(project_root: &str, request: &CreateTagRequest) -> GitServiceResult<TagSummary> {
    if request.name.trim().is_empty() || request.message.trim().is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "Tag name and message are required",
        ));
    }
    let (_, repository) = open_exact_repository(project_root)?;
    let target_revision = request.target.as_deref().unwrap_or("HEAD");
    let object = repository
        .revparse_single(target_revision)
        .map_err(GitServiceError::from_git)?;
    let signature = repository.signature().map_err(GitServiceError::from_git)?;
    repository
        .tag(
            request.name.trim(),
            &object,
            &signature,
            request.message.trim(),
            request.force,
        )
        .map_err(GitServiceError::from_git)?;
    Ok(TagSummary {
        name: request.name.trim().to_string(),
        target: object.id().to_string(),
    })
}

pub fn delete_tag(
    project_root: &str,
    request: &NamedRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    repository
        .tag_delete(request.name.trim())
        .map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn list_stashes(project_root: &str) -> GitServiceResult<Vec<StashSummary>> {
    let (_, mut repository) = open_exact_repository(project_root)?;
    let mut stashes = Vec::new();
    repository
        .stash_foreach(|index, message, oid| {
            stashes.push(StashSummary {
                index,
                message: message.to_string(),
                id: oid.to_string(),
            });
            true
        })
        .map_err(GitServiceError::from_git)?;
    Ok(stashes)
}

pub fn create_stash(
    project_root: &str,
    request: &CreateStashRequest,
) -> GitServiceResult<StashSummary> {
    let (_, mut repository) = open_exact_repository(project_root)?;
    let signature = repository.signature().map_err(GitServiceError::from_git)?;
    let mut flags = StashFlags::DEFAULT;
    if request.include_untracked {
        flags |= StashFlags::INCLUDE_UNTRACKED;
    }
    if request.include_ignored {
        flags |= StashFlags::INCLUDE_IGNORED;
    }
    let oid = repository
        .stash_save(&signature, request.message.trim(), Some(flags))
        .map_err(GitServiceError::from_git)?;
    Ok(StashSummary {
        index: 0,
        message: request.message.clone(),
        id: oid.to_string(),
    })
}

pub fn apply_stash(
    project_root: &str,
    request: &StashIndexRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, mut repository) = open_exact_repository(project_root)?;
    let mut options = StashApplyOptions::new();
    repository
        .stash_apply(request.index, Some(&mut options))
        .map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn drop_stash(
    project_root: &str,
    request: &StashIndexRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, mut repository) = open_exact_repository(project_root)?;
    repository
        .stash_drop(request.index)
        .map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn reset_repository(
    project_root: &str,
    request: &ResetRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    let object = repository
        .revparse_single(request.revision.trim())
        .map_err(GitServiceError::from_git)?;
    let mode = match request.mode {
        ResetMode::Soft => ResetType::Soft,
        ResetMode::Mixed => ResetType::Mixed,
        ResetMode::Hard => ResetType::Hard,
    };
    repository
        .reset(&object, mode, None)
        .map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

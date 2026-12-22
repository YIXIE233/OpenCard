use super::*;
use git2::{
    Cred, ErrorCode, FetchOptions, Oid, PushOptions, RemoteCallbacks, Repository,
    build::{CheckoutBuilder, RepoBuilder},
};
use std::path::PathBuf;

fn remote_callbacks(authentication: &GitAuthentication) -> RemoteCallbacks<'_> {
    let mut callbacks = RemoteCallbacks::new();
    callbacks.credentials(
        move |_url, username_from_url, _allowed| match authentication {
            GitAuthentication::Anonymous => Cred::default(),
            GitAuthentication::SshAgent { username } => {
                let username = username.as_deref().or(username_from_url).unwrap_or("git");
                Cred::ssh_key_from_agent(username)
            }
            GitAuthentication::HttpsToken { username, token } => {
                Cred::userpass_plaintext(username, token)
            }
        },
    );
    callbacks
}

fn fetch_options(authentication: &GitAuthentication) -> FetchOptions<'_> {
    let mut options = FetchOptions::new();
    options.remote_callbacks(remote_callbacks(authentication));
    options
}

fn remote_summary(name: &str, remote: &git2::Remote<'_>) -> GitServiceResult<RemoteSummary> {
    Ok(RemoteSummary {
        name: name.to_string(),
        url: Some(remote.url().map_err(GitServiceError::from_git)?.to_string()),
        push_url: remote
            .pushurl()
            .map_err(GitServiceError::from_git)?
            .map(str::to_owned),
    })
}

pub fn list_remotes(project_root: &str) -> GitServiceResult<Vec<RemoteSummary>> {
    let (_, repository) = open_exact_repository(project_root)?;
    let names = repository.remotes().map_err(GitServiceError::from_git)?;
    names
        .iter()
        .map(|entry| {
            let name = entry.map_err(GitServiceError::from_git)?.ok_or_else(|| {
                GitServiceError::new(GitErrorKind::InvalidInput, "Remote name is not valid UTF-8")
            })?;
            let remote = repository
                .find_remote(name)
                .map_err(GitServiceError::from_git)?;
            remote_summary(name, &remote)
        })
        .collect()
}

pub fn add_remote(
    project_root: &str,
    request: &AddRemoteRequest,
) -> GitServiceResult<RemoteSummary> {
    if request.name.trim().is_empty() || request.url.trim().is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "Remote name and URL are required",
        ));
    }
    let (_, repository) = open_exact_repository(project_root)?;
    let remote = repository
        .remote(request.name.trim(), request.url.trim())
        .map_err(GitServiceError::from_git)?;
    remote_summary(request.name.trim(), &remote)
}

pub fn delete_remote(
    project_root: &str,
    request: &NamedRequest,
) -> GitServiceResult<RepositorySummary> {
    let (root, repository) = open_exact_repository(project_root)?;
    repository
        .remote_delete(request.name.trim())
        .map_err(GitServiceError::from_git)?;
    repository_summary(&root, &repository)
}

pub fn rename_remote(
    project_root: &str,
    request: &RenameRequest,
) -> GitServiceResult<RemoteSummary> {
    let (_, repository) = open_exact_repository(project_root)?;
    let problems = repository
        .remote_rename(request.name.trim(), request.new_name.trim())
        .map_err(GitServiceError::from_git)?;
    if !problems.is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "Some remote refspecs could not be renamed",
        ));
    }
    let remote = repository
        .find_remote(request.new_name.trim())
        .map_err(GitServiceError::from_git)?;
    remote_summary(request.new_name.trim(), &remote)
}

pub fn fetch_remote(
    project_root: &str,
    request: &FetchRequest,
) -> GitServiceResult<RemoteOperationResult> {
    let (root, repository) = open_exact_repository(project_root)?;
    let mut remote = repository
        .find_remote(request.remote.trim())
        .map_err(GitServiceError::from_git)?;
    let mut options = fetch_options(&request.authentication);
    let refspecs = request
        .refspecs
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>();
    remote
        .fetch(&refspecs, Some(&mut options), None)
        .map_err(GitServiceError::from_git)?;
    Ok(RemoteOperationResult {
        repository: repository_summary(&root, &repository)?,
        operation: "fetch".to_string(),
        outcome: "fetched".to_string(),
        conflicts: Vec::new(),
    })
}

pub fn push_remote(
    project_root: &str,
    request: &PushRequest,
) -> GitServiceResult<RemoteOperationResult> {
    if request.refspecs.is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "At least one push refspec is required",
        ));
    }
    let (root, repository) = open_exact_repository(project_root)?;
    let mut remote = repository
        .find_remote(request.remote.trim())
        .map_err(GitServiceError::from_git)?;
    let mut options = PushOptions::new();
    options.remote_callbacks(remote_callbacks(&request.authentication));
    let refspecs = request
        .refspecs
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>();
    remote
        .push(&refspecs, Some(&mut options))
        .map_err(GitServiceError::from_git)?;
    Ok(RemoteOperationResult {
        repository: repository_summary(&root, &repository)?,
        operation: "push".to_string(),
        outcome: "pushed".to_string(),
        conflicts: Vec::new(),
    })
}

fn validate_clone_target(project_root: &str) -> GitServiceResult<PathBuf> {
    let target = PathBuf::from(project_root);
    if !target.is_absolute() || target.file_name().is_none() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidProjectRoot,
            "Clone target must be an absolute project directory path",
        ));
    }
    if target.exists() {
        return Err(GitServiceError::new(
            GitErrorKind::AlreadyExists,
            "Clone target already exists",
        ));
    }
    let parent = target.parent().ok_or_else(|| {
        GitServiceError::new(
            GitErrorKind::InvalidProjectRoot,
            "Clone target has no parent directory",
        )
    })?;
    let parent = std::fs::canonicalize(parent).map_err(GitServiceError::from_io)?;
    Ok(parent.join(target.file_name().unwrap()))
}

pub fn clone_repository(
    project_root: &str,
    request: &CloneRequest,
) -> GitServiceResult<RepositorySummary> {
    if request.url.trim().is_empty()
        || request.identity.name.trim().is_empty()
        || request.identity.email.trim().is_empty()
    {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "Remote URL and commit identity are required",
        ));
    }
    let target = validate_clone_target(project_root)?;
    let fetch = fetch_options(&request.authentication);
    let mut builder = RepoBuilder::new();
    builder.fetch_options(fetch);
    if let Some(branch) = request.branch.as_deref() {
        builder.branch(branch);
    }
    let clone_result = builder.clone(request.url.trim(), &target);
    let repository = match clone_result {
        Ok(repository) => repository,
        Err(error) => {
            if target.exists() {
                std::fs::remove_dir_all(&target).map_err(GitServiceError::from_io)?;
            }
            return Err(GitServiceError::from_git(error));
        }
    };
    let mut config = repository.config().map_err(GitServiceError::from_git)?;
    config
        .set_str("user.name", request.identity.name.trim())
        .map_err(GitServiceError::from_git)?;
    config
        .set_str("user.email", request.identity.email.trim())
        .map_err(GitServiceError::from_git)?;
    let root = std::fs::canonicalize(&target).map_err(GitServiceError::from_io)?;
    repository_summary(&root, &repository)
}

pub(crate) fn fast_forward_branch(
    repository: &Repository,
    branch: &str,
    target: Oid,
) -> GitServiceResult<()> {
    let reference_name = format!("refs/heads/{branch}");
    match repository.find_reference(&reference_name) {
        Ok(mut reference) => {
            reference
                .set_target(target, "OpenCard fast-forward")
                .map_err(GitServiceError::from_git)?;
        }
        Err(error) if error.code() == ErrorCode::NotFound => {
            repository
                .reference(&reference_name, target, false, "OpenCard fast-forward")
                .map_err(GitServiceError::from_git)?;
        }
        Err(error) => return Err(GitServiceError::from_git(error)),
    }
    repository
        .set_head(&reference_name)
        .map_err(GitServiceError::from_git)?;
    let mut checkout = CheckoutBuilder::new();
    checkout.force();
    repository
        .checkout_head(Some(&mut checkout))
        .map_err(GitServiceError::from_git)
}

pub fn pull_remote(
    project_root: &str,
    request: &PullRequest,
) -> GitServiceResult<RemoteOperationResult> {
    let (root, repository) = open_exact_repository(project_root)?;
    if repository_summary(&root, &repository)?.has_changes {
        return Err(GitServiceError::new(
            GitErrorKind::Conflict,
            "Pull requires a clean index and worktree",
        ));
    }
    let fetch_request = FetchRequest {
        remote: request.remote.clone(),
        refspecs: Vec::new(),
        authentication: request.authentication.clone(),
    };
    fetch_remote(project_root, &fetch_request)?;
    let tracking_name = format!(
        "refs/remotes/{}/{}",
        request.remote.trim(),
        request.branch.trim()
    );
    let fetch_commit = repository
        .find_reference(&tracking_name)
        .and_then(|reference| repository.reference_to_annotated_commit(&reference))
        .map_err(GitServiceError::from_git)?;
    let (analysis, _) = repository
        .merge_analysis(&[&fetch_commit])
        .map_err(GitServiceError::from_git)?;
    let outcome = if analysis.is_up_to_date() {
        "up-to-date"
    } else if analysis.is_fast_forward() {
        fast_forward_branch(&repository, request.branch.trim(), fetch_commit.id())?;
        "fast-forwarded"
    } else if analysis.is_normal() {
        match request.strategy {
            PullStrategy::FastForwardOnly => {
                return Err(GitServiceError::new(
                    GitErrorKind::NonFastForward,
                    "Local and remote histories have diverged",
                ));
            }
            PullStrategy::Merge => {
                repository
                    .merge(&[&fetch_commit], None, None)
                    .map_err(GitServiceError::from_git)?;
                "merge-pending"
            }
            PullStrategy::Rebase => {
                let signature = repository.signature().map_err(GitServiceError::from_git)?;
                let mut rebase = repository
                    .rebase(None, Some(&fetch_commit), None, None)
                    .map_err(GitServiceError::from_git)?;
                while let Some(operation) = rebase.next() {
                    operation.map_err(GitServiceError::from_git)?;
                    rebase
                        .commit(None, &signature, None)
                        .map_err(GitServiceError::from_git)?;
                }
                rebase
                    .finish(Some(&signature))
                    .map_err(GitServiceError::from_git)?;
                "rebased"
            }
        }
    } else {
        return Err(GitServiceError::new(
            GitErrorKind::Git,
            "Remote history cannot be integrated into the current branch",
        ));
    };
    let conflicts = read_status(project_root)?
        .entries
        .into_iter()
        .filter(|entry| entry.conflicted)
        .map(|entry| entry.path)
        .collect();
    Ok(RemoteOperationResult {
        repository: repository_summary(&root, &repository)?,
        operation: "pull".to_string(),
        outcome: outcome.to_string(),
        conflicts,
    })
}

pub fn read_repository_config(project_root: &str) -> GitServiceResult<Vec<ConfigEntry>> {
    let (_, repository) = open_exact_repository(project_root)?;
    let config =
        git2::Config::open(&repository.path().join("config")).map_err(GitServiceError::from_git)?;
    let mut entries = config.entries(None).map_err(GitServiceError::from_git)?;
    let mut result = Vec::new();
    while let Some(entry) = entries.next() {
        let entry = entry.map_err(GitServiceError::from_git)?;
        let key = entry.name().map_err(GitServiceError::from_git)?.to_string();
        let value = entry
            .value()
            .map_err(GitServiceError::from_git)?
            .to_string();
        result.push(ConfigEntry { key, value });
    }
    Ok(result)
}

pub fn write_repository_config(
    project_root: &str,
    request: &ConfigRequest,
) -> GitServiceResult<ConfigEntry> {
    if request.key.trim().is_empty() {
        return Err(GitServiceError::new(
            GitErrorKind::InvalidInput,
            "Config key is required",
        ));
    }
    let (_, repository) = open_exact_repository(project_root)?;
    let mut config =
        git2::Config::open(&repository.path().join("config")).map_err(GitServiceError::from_git)?;
    config
        .set_str(request.key.trim(), &request.value)
        .map_err(GitServiceError::from_git)?;
    Ok(ConfigEntry {
        key: request.key.trim().to_string(),
        value: request.value.clone(),
    })
}

//! Faithful port of the former git_service.rs commands to plain git2.
//!
//! Free core operations (for example inspect_repository) return
//! GitServiceResult. Free git_* command wrappers and the matching
//! Git2Service methods return GitCommandResult and apply the
//! per-repository shared/exclusive locks. Git2Service also implements
//! crate::GitService.

#![allow(unused_imports)]

use git2::{Oid, Repository};

pub(crate) mod commands;
pub(crate) mod error;
pub(crate) mod history;
pub(crate) mod lock;
pub(crate) mod merge;
pub(crate) mod ops;
pub(crate) mod refs;
pub(crate) mod remote;
pub(crate) mod repo;
pub(crate) mod service;
pub(crate) mod service_commands;
pub(crate) mod snapshot;
pub(crate) mod stage;
pub(crate) mod types;

pub use commands::*;
pub use error::{GitCommandResult, GitErrorKind, GitServiceError, GitServiceResult};
pub use history::{amend_commit, create_commit, read_commit_summary, read_diff, read_history};
pub use merge::{abort_operation, continue_rebase, merge_revision, start_rebase};
pub use ops::{
    cherry_pick, cleanup_operation_state, read_file_at_revision, read_file_history,
    restore_path_at_revision, revert_commit,
};
pub use refs::{
    apply_stash, checkout_revision, create_branch, create_stash, create_tag, delete_branch,
    delete_tag, drop_stash, list_branches, list_stashes, list_tags, rename_branch,
    reset_repository,
};
pub use remote::{
    add_remote, clone_repository, delete_remote, fetch_remote, list_remotes, pull_remote,
    push_remote, read_repository_config, rename_remote, write_repository_config,
};
pub use repo::{initialize_repository, inspect_repository, read_status};
pub use service::Git2Service;
pub use snapshot::{git_release_revision_snapshot, materialize_revision, read_conflicts};
pub use stage::{discard_paths, stage_all, stage_paths, unstage_all, unstage_paths};
pub use types::*;

pub(crate) use error::command_result_with_conflicts;
pub(crate) use lock::{repository_lock, run_exclusive, run_shared};
pub(crate) use ops::{operation_state, read_file_bytes_at_revision};
pub(crate) use remote::fast_forward_branch;
pub(crate) use repo::{
    canonical_project_root, commit_changed_files, commit_summary, normalized_path_string,
    open_exact_repository, repository_state_name, repository_summary, resolve_oid,
    validate_relative_path,
};

#[cfg(test)]
mod tests;

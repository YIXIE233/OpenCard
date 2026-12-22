use super::*;
use crate::git::error::{GitServiceError, command_result_with_conflicts};
use crate::git::lock::{run_exclusive, run_shared};
use git2::{Repository, RepositoryState};
use std::path::{Path, PathBuf};
use tempfile::TempDir;

#[test]
fn file_history_and_local_config_are_project_scoped() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    std::fs::write(directory.path().join("card.txt"), "second\n").unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "second".into(),
        },
    )
    .unwrap();

    let history = read_file_history(
        root,
        &FileHistoryRequest {
            path: "card.txt".into(),
            limit: None,
        },
    )
    .unwrap();
    assert_eq!(history.len(), 2);
    write_repository_config(
        root,
        &ConfigRequest {
            key: "opencard.test".into(),
            value: "yes".into(),
        },
    )
    .unwrap();
    assert!(
        read_repository_config(root)
            .unwrap()
            .iter()
            .any(|entry| entry.key == "opencard.test" && entry.value == "yes")
    );
}

#[test]
fn waiting_git_commands_leave_the_runtime_free() {
    // 运行时只有一条工作线程：它要是被一个 git 命令占死，后面那个任务永远轮不到，
    // 也就没人来放行这个 git 命令。
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .build()
        .unwrap();
    let (release, wait_release) = std::sync::mpsc::channel::<()>();
    let (finished, wait_finished) = std::sync::mpsc::channel::<()>();
    runtime.spawn(async move {
        run_exclusive("/runtime", || {
            wait_release.recv().unwrap();
            Ok(())
        })
        .unwrap();
        finished.send(()).unwrap();
    });
    runtime.spawn(async move { release.send(()).unwrap() });
    assert!(
        wait_finished
            .recv_timeout(std::time::Duration::from_secs(5))
            .is_ok()
    );
}

/// 在 `first` 里等 `second` 进来：两者能同时持锁就返回 true，被排在后面就超时返回 false。
fn overlaps(
    first: impl FnOnce(&mut dyn FnMut() -> GitServiceResult<()>) -> GitServiceResult<()>
    + Send
    + 'static,
    second: impl FnOnce(&mut dyn FnMut() -> GitServiceResult<()>) -> GitServiceResult<()>
    + Send
    + 'static,
) -> bool {
    let (entered, wait_entered) = std::sync::mpsc::channel::<()>();
    let (joined, wait_joined) = std::sync::mpsc::channel::<()>();
    let holder = std::thread::spawn(move || {
        let mut overlapped = false;
        first(&mut || {
            entered.send(()).unwrap();
            overlapped = wait_joined
                .recv_timeout(std::time::Duration::from_millis(300))
                .is_ok();
            Ok(())
        })
        .unwrap();
        overlapped
    });
    wait_entered.recv().unwrap();
    // 被排在后面的那一个要等 `first` 超时放手才进得来，那时已经没人在听了。
    second(&mut || {
        let _ = joined.send(());
        Ok(())
    })
    .unwrap();
    holder.join().unwrap()
}

#[test]
fn repository_lock_queues_writers_and_shares_readers() {
    // 命令是并发执行的：同时发起的 git 操作都必须成功，撞上了排队，不报"另一个操作正在运行"。
    // 只读的不互相等（界面打开项目时就是并行读状态、历史、文件历史）；
    // 改仓库的独占；别的仓库不受影响。
    assert!(overlaps(
        |run| run_shared("/a", run),
        |run| run_shared("/a", run)
    ));
    assert!(!overlaps(
        |run| run_exclusive("/a", run),
        |run| run_shared("/a", run)
    ));
    assert!(!overlaps(
        |run| run_exclusive("/a", run),
        |run| run_exclusive("/a/", run)
    ));
    assert!(overlaps(
        |run| run_exclusive("/a", run),
        |run| run_exclusive("/b", run)
    ));
}

#[test]
fn command_result_serializes_stable_error_flags() {
    let response: GitCommandResult<()> = Err(GitServiceError::new(
        GitErrorKind::AuthenticationRequired,
        "credentials required",
    ))
    .into();
    let json = serde_json::to_value(response).unwrap();
    assert_eq!(json["ok"], false);
    assert_eq!(json["authenticationRequired"], true);
    assert_eq!(json["retryable"], false);
    assert_eq!(json["error"]["kind"], "authentication-required");
}

#[test]
fn merge_conflicts_are_structured_and_abort_restores_head() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    create_branch(
        root,
        &CreateBranchRequest {
            name: "feature".into(),
            start: None,
            force: false,
        },
    )
    .unwrap();
    checkout_revision(
        root,
        &CheckoutRequest {
            revision: "feature".into(),
            force: false,
        },
    )
    .unwrap();
    std::fs::write(directory.path().join("card.txt"), "feature\n").unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "feature".into(),
        },
    )
    .unwrap();

    checkout_revision(
        root,
        &CheckoutRequest {
            revision: "master".into(),
            force: false,
        },
    )
    .unwrap();
    std::fs::write(directory.path().join("card.txt"), "master\n").unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "master".into(),
        },
    )
    .unwrap();

    let merge = merge_revision(
        root,
        &MergeRequest {
            revision: "feature".into(),
            fast_forward_only: false,
        },
    )
    .unwrap();
    assert!(merge.repository.has_conflicts);
    let response =
        command_result_with_conflicts(Ok(merge.clone()), |value| value.repository.has_conflicts);
    assert!(response.conflicted && response.continuable && response.abortable);
    let conflicts = read_conflicts(root).unwrap();
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0].ours.path.as_deref(), Some("card.txt"));
    abort_operation(root).unwrap();
    assert_eq!(
        Repository::open(root).unwrap().state(),
        RepositoryState::Clean
    );
    assert_eq!(
        std::fs::read_to_string(directory.path().join("card.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "master\n"
    );
}

#[test]
fn completing_merge_commit_preserves_both_parents() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    create_branch(
        root,
        &CreateBranchRequest {
            name: "feature".into(),
            start: None,
            force: false,
        },
    )
    .unwrap();
    checkout_revision(
        root,
        &CheckoutRequest {
            revision: "feature".into(),
            force: false,
        },
    )
    .unwrap();
    std::fs::write(directory.path().join("feature.txt"), "feature\n").unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "feature".into(),
        },
    )
    .unwrap();

    checkout_revision(
        root,
        &CheckoutRequest {
            revision: "master".into(),
            force: false,
        },
    )
    .unwrap();
    std::fs::write(directory.path().join("master.txt"), "master\n").unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "master".into(),
        },
    )
    .unwrap();

    let merge = merge_revision(
        root,
        &MergeRequest {
            revision: "feature".into(),
            fast_forward_only: false,
        },
    )
    .unwrap();
    assert_eq!(merge.operation, "merge-pending");
    let commit = create_commit(
        root,
        &CommitRequest {
            message: "merge feature".into(),
        },
    )
    .unwrap();
    assert_eq!(commit.parent_ids.len(), 2);
    assert_eq!(
        Repository::open(root).unwrap().state(),
        RepositoryState::Clean
    );
}

#[test]
fn rebase_start_and_continue_complete_a_clean_rebase() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    create_branch(
        root,
        &CreateBranchRequest {
            name: "feature".into(),
            start: None,
            force: false,
        },
    )
    .unwrap();
    checkout_revision(
        root,
        &CheckoutRequest {
            revision: "feature".into(),
            force: false,
        },
    )
    .unwrap();
    std::fs::write(directory.path().join("feature.txt"), "feature\n").unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "feature".into(),
        },
    )
    .unwrap();

    checkout_revision(
        root,
        &CheckoutRequest {
            revision: "master".into(),
            force: false,
        },
    )
    .unwrap();
    std::fs::write(directory.path().join("master.txt"), "master\n").unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "master".into(),
        },
    )
    .unwrap();
    checkout_revision(
        root,
        &CheckoutRequest {
            revision: "feature".into(),
            force: false,
        },
    )
    .unwrap();

    let before_rebase = read_status(root).unwrap();
    assert!(
        before_rebase.entries.is_empty(),
        "unexpected pre-rebase status: {:?}",
        before_rebase.entries
    );

    let started = start_rebase(
        root,
        &RebaseRequest {
            upstream: "master".into(),
            onto: None,
        },
    )
    .unwrap();
    assert_eq!(started.operation, "rebase-step");
    let finished = continue_rebase(root).unwrap();
    assert_eq!(finished.operation, "rebased");
    assert_eq!(finished.repository.state, "clean");
    assert!(directory.path().join("master.txt").exists());
    assert!(directory.path().join("feature.txt").exists());
}

#[test]
fn binary_diff_is_identified_without_text_decoding() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    std::fs::write(directory.path().join("asset.bin"), [0, 1, 2, 3]).unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "binary".into(),
        },
    )
    .unwrap();
    std::fs::write(directory.path().join("asset.bin"), [0, 1, 9, 3]).unwrap();
    let diff = read_diff(
        root,
        &DiffRequest {
            from: None,
            to: DiffTarget::Worktree,
            to_commit: None,
            path: Some("asset.bin".into()),
        },
    )
    .unwrap();
    assert_eq!(diff.files.len(), 1);
    assert!(diff.files[0].binary);
}

#[test]
fn failed_clone_removes_only_its_new_target() {
    let parent = TempDir::new().unwrap();
    let target = parent.path().join("failed-clone");
    let result = clone_repository(
        target.to_str().unwrap(),
        &CloneRequest {
            url: parent
                .path()
                .join("missing.git")
                .to_string_lossy()
                .into_owned(),
            branch: None,
            identity: identity(),
            authentication: GitAuthentication::Anonymous,
        },
    );
    assert!(result.is_err());
    assert!(!target.exists());
}

#[test]
fn local_remote_push_and_clone_round_trip() {
    let source = initialized_repository();
    let source_root = source.path().to_str().unwrap();
    let remote = TempDir::new().unwrap();
    Repository::init_bare(remote.path()).unwrap();
    add_remote(
        source_root,
        &AddRemoteRequest {
            name: "origin".into(),
            url: remote.path().to_string_lossy().into_owned(),
        },
    )
    .unwrap();
    push_remote(
        source_root,
        &PushRequest {
            remote: "origin".into(),
            refspecs: vec!["refs/heads/master:refs/heads/master".into()],
            authentication: GitAuthentication::Anonymous,
        },
    )
    .unwrap();

    let clone_parent = TempDir::new().unwrap();
    let clone_target = clone_parent.path().join("clone");
    let summary = clone_repository(
        clone_target.to_str().unwrap(),
        &CloneRequest {
            url: remote.path().to_string_lossy().into_owned(),
            branch: Some("master".into()),
            identity: identity(),
            authentication: GitAuthentication::Anonymous,
        },
    )
    .unwrap();
    assert!(summary.initialized);
    assert_eq!(
        std::fs::read_to_string(clone_target.join("card.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "first\n"
    );

    std::fs::write(source.path().join("card.txt"), "remote update\n").unwrap();
    stage_all(source_root).unwrap();
    create_commit(
        source_root,
        &CommitRequest {
            message: "remote update".into(),
        },
    )
    .unwrap();
    push_remote(
        source_root,
        &PushRequest {
            remote: "origin".into(),
            refspecs: vec!["refs/heads/master:refs/heads/master".into()],
            authentication: GitAuthentication::Anonymous,
        },
    )
    .unwrap();
    let pull = pull_remote(
        clone_target.to_str().unwrap(),
        &PullRequest {
            remote: "origin".into(),
            branch: "master".into(),
            strategy: PullStrategy::FastForwardOnly,
            authentication: GitAuthentication::Anonymous,
        },
    )
    .unwrap();
    assert_eq!(pull.outcome, "fast-forwarded");
    assert_eq!(
        std::fs::read_to_string(clone_target.join("card.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "remote update\n"
    );
}

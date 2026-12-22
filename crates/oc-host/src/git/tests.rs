use super::*;
use crate::git::repo::{open_exact_repository, validate_relative_path};
use git2::{Repository, RepositoryState};
use std::path::{Path, PathBuf};
use tempfile::TempDir;

fn identity() -> GitIdentity {
    GitIdentity {
        name: "OpenCard Test".to_string(),
        email: "test@opencard.invalid".to_string(),
    }
}

fn initialized_repository() -> TempDir {
    let directory = TempDir::new().unwrap();
    let root = directory.path().to_str().unwrap();
    initialize_repository(root, &identity()).unwrap();
    std::fs::write(directory.path().join("card.txt"), "first\n").unwrap();
    stage_all(root).unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "first".into(),
        },
    )
    .unwrap();
    directory
}

#[test]
fn stage_paths_adds_a_whole_untracked_directory() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    std::fs::create_dir_all(directory.path().join("assets/nested")).unwrap();
    std::fs::write(directory.path().join("assets/one.txt"), "one\n").unwrap();
    std::fs::write(directory.path().join("assets/nested/two.txt"), "two\n").unwrap();

    // 更改列表里未跟踪的目录是一条以 `/` 结尾的整体条目。
    stage_paths(
        root,
        &PathRequest {
            paths: vec!["assets/".into()],
        },
    )
    .unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "assets".into(),
        },
    )
    .unwrap();

    let repository = Repository::open(directory.path()).unwrap();
    let tree = repository
        .head()
        .unwrap()
        .peel_to_commit()
        .unwrap()
        .tree()
        .unwrap();
    assert!(tree.get_path(Path::new("assets/one.txt")).is_ok());
    assert!(tree.get_path(Path::new("assets/nested/two.txt")).is_ok());
}

#[test]
fn discard_paths_restores_tracked_files_and_unstages_new_ones() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    std::fs::write(directory.path().join("card.txt"), "second\n").unwrap();
    std::fs::write(directory.path().join("added.txt"), "new\n").unwrap();
    stage_paths(
        root,
        &PathRequest {
            paths: vec!["card.txt".into(), "added.txt".into()],
        },
    )
    .unwrap();

    discard_paths(
        root,
        &PathRequest {
            paths: vec!["card.txt".into(), "added.txt".into()],
        },
    )
    .unwrap();

    assert_eq!(
        std::fs::read_to_string(directory.path().join("card.txt"))
            .unwrap()
            // 检出时平台可能按 core.autocrlf 换行，这里只比内容。
            .replace("\r\n", "\n"),
        "first\n"
    );
    // 新增的文件 HEAD 里没有，只退出索引，磁盘上的文件留给调用方处理。
    assert_eq!(
        std::fs::read_to_string(directory.path().join("added.txt")).unwrap(),
        "new\n"
    );
    let entries = read_status(root).unwrap().entries;
    assert!(!entries.iter().any(|entry| entry.path == "card.txt"));
    assert!(
        entries
            .iter()
            .any(|entry| entry.path == "added.txt" && entry.worktree_new)
    );
}

#[test]
fn committing_selected_paths_leaves_the_rest_uncommitted() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    std::fs::write(directory.path().join("card.txt"), "second\n").unwrap();
    std::fs::write(directory.path().join("new.txt"), "new\n").unwrap();

    // 更改列表的提交：索引先回到 HEAD，只暂存勾选的路径，然后提交。
    unstage_all(root).unwrap();
    stage_paths(
        root,
        &PathRequest {
            paths: vec!["card.txt".into()],
        },
    )
    .unwrap();
    create_commit(
        root,
        &CommitRequest {
            message: "selected".into(),
        },
    )
    .unwrap();

    let repository = Repository::open(directory.path()).unwrap();
    let tree = repository
        .head()
        .unwrap()
        .peel_to_commit()
        .unwrap()
        .tree()
        .unwrap();
    assert!(tree.get_path(Path::new("card.txt")).is_ok());
    assert!(tree.get_path(Path::new("new.txt")).is_err());
    // 没勾的改动原样留在工作区。
    assert!(
        read_status(root)
            .unwrap()
            .entries
            .iter()
            .any(|entry| entry.path == "new.txt" && entry.worktree_new)
    );
}

#[test]
fn parent_repository_is_not_treated_as_project_repository() {
    let parent = TempDir::new().unwrap();
    Repository::init(parent.path()).unwrap();
    let child = parent.path().join("project");
    std::fs::create_dir(&child).unwrap();

    let summary = inspect_repository(child.to_str().unwrap()).unwrap();
    assert!(!summary.initialized);
    let error = match open_exact_repository(child.to_str().unwrap()) {
        Ok(_) => panic!("child project unexpectedly opened the parent repository"),
        Err(error) => error,
    };
    assert_eq!(error.kind, GitErrorKind::NotInitialized);
}

#[test]
fn initialization_sets_identity_and_preserves_existing_ignore_file() {
    let directory = TempDir::new().unwrap();
    let ignore_path = directory.path().join(".gitignore");
    std::fs::write(&ignore_path, "custom/\n").unwrap();

    let summary = initialize_repository(directory.path().to_str().unwrap(), &identity()).unwrap();
    assert!(summary.initialized);
    assert_eq!(std::fs::read_to_string(ignore_path).unwrap(), "custom/\n");
    let repository = Repository::open(directory.path()).unwrap();
    assert_eq!(
        repository
            .config()
            .unwrap()
            .get_string("user.name")
            .unwrap(),
        "OpenCard Test"
    );
}

#[test]
fn invalid_gitignore_does_not_leave_a_partial_repository() {
    let directory = TempDir::new().unwrap();
    std::fs::create_dir(directory.path().join(".gitignore")).unwrap();
    let error = initialize_repository(directory.path().to_str().unwrap(), &identity()).unwrap_err();
    assert_eq!(error.kind, GitErrorKind::InvalidInput);
    assert!(!directory.path().join(".git").exists());
}

#[test]
fn status_respects_gitignore() {
    let directory = TempDir::new().unwrap();
    initialize_repository(directory.path().to_str().unwrap(), &identity()).unwrap();
    std::fs::write(directory.path().join("visible.txt"), "visible").unwrap();
    std::fs::write(directory.path().join(".opencard-init-hidden"), "hidden").unwrap();
    std::fs::write(directory.path().join(".DS_Store"), "mac").unwrap();
    std::fs::write(directory.path().join("Thumbs.db"), "win").unwrap();

    let status = read_status(directory.path().to_str().unwrap()).unwrap();
    assert!(
        status
            .entries
            .iter()
            .any(|entry| entry.path == "visible.txt" && entry.worktree_new)
    );
    assert!(
        !status
            .entries
            .iter()
            .any(|entry| entry.path.contains("hidden"))
    );
    assert!(
        !status
            .entries
            .iter()
            .any(|entry| entry.path.contains(".DS_Store"))
    );
    assert!(
        !status
            .entries
            .iter()
            .any(|entry| entry.path.contains("Thumbs.db"))
    );
}

/// 已跟踪文件的修改必须带 modified 标志：这种多位判定要用 `intersects`，
/// 用 `contains` 只有当"同时修改、重命名并改了类型"才成立——界面上就是改过的文件一条都不显示。
#[test]
fn status_reports_modified_tracked_files() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    std::fs::write(directory.path().join("card.txt"), "second\n").unwrap();

    let status = read_status(root).unwrap();
    assert!(
        status
            .entries
            .iter()
            .any(|entry| entry.path == "card.txt" && entry.worktree_modified)
    );
}

#[test]
fn relative_paths_cannot_escape_project() {
    assert!(validate_relative_path("cards/example.ocdocument").is_ok());
    assert_eq!(
        validate_relative_path("../outside").unwrap_err().kind,
        GitErrorKind::PathOutsideProject
    );
}

#[test]
fn git_pointer_files_are_not_opened_as_project_repositories() {
    let directory = TempDir::new().unwrap();
    std::fs::write(directory.path().join(".git"), "gitdir: ../outside\n").unwrap();
    let error = match open_exact_repository(directory.path().to_str().unwrap()) {
        Ok(_) => panic!("worktree pointer unexpectedly opened"),
        Err(error) => error,
    };
    assert_eq!(error.kind, GitErrorKind::InvalidProjectRoot);
}

#[test]
fn stage_commit_history_and_diff_round_trip() {
    let directory = TempDir::new().unwrap();
    let root = directory.path().to_str().unwrap();
    initialize_repository(root, &identity()).unwrap();
    std::fs::write(directory.path().join("card.txt"), "first\n").unwrap();
    stage_all(root).unwrap();
    let first = create_commit(
        root,
        &CommitRequest {
            message: "first".into(),
        },
    )
    .unwrap();

    std::fs::write(directory.path().join("card.txt"), "second\n").unwrap();
    let diff = read_diff(
        root,
        &DiffRequest {
            from: None,
            to: DiffTarget::Worktree,
            to_commit: None,
            path: Some("card.txt".into()),
        },
    )
    .unwrap();
    assert!(diff.patch.contains("first"), "{}", diff.patch);
    assert!(diff.patch.contains("second"), "{}", diff.patch);

    stage_paths(
        root,
        &PathRequest {
            paths: vec!["card.txt".into()],
        },
    )
    .unwrap();
    let second = create_commit(
        root,
        &CommitRequest {
            message: "second".into(),
        },
    )
    .unwrap();
    let history = read_history(
        root,
        &HistoryRequest {
            limit: None,
            start: None,
        },
    )
    .unwrap();
    assert_eq!(
        history
            .iter()
            .map(|commit| commit.id.as_str())
            .collect::<Vec<_>>(),
        [second.id, first.id]
    );
}

#[test]
fn reads_text_and_materializes_tracked_files_at_revision() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    std::fs::create_dir_all(directory.path().join("assets")).unwrap();
    std::fs::write(directory.path().join("assets/icon.bin"), [0_u8, 159, 255]).unwrap();
    stage_all(root).unwrap();
    let commit = create_commit(
        root,
        &CommitRequest {
            message: "resources".into(),
        },
    )
    .unwrap();

    let text = read_file_at_revision(
        root,
        &RevisionFileRequest {
            revision: commit.id.clone(),
            path: "card.txt".into(),
        },
    )
    .unwrap();
    assert_eq!(text.content, "first\n");
    assert!(!text.binary);

    let binary = read_file_at_revision(
        root,
        &RevisionFileRequest {
            revision: commit.id.clone(),
            path: "assets/icon.bin".into(),
        },
    )
    .unwrap();
    assert!(binary.binary);
    assert!(binary.content.is_empty());

    let snapshot = materialize_revision(
        root,
        &MaterializeRevisionRequest {
            revision: commit.id.clone(),
        },
    )
    .unwrap();
    let snapshot_root = PathBuf::from(&snapshot.root_path);
    assert_eq!(snapshot.revision, commit.id);
    assert_eq!(
        std::fs::read_to_string(snapshot_root.join("card.txt")).unwrap(),
        "first\n"
    );
    assert_eq!(
        std::fs::read(snapshot_root.join("assets/icon.bin")).unwrap(),
        [0_u8, 159, 255]
    );
    let second = materialize_revision(
        root,
        &MaterializeRevisionRequest {
            revision: commit.id.clone(),
        },
    )
    .unwrap();
    assert_ne!(snapshot.root_path, second.root_path);
    assert!(git_release_revision_snapshot(root.to_string()).is_err());
    git_release_revision_snapshot(snapshot.root_path).unwrap();
    assert!(!snapshot_root.exists());
    assert!(Path::new(&second.root_path).exists());
    git_release_revision_snapshot(second.root_path).unwrap();
}

#[test]
fn revision_file_read_rejects_paths_outside_project() {
    let directory = initialized_repository();
    let error = read_file_at_revision(
        directory.path().to_str().unwrap(),
        &RevisionFileRequest {
            revision: "HEAD".into(),
            path: "../outside".into(),
        },
    )
    .unwrap_err();
    assert_eq!(error.kind, GitErrorKind::PathOutsideProject);
}

#[test]
fn stage_rejects_paths_outside_project() {
    let directory = TempDir::new().unwrap();
    let root = directory.path().to_str().unwrap();
    initialize_repository(root, &identity()).unwrap();
    let error = stage_paths(
        root,
        &PathRequest {
            paths: vec!["../outside".into()],
        },
    )
    .unwrap_err();
    assert_eq!(error.kind, GitErrorKind::PathOutsideProject);
}

#[test]
fn explicit_stage_cannot_bypass_gitignore() {
    let directory = TempDir::new().unwrap();
    let root = directory.path().to_str().unwrap();
    initialize_repository(root, &identity()).unwrap();
    std::fs::write(directory.path().join(".opencard-init-secret"), "ignored").unwrap();
    let error = stage_paths(
        root,
        &PathRequest {
            paths: vec![".opencard-init-secret".into()],
        },
    )
    .unwrap_err();
    assert_eq!(error.kind, GitErrorKind::InvalidInput);
}

#[test]
fn branch_tag_and_checkout_lifecycle() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    create_branch(
        root,
        &CreateBranchRequest {
            name: "alternate".into(),
            start: None,
            force: false,
        },
    )
    .unwrap();
    checkout_revision(
        root,
        &CheckoutRequest {
            revision: "alternate".into(),
            force: false,
        },
    )
    .unwrap();
    assert!(
        list_branches(root)
            .unwrap()
            .iter()
            .any(|branch| branch.name == "alternate" && branch.current)
    );

    create_tag(
        root,
        &CreateTagRequest {
            name: "v1".into(),
            target: None,
            message: "version one".into(),
            force: false,
        },
    )
    .unwrap();
    assert_eq!(list_tags(root).unwrap()[0].name, "v1");
    delete_tag(root, &NamedRequest { name: "v1".into() }).unwrap();
    assert!(list_tags(root).unwrap().is_empty());
}

#[test]
fn stash_and_hard_reset_follow_git_semantics() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    std::fs::write(directory.path().join("card.txt"), "changed\n").unwrap();
    create_stash(
        root,
        &CreateStashRequest {
            message: "work".into(),
            include_untracked: false,
            include_ignored: false,
        },
    )
    .unwrap();
    assert_eq!(
        std::fs::read_to_string(directory.path().join("card.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "first\n"
    );
    assert_eq!(list_stashes(root).unwrap().len(), 1);
    apply_stash(root, &StashIndexRequest { index: 0 }).unwrap();
    assert_eq!(
        std::fs::read_to_string(directory.path().join("card.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "changed\n"
    );
    reset_repository(
        root,
        &ResetRequest {
            revision: "HEAD".into(),
            mode: ResetMode::Hard,
        },
    )
    .unwrap();
    assert_eq!(
        std::fs::read_to_string(directory.path().join("card.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "first\n"
    );
}

#[test]
fn restoring_one_path_leaves_every_other_path_alone() {
    let directory = initialized_repository();
    let root = directory.path().to_str().unwrap();
    let first = inspect_repository(root).unwrap().head.unwrap();
    std::fs::write(directory.path().join("card.txt"), "second\n").unwrap();
    std::fs::write(directory.path().join("other.txt"), "kept\n").unwrap();
    restore_path_at_revision(
        root,
        &RevisionFileRequest {
            revision: first,
            path: "card.txt".into(),
        },
    )
    .unwrap();
    let read = |name: &str| {
        std::fs::read_to_string(directory.path().join(name))
            .unwrap()
            .replace("\r\n", "\n")
    };
    assert_eq!(read("card.txt"), "first\n");
    assert_eq!(read("other.txt"), "kept\n");
}

mod more;

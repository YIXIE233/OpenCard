use super::*;
use git2::{ObjectType, Repository};
use std::collections::{HashSet, hash_map::DefaultHasher};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

static REVISION_SNAPSHOTS: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();

fn revision_snapshot_cache_root(project_root: &Path, revision: Oid) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    project_root.hash(&mut hasher);
    std::env::temp_dir()
        .join("opencard")
        .join("git-snapshots")
        .join(format!("{:016x}", hasher.finish()))
        .join(format!(
            "{}-{}-{}",
            revision,
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ))
}

fn materialize_tree(
    repository: &Repository,
    tree: &git2::Tree<'_>,
    destination: &Path,
) -> GitServiceResult<()> {
    for entry in tree.iter() {
        let name = entry.name().map_err(|_| {
            GitServiceError::new(
                GitErrorKind::InvalidInput,
                "Revision contains a path that is not valid UTF-8",
            )
        })?;
        if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\', ':']) {
            return Err(GitServiceError::new(
                GitErrorKind::PathOutsideProject,
                "Revision contains an unsafe path",
            ));
        }
        let target = destination.join(name);
        match entry.kind() {
            Some(ObjectType::Tree) => {
                std::fs::create_dir_all(&target).map_err(GitServiceError::from_io)?;
                let child = repository
                    .find_tree(entry.id())
                    .map_err(GitServiceError::from_git)?;
                materialize_tree(repository, &child, &target)?;
            }
            Some(ObjectType::Blob) if entry.filemode() != 0o120000 => {
                if let Some(parent) = target.parent() {
                    std::fs::create_dir_all(parent).map_err(GitServiceError::from_io)?;
                }
                let blob = repository
                    .find_blob(entry.id())
                    .map_err(GitServiceError::from_git)?;
                std::fs::write(&target, blob.content()).map_err(GitServiceError::from_io)?;
            }
            _ => {}
        }
    }
    Ok(())
}

pub fn materialize_revision(
    project_root: &str,
    request: &MaterializeRevisionRequest,
) -> GitServiceResult<RevisionSnapshot> {
    let (root, repository) = open_exact_repository(project_root)?;
    let object = repository
        .revparse_single(request.revision.trim())
        .map_err(GitServiceError::from_git)?;
    let commit = object.peel_to_commit().map_err(GitServiceError::from_git)?;
    let revision = commit.id();
    let destination = revision_snapshot_cache_root(&root, revision);
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let temporary = destination.with_extension(format!("partial-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&temporary).map_err(GitServiceError::from_io)?;
    let result = commit
        .tree()
        .map_err(GitServiceError::from_git)
        .and_then(|tree| materialize_tree(&repository, &tree, &temporary));
    if let Err(error) = result {
        let _ = std::fs::remove_dir_all(&temporary);
        return Err(error);
    }
    if let Some(parent) = destination.parent() {
        std::fs::create_dir_all(parent).map_err(GitServiceError::from_io)?;
    }
    if let Err(error) = std::fs::rename(&temporary, &destination) {
        let _ = std::fs::remove_dir_all(&temporary);
        if !destination.is_dir() {
            return Err(GitServiceError::from_io(error));
        }
    }
    REVISION_SNAPSHOTS
        .get_or_init(|| Mutex::new(HashSet::new()))
        .lock()
        .unwrap()
        .insert(destination.clone());
    Ok(RevisionSnapshot {
        revision: revision.to_string(),
        root_path: normalized_path_string(&destination),
    })
}

// 删一整棵快照目录可能要几百毫秒：不放在主线程上做，也不在删的时候占着登记表。
pub fn git_release_revision_snapshot(root_path: String) -> Result<(), String> {
    let path = PathBuf::from(root_path);
    let snapshots = REVISION_SNAPSHOTS.get_or_init(|| Mutex::new(HashSet::new()));
    if !snapshots.lock().unwrap().contains(&path) {
        return Err("Snapshot is not owned by this application".to_string());
    }
    tokio::task::block_in_place(|| {
        if path.exists() {
            std::fs::remove_dir_all(&path).map_err(|error| error.to_string())
        } else {
            Ok(())
        }
    })?;
    snapshots.lock().unwrap().remove(&path);
    Ok(())
}

fn conflict_side(entry: Option<&git2::IndexEntry>) -> ConflictSide {
    ConflictSide {
        path: entry.map(|entry| String::from_utf8_lossy(&entry.path).replace('\\', "/")),
        id: entry.map(|entry| entry.id.to_string()),
    }
}

pub fn read_conflicts(project_root: &str) -> GitServiceResult<Vec<ConflictEntry>> {
    let (_, repository) = open_exact_repository(project_root)?;
    let index = repository.index().map_err(GitServiceError::from_git)?;
    let conflicts = index.conflicts().map_err(GitServiceError::from_git)?;
    conflicts
        .map(|conflict| {
            let conflict = conflict.map_err(GitServiceError::from_git)?;
            Ok(ConflictEntry {
                ancestor: conflict_side(conflict.ancestor.as_ref()),
                ours: conflict_side(conflict.our.as_ref()),
                theirs: conflict_side(conflict.their.as_ref()),
            })
        })
        .collect()
}

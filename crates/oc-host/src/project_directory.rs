use serde::Serialize;
use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex},
};

const COUNT_LIMIT: usize = 100;
const PAGE_SIZE: usize = 256;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryEntry {
    pub name: String,
    pub is_directory: bool,
    pub is_file: bool,
    pub is_symlink: bool,
    #[serde(flatten, skip_serializing_if = "Option::is_none")]
    pub children: Option<ChildCounts>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChildCounts {
    pub visible_children: usize,
    pub hidden_children: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryBatch {
    pub entries: Vec<DirectoryEntry>,
    pub done: bool,
}

#[derive(Clone, Default)]
pub struct DirectoryScans(Arc<Mutex<HashMap<String, Arc<Mutex<DirectoryCursor>>>>>);

struct DirectoryCursor {
    entries: Vec<DirectoryEntry>,
    next: usize,
}

impl DirectoryScans {
    pub fn read_project_directory(
        &self,
        path: impl AsRef<Path>,
        request_id: &str,
        include_child_counts: bool,
    ) -> std::io::Result<DirectoryBatch> {
        let path = path.as_ref();
        let existing = self.0.lock().unwrap().get(request_id).cloned();
        let cursor = if let Some(cursor) = existing {
            cursor
        } else {
            let mut entries = std::fs::read_dir(path)?
                .map(|entry| {
                    let entry = entry?;
                    let kind = entry.file_type()?;
                    Ok(DirectoryEntry {
                        name: entry.file_name().to_string_lossy().into_owned(),
                        is_directory: kind.is_dir(),
                        is_file: kind.is_file(),
                        is_symlink: kind.is_symlink(),
                        children: if include_child_counts && kind.is_dir() {
                            count_children(&entry.path())
                        } else {
                            None
                        },
                    })
                })
                .collect::<std::io::Result<Vec<_>>>()?;
            entries.sort_by(|a, b| {
                b.is_directory
                    .cmp(&a.is_directory)
                    .then_with(|| natural_cmp(&a.name, &b.name))
            });
            let cursor = Arc::new(Mutex::new(DirectoryCursor { entries, next: 0 }));
            self.0
                .lock()
                .unwrap()
                .insert(request_id.to_owned(), cursor.clone());
            cursor
        };
        let mut reader = cursor.lock().unwrap();
        let start = reader.next;
        let end = (start + PAGE_SIZE).min(reader.entries.len());
        let entries = reader.entries[start..end].to_vec();
        reader.next = end;
        let done = end == reader.entries.len();
        if done {
            self.0.lock().unwrap().remove(request_id);
        }
        Ok(DirectoryBatch { entries, done })
    }

    pub fn cancel_project_directory(&self, request_id: &str) {
        self.0.lock().unwrap().remove(request_id);
    }
}

fn count_children(path: &Path) -> Option<ChildCounts> {
    let mut counts = ChildCounts {
        visible_children: 0,
        hidden_children: 0,
    };
    for entry in std::fs::read_dir(path).ok()?.flatten() {
        if entry.file_name().to_string_lossy().starts_with('.') {
            counts.hidden_children += 1;
        } else {
            counts.visible_children += 1;
        }
        if counts.visible_children >= COUNT_LIMIT {
            break;
        }
    }
    Some(counts)
}

fn natural_cmp(left: &str, right: &str) -> std::cmp::Ordering {
    let a = left.as_bytes();
    let b = right.as_bytes();
    let (mut i, mut j) = (0, 0);
    while i < a.len() && j < b.len() {
        if a[i].is_ascii_digit() && b[j].is_ascii_digit() {
            let (start_a, start_b) = (i, j);
            while i < a.len() && a[i].is_ascii_digit() {
                i += 1;
            }
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            let digits_a = &left[start_a..i];
            let digits_b = &right[start_b..j];
            let ord = digits_a
                .trim_start_matches('0')
                .len()
                .cmp(&digits_b.trim_start_matches('0').len())
                .then_with(|| {
                    digits_a
                        .trim_start_matches('0')
                        .cmp(digits_b.trim_start_matches('0'))
                });
            if !ord.is_eq() {
                return ord;
            }
        } else {
            let ord = a[i].to_ascii_lowercase().cmp(&b[j].to_ascii_lowercase());
            if !ord.is_eq() {
                return ord;
            }
            i += 1;
            j += 1;
        }
    }
    a.len().cmp(&b.len()).then_with(|| left.cmp(right))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paginates_in_256_entry_batches_and_releases_cursor() {
        let root = tempfile::tempdir().unwrap();
        for index in 0..513 {
            std::fs::write(root.path().join(format!("item-{index}")), "").unwrap();
        }
        let scans = DirectoryScans::default();
        let mut names = Vec::new();
        loop {
            let page = scans
                .read_project_directory(root.path(), "scan", false)
                .unwrap();
            assert!(page.entries.len() <= 256);
            names.extend(page.entries.into_iter().map(|entry| entry.name));
            if page.done {
                break;
            }
        }
        assert_eq!(names.len(), 513);
        assert!(
            names
                .windows(2)
                .all(|pair| natural_cmp(&pair[0], &pair[1]).is_le())
        );
        assert!(scans.0.lock().unwrap().is_empty());
    }

    #[test]
    fn counts_children_and_caps_visible_count_at_100() {
        let root = tempfile::tempdir().unwrap();
        let cards = root.path().join("cards");
        std::fs::create_dir_all(&cards).unwrap();
        std::fs::write(cards.join(".hidden"), "").unwrap();
        for index in 0..150 {
            std::fs::write(cards.join(index.to_string()), "").unwrap();
        }
        let counts = count_children(&cards).unwrap();
        assert_eq!(
            counts,
            ChildCounts {
                visible_children: 100,
                hidden_children: 1
            }
        );
        assert_eq!(natural_cmp("file9", "file10"), std::cmp::Ordering::Less);
    }
}

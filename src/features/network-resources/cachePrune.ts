import { indexCacheBytes, projectCacheBytes } from './networkResourceCache';
import type { NetworkResourceCacheIndex } from './networkResourceCache';

export interface CachePrunePlan {
  /** Project directory names the host should delete (orphans + evicted). */
  removeDirs: string[];
  /** Directory names present on disk but absent from the index. */
  orphanDirs: string[];
  /** Project keys evicted to satisfy the byte limit, oldest first. */
  evictedProjects: string[];
  /** Project keys dropped from the index because their directory is gone. */
  missingProjects: string[];
  nextIndex: NetworkResourceCacheIndex;
  totalBytes: number;
}

/**
 * Pure prune planning (disk work stays with the host): orphan directories
 * are removed, index entries without a directory are dropped, and while the
 * total exceeds maxBytes, whole projects are evicted oldest-used first.
 */
export function planCachePrune(
  index: NetworkResourceCacheIndex,
  existingDirs: readonly string[],
  maxBytes: number,
): CachePrunePlan {
  const dirSet = new Set(existingDirs);
  const orphanDirs = existingDirs.filter(dir => !(dir in index.projects));
  const missingProjects = Object.keys(index.projects).filter(key => !dirSet.has(key));
  const projects: NetworkResourceCacheIndex['projects'] = {};
  for (const [key, value] of Object.entries(index.projects)) {
    if (dirSet.has(key)) projects[key] = value;
  }
  const evictedProjects: string[] = [];
  const oldestFirst = Object.keys(projects).sort((a, b) => {
    const byTime = projects[a]!.lastUsedAt.localeCompare(projects[b]!.lastUsedAt);
    return byTime !== 0 ? byTime : a.localeCompare(b);
  });
  let total = Object.values(projects).reduce((sum, p) => sum + projectCacheBytes(p), 0);
  for (const key of oldestFirst) {
    if (total <= maxBytes) break;
    total -= projectCacheBytes(projects[key]!);
    evictedProjects.push(key);
    delete projects[key];
  }
  const nextIndex: NetworkResourceCacheIndex = { projects };
  return {
    removeDirs: [...orphanDirs, ...evictedProjects],
    orphanDirs,
    evictedProjects,
    missingProjects,
    nextIndex,
    totalBytes: indexCacheBytes(nextIndex),
  };
}

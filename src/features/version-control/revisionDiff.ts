import type { ChangedFile, CommitSummary, DiffEditor, DiffSource, GitWorkbenchPorts, Snapshot } from './gitPorts';

export function diffEditor(path: string): DiffEditor {
  if (/\.ocdocument$/i.test(path)) return 'CardDiff';
  if (/\.(ttf|otf|ttc|otc|woff2?)$/i.test(path)) return 'FontDiffView';
  if (/\.(png|svg|jpe?g|webp|bmp|gif|avif|ico|tiff?)$/i.test(path)) return 'ImageDiff';
  return 'OcDiffEditor';
}

export async function openRevisionDiff(ports: GitWorkbenchPorts, commit: CommitSummary, file: ChangedFile) {
  const { path } = file;
  const editor = diffEditor(path);
  const snapshots: Snapshot[] = [];
  const read = async (revision?: string): Promise<DiffSource> => {
    if (!revision) return { kind: 'empty' };
    if (editor === 'OcDiffEditor') {
      const result = await ports.invoke('git_read_file_at_revision', { revision, path });
      if (!result.binary) return { kind: 'text', revision, content: result.content };
    }
    const snapshot = await ports.invoke('git_materialize_revision', { revision });
    snapshots.push(snapshot);
    return { kind: 'snapshot', snapshot };
  };
  const close = async () => {
    const releases = snapshots.splice(0).map(({ rootPath }) => ports.invoke('git_release_revision_snapshot', { rootPath }));
    await Promise.all(releases);
  };
  try {
    // Sequential acquisition: if the second side fails, we still own every lease.
    const left = await read(file.status === 'added' ? undefined : commit.parentIds[0]);
    const right = await read(file.status === 'deleted' ? undefined : commit.id);
    await ports.openDiff({ editor, path, left, right, close });
  } catch (error) {
    await close();
    throw error;
  }
}

export async function openLocalDiff(ports: GitWorkbenchPorts, path: string, staged: boolean, head: string | null) {
  const to = staged ? 'index' : 'worktree';
  const changes = await ports.invoke('git_diff', { to, path });
  const editor = diffEditor(path);
  const snapshot = head && changes.files.some(f => f.status !== 'added')
    ? await ports.invoke('git_materialize_revision', { revision: head }) : null;
  let released = false;
  const close = async () => {
    if (!snapshot || released) return;
    released = true;
    await ports.invoke('git_release_revision_snapshot', { rootPath: snapshot.rootPath });
  };
  try {
    await ports.openDiff({
      editor, path, changes, left: snapshot ? { kind: 'snapshot', snapshot } : { kind: 'empty' },
      right: changes.files.some(f => f.status === 'deleted') ? { kind: 'empty' } : { kind: to }, close,
    });
  } catch (error) {
    await close();
    throw error;
  }
}

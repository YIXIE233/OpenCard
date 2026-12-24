import type { ChangedFile, CommitSummary, DiffEditor, DiffSource, GitInvoke, GitWorkbenchPorts, Snapshot } from './gitPorts';

export function diffEditor(path: string): DiffEditor {
  if (/\.ocdocument$/i.test(path)) return 'CardDiff';
  if (/\.(ttf|otf|ttc|otc|woff2?)$/i.test(path)) return 'FontDiffView';
  if (/\.(png|svg|jpe?g|webp|bmp|gif|avif|ico|tiff?)$/i.test(path)) return 'ImageDiff';
  return 'OcDiffEditor';
}

function revisionSources(invoke: GitInvoke, path: string) {
  const editor = diffEditor(path);
  const snapshots: Snapshot[] = [];
  const read = async (revision?: string): Promise<DiffSource> => {
    if (!revision) return { kind: 'empty' };
    if (editor === 'OcDiffEditor') {
      const result = await invoke('git_read_file_at_revision', { revision, path });
      if (!result.binary) return { kind: 'text', revision, content: result.content };
    }
    const snapshot = await invoke('git_materialize_revision', { revision });
    snapshots.push(snapshot);
    return { kind: 'snapshot', snapshot };
  };
  const close = async () => {
    const releases = snapshots.splice(0).map(({ rootPath }) => invoke('git_release_revision_snapshot', { rootPath }));
    await Promise.all(releases);
  };
  return { editor, read, close };
}

export async function openRevisionDiff(ports: GitWorkbenchPorts, commit: CommitSummary, file: ChangedFile) {
  const { path } = file;
  const { editor, read, close } = revisionSources(ports.invoke, path);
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

export async function openLocalDiff(ports: Pick<GitWorkbenchPorts, 'invoke' | 'openEditor'>, path: string, valid = () => true) {
  const owner = await ports.openEditor(path);
  if (!valid() || !owner?.isCurrent()) return;
  // A new file or inaccessible history is still an ordinary, editable file.
  const history = await ports.invoke('git_file_history', { path, limit: 1 }).catch(() => []);
  const revision = history[0];
  if (!revision || !valid() || !owner.isCurrent()) return;
  const { editor, read, close } = revisionSources(ports.invoke, path);
  let transferred = false;
  try {
    const left = await read(revision.id);
    if (!valid() || !owner.isCurrent()) return;
    owner.compare({ editor, path, beforeLabel: revision.shortId, left, right: { kind: 'worktree' }, close });
    transferred = true;
  } finally {
    if (!transferred) await close();
  }
}

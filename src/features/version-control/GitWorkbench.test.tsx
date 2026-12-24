import { expect, open, test } from 'nsh/test';
import { changeTree, timeline } from './gitModel';
import type { CommitSummary, GitInvoke, GitWorkbenchPorts } from './gitPorts';
import { diffEditor, openRevisionDiff } from './revisionDiff';

const start = () => open('./GitTestApp.tsx', { platform: 'windows', width: 880, height: 680 });
const row = (id: string, ...parentIds: string[]): CommitSummary => ({
  id, parentIds, shortId: id, changedFiles: [], summary: id, message: id, authorName: 'A', authorEmail: '', authoredAtSeconds: 0,
});

test('a single click opens a change; deleted paths, directory records and group toggles never open an editor', async () => {
  const app = await start();
  await app.press('Paths');
  await app.waitFor('id:tree-row:.config/a.md');
  await app.press('text:.config');
  await app.waitUntil(() => !app.shows('id:tree-row:.config/a.md'));
  await app.press('git-refresh');
  for (const name of ['deleted.md', 'missing.md', 'new']) await app.press('text:' + name);
  expect(app.shows('id:tree-row:.config/a.md')).toBe(false);
  expect(app.texts('event').join('')).toBe('');
  await app.press('text:cover.png');
  await app.waitFor('text:open:cover.png');
  expect(app.texts('writes').join('')).toBe('');
});

test('checking is independent of activation and only a confirmed checkpoint touches the index', async () => {
  const app = await start();
  await app.waitFor('git-checkpoint');
  expect(app.shows('git-message')).toBe(false);
  await app.press('role:button[取消勾选]');
  expect(app.enabled('git-checkpoint')).toBe(false);
  await app.press('git-refresh');
  await app.waitFor('role:button[勾选]');
  expect(app.texts('event').join('')).toBe('');
  expect(app.texts('writes').join('')).toBe('');
  await app.press('role:button[勾选]');
  await app.press('git-checkpoint');
  expect(app.enabled('git-commit')).toBe(false);
  await app.type('git-message', 'release');
  expect(app.enabled('git-commit')).toBe(true);
  expect(app.texts('writes').join('')).toBe('');
  await app.press('text:提交');
  await app.waitFor('text:git_commit:release');
  expect(app.texts('writes')).toEqual(['git_unstage_all|git_stage:cover.png|git_commit']);
  await app.waitUntil(() => !app.shows('git-message'));
});

test('new paths start checked but a previously unchecked path stays out of the next commit', async () => {
  const app = await start();
  await app.press('role:button[取消勾选]');
  await app.press('Paths');
  await app.waitFor('id:tree-row:.config/a.md');
  await app.press('git-checkpoint');
  await app.type('git-message', 'next');
  await app.press('git-commit');
  await app.waitFor('text:git_commit:next');
  expect(app.texts('writes')).toEqual(['git_unstage_all|git_stage:.config/a.md,deleted.md,missing.md,new/|git_commit']);
});

test('history file opens image diff and the branch manager reads local branches', async () => {
  const app = await start();
  expect(app.shows('git-changes')).toBe(true);
  await app.waitFor('git-commit-abc123');
  await app.press('git-commit-abc123');
  await app.press('git-diff-cover.png');
  await app.waitFor('text:ImageDiff:cover.png');
  await app.press('git-more');
  await app.press('git-branches');
  await app.waitFor('●  trunk  abc123');
});

test('rebase waits until conflicts are staged; abort clears the banner', async () => {
  const app = await start();
  await app.press('Conflict');
  await app.waitFor('git-operation');
  expect(app.enabled('git-continue')).toBe(false);
  expect(app.enabled('git-checkpoint')).toBe(false);
  await app.press('git-abort');
  await app.waitFor('git_abort_operation');
  expect(app.shows('git-operation')).toBe(false);
});

test('uninitialized project requires a local identity', async () => {
  const app = await start();
  await app.press('Uninitialized');
  expect(app.enabled('git-save-identity')).toBe(false);
  await app.type('git-name', 'Sandy');
  await app.type('git-email', 'author@example.org');
  await app.press('git-save-identity');
  await app.waitFor('git_initialize');
  expect(app.shows('git-checkpoint')).toBe(true);
});

test('a resolved conflict may be staged individually before continuing the rebase', async () => {
  const app = await start();
  await app.press('Conflict');
  await app.press('cover.png');
  await app.press('git-toggle-stage');
  expect(app.enabled('git-continue')).toBe(true);
  await app.press('git-continue');
  await app.waitFor('git_rebase_continue');
  expect(app.shows('git-operation')).toBe(false);
});

test('tags, stashes and remotes come from separate command projections', async () => {
  const app = await start();
  await app.press('git-more');
  await app.press('git-tags');
  await app.waitFor('release-1  abc123');
  await app.keyboard.press('escape');
  await app.press('git-stashes');
  await app.waitFor('0  local draft');
  await app.keyboard.press('escape');
  await app.press('git-remotes');
  await app.waitFor('origin');
  await app.press('Fetch');
  await app.waitFor('up to date');
});

test('identity reads and saves repository-local configuration', async () => {
  const app = await start();
  await app.press('git-more');
  await app.press('git-identity');
  expect(app.value('git-name')).toBe('Sam');
  expect(app.value('git-email')).toBe('sam@example.org');
  await app.press('git-save-identity');
  await app.waitFor('git_write_config');
});

test('a collapsed untracked directory stays one actionable leaf, with no blank child', () => {
  const tree = changeTree([{
    path: '.opencard/', indexModified: false, indexNew: false, indexDeleted: false,
    worktreeModified: false, worktreeDeleted: false, worktreeNew: true, ignored: false, conflicted: false,
  }]);
  expect(tree.data.rootKeys).toEqual(['.opencard/']);
  expect(tree.leaves.get('.opencard/')?.path).toBe('.opencard/');
  expect(tree.data.items.get('.opencard/')?.label).toBe('.opencard');
  expect(tree.data.items.size).toBe(1);
});

test('one row per path; only dot folders group, duplicate basenames get their shortest unique suffix', () => {
  const paths = ['nested/a', '.gitignore', 'x/.assets/icons/1.svg', 'y/.assets/2.svg', 'x/sub/a', 'y/sub/a', 'other/deep/b'];
  const tree = changeTree(paths.map(path => ({
    path, indexModified: true, indexNew: false, indexDeleted: false,
    worktreeModified: true, worktreeDeleted: false, worktreeNew: false, ignored: false, conflicted: false,
  })));
  expect(tree.data.rootKeys).toEqual(['nested/a', '.gitignore', 'folder:.assets', 'x/sub/a', 'y/sub/a', 'other/deep/b']);
  expect(tree.pathsUnder('folder:.assets')).toEqual(['x/.assets/icons/1.svg', 'y/.assets/2.svg']);
  expect(paths.map(path => tree.data.items.get(path)?.label))
    .toEqual(['nested/a', '.gitignore', '1.svg', '2.svg', 'x/sub/a', 'y/sub/a', 'b']);
});

test('merge lanes rejoin at the common parent', () => {
  const graph = timeline([row('A', 'B', 'C'), row('B', 'D'), row('C', 'D'), row('D')]);
  expect(graph.map(item => item.lane)).toEqual([0, 0, 1, 0]);
  expect(graph[2]?.parents).toEqual([0]);
  expect(graph[3]?.pass).toEqual([]);
});

test('revision routing and snapshot release on partial failure', async () => {
  expect(['a.ocdocument', 'b.TTC', 'c.otf', 'd.ttf', 'e.svg', 'f.ts'].map(diffEditor))
    .toEqual(['CardDiff', 'FontDiffView', 'FontDiffView', 'FontDiffView', 'ImageDiff', 'OcDiffEditor']);
  const released: string[] = [];
  const invoke = (async (command: string, req: { revision?: string; rootPath: string }) => {
    if (command === 'git_release_revision_snapshot') { released.push(req.rootPath); return; }
    if (req.revision === 'bad') throw new Error('unavailable');
    return { revision: req.revision, rootPath: 'tmp/parent' };
  }) as GitInvoke;
  let failed = false;
  try {
    await openRevisionDiff({ invoke } as GitWorkbenchPorts, row('bad', 'parent'),
      { path: 'font.otf', status: 'modified' });
  } catch (cause) {
    failed = cause instanceof Error && cause.message === 'unavailable';
  }
  expect(failed).toBe(true);
  expect(released).toEqual(['tmp/parent']);
});

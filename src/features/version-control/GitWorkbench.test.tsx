import { expect, open, test } from 'nsh/test';
import { changeTree, timeline } from './gitModel';
import type { CommitSummary, GitInvoke, GitWorkbenchPorts } from './gitPorts';
import { diffEditor, openRevisionDiff } from './revisionDiff';

const start = () => open('./GitTestApp.tsx', { platform: 'windows', width: 880, height: 680 });
const row = (id: string, ...parentIds: string[]): CommitSummary => ({
  id, parentIds, shortId: id, changedFiles: [], summary: id, message: id, authorName: 'A', authorEmail: '', authoredAtSeconds: 0,
});

test('stage, unstage and commit use the index; a draft alone cannot submit', async () => {
  const app = await start();
  await app.waitFor('git-checkpoint');
  expect(app.shows('git-message')).toBe(false);
  await app.press('git-checkpoint');
  await app.type('git-message', 'release');
  expect(app.enabled('git-commit')).toBe(false);
  await app.press('git-stage-all');
  expect(app.enabled('git-commit')).toBe(true);
  await app.press('git-unstage-all');
  expect(app.enabled('git-commit')).toBe(false);
  await app.press('git-stage-all');
  await app.press('git-commit');
  await app.waitFor('text:git_commit:release');
  await app.waitUntil(() => !app.shows('git-message'));
});

test('amend can reuse the last message, with no staged changes', async () => {
  const app = await start();
  await app.press('git-checkpoint');
  await app.press('git-amend');
  await app.press('git-commit');
  await app.waitFor('text:git_amend:');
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
  await app.press('git-checkpoint');
  expect(app.enabled('git-stage-all')).toBe(false);
  await app.keyboard.press('escape');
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
  expect(tree.data.children.get('untracked')).toEqual(['untracked/.opencard']);
  expect(tree.leaves.get('untracked/.opencard')?.path).toBe('.opencard/');
  expect(tree.data.items.get('untracked/.opencard')?.badge?.text).toBe('U');
  expect(tree.data.items.get('untracked/.opencard')?.label).toBe('.opencard/');
  expect(tree.data.items.size).toBe(2);
});

test('partial staging is shown in two groups, and merge lanes rejoin at the common parent', () => {
  const tree = changeTree([{
    path: 'nested/a', indexModified: true, indexNew: false, indexDeleted: false,
    worktreeModified: true, worktreeDeleted: false, worktreeNew: false, ignored: false, conflicted: false,
  }]);
  expect(tree.data.rootKeys).toEqual(['staged', 'unstaged']);
  expect(tree.data.children.get('unstaged/nested')).toEqual(['unstaged/nested/a']);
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

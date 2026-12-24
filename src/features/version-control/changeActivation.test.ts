import { expect, test } from 'nsh/test';
import type { GitDiffSession, GitInvoke, GitWorkbenchPorts } from './gitPorts';
import { openLocalDiff } from './revisionDiff';

function fixture(path = 'nested/a.md') {
  const events: string[] = [];
  let active = true;
  let history: 'none' | 'error' | 'found' = 'found';
  let invalidate = '';
  let comparison: GitDiffSession | undefined;
  const invoke = (async (command: string, request: { path?: string; limit?: number; revision?: string; rootPath?: string }) => {
    if (invalidate === command) active = false;
    switch (command) {
      case 'git_file_history':
        events.push('history:' + request.path + ':' + request.limit);
        if (history === 'error') throw new Error('history unavailable');
        return history === 'none' ? [] : [{ id: 'commit-A' }];
      case 'git_read_file_at_revision':
        events.push('read:' + request.path + ':' + request.revision);
        return { content: 'committed text', binary: false };
      case 'git_materialize_revision':
        events.push('snapshot:' + request.revision);
        return { revision: request.revision, rootPath: 'leased' };
      case 'git_release_revision_snapshot':
        events.push('release:' + request.rootPath);
        return;
      default: throw new Error('Unexpected command ' + command);
    }
  }) as GitInvoke;
  const ports = {
    invoke,
    async openEditor(file: string) {
      events.push('open:' + file);
      return {
        isCurrent: () => active,
        compare(diff: GitDiffSession) { comparison = diff; events.push('compare:' + diff.path); },
      };
    },
  } satisfies Pick<GitWorkbenchPorts, 'invoke' | 'openEditor'>;
  return {
    events, comparison: () => comparison,
    run: () => openLocalDiff(ports, path),
    staleAt(command: string) { invalidate = command; },
    history(value: typeof history) { history = value; },
  };
}

test('change activation opens the editor then compares the latest path revision to disk, not HEAD or index', async () => {
  const f = fixture();
  await f.run();
  expect(f.events).toEqual(['open:nested/a.md', 'history:nested/a.md:1', 'read:nested/a.md:commit-A', 'compare:nested/a.md']);
  expect(f.comparison()?.left).toEqual({ kind: 'text', revision: 'commit-A', content: 'committed text' });
  expect(f.comparison()?.right).toEqual({ kind: 'worktree' });
});

test('missing or unreadable path history keeps the ordinary editor', async () => {
  for (const result of ['none', 'error'] as const) {
    const f = fixture();
    f.history(result);
    await f.run();
    expect(f.events).toEqual(['open:nested/a.md', 'history:nested/a.md:1']);
  }
});

test('late file history never starts a comparison; a late snapshot is returned to its owner exactly once', async () => {
  const f = fixture();
  f.staleAt('git_file_history');
  await f.run();
  expect(f.events).toEqual(['open:nested/a.md', 'history:nested/a.md:1']);
  const image = fixture('cover.png');
  image.staleAt('git_materialize_revision');
  await image.run();
  expect(image.events).toEqual(['open:cover.png', 'history:cover.png:1', 'snapshot:commit-A', 'release:leased']);
});

test('a mounted comparison owns its snapshot until exit or close', async () => {
  const f = fixture('cover.png');
  await f.run();
  expect(f.events).toEqual(['open:cover.png', 'history:cover.png:1', 'snapshot:commit-A', 'compare:cover.png']);
  await f.comparison()!.close();
  await f.comparison()!.close();
  expect(f.events.filter(event => event === 'release:leased')).toEqual(['release:leased']);
});

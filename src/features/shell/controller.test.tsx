import { expect, test } from 'nsh/test';
import type { EditorTab } from '../app-state';
import { createShellController } from './controller';
import { projectFiles } from './Explorer';

function makeTab(id: string): EditorTab {
  return { id, editorId: 'monaco', path: id + '.md', title: id };
}

test('file selection replaces only the previous preview; activation during open keeps the same session', async () => {
  const opened: string[] = [];
  const released: string[] = [];
  const shell = createShellController({ bridge: { workspace: {
    async openFile(path) {
      if (!path) return;
      opened.push(path);
      return makeTab(path.split('.')[0]!);
    },
    release: ids => { released.push(...ids); },
  } } });
  shell.acceptProject({ path: 'D:/cards' });
  await shell.openFile('fixed.md');
  await shell.openPreviewFile('first.md');
  shell.activateTab('fixed', 0);
  const preview = shell.openPreviewFile('second.md');
  const activate = shell.openFile('D:/cards/second.md');
  await Promise.all([preview, activate]);
  expect(opened).toEqual(['fixed.md', 'first.md', 'second.md']);
  expect(released).toEqual(['first']);
  expect(shell.current()?.id).toBe('second');
  expect(shell.current()?.pinned).toBe(false);
  expect(shell.store.workspace().previewId).toBe(undefined);
  await shell.openPreviewFile('third.md');
  expect(shell.allTabs().map(tab => tab.id)).toEqual(['fixed', 'second', 'third']);
  await shell.closeTab('fixed', 0);
  expect(shell.current()?.id).toBe('third');
  await shell.closeTab('third', 0);
  expect(shell.store.workspace().previewId).toBe(undefined);
  expect(shell.current()?.id).toBe('second');
  expect(released).toEqual(['first', 'fixed', 'third']);
  // Selecting an existing clean file in the tree is a fresh preview request, unlike list activation.
  await shell.openPreviewFile('second.md');
  expect(shell.store.workspace().previewId).toBe('second');
  expect(shell.allTabs()).toHaveLength(1);
  shell.dispose();
});

test('a dirty preview survives a slow switch, reselection, cancelled close and failed save', async () => {
  const released: string[] = [];
  let dirty = false;
  const shell = createShellController({ bridge: { workspace: {
    openFile: async path => makeTab(path!.split('.')[0]!),
    session: id => ({ rev: '7', dirty: id === 'a' && dirty }),
    editorCommand: action => action === 'discard',
    release: ids => { released.push(...ids); },
  } } });
  shell.acceptProject({ path: 'D:/cards' });
  await shell.openPreviewFile('a.md');
  const switching = shell.openPreviewFile('b.md');
  dirty = true;
  await switching;
  expect(shell.allTabs().map(tab => tab.id)).toEqual(['a', 'b']);
  await shell.openPreviewFile('a.md');
  expect(shell.current()?.id).toBe('a');
  expect(shell.store.workspace().previewId).toBe('b');
  await shell.openPreviewFile('c.md');
  expect(released).toEqual(['b']);
  for (const choice of [undefined, 'save', 'discard'] as const) {
    const closing = shell.closeTab('a', 0);
    expect(shell.review()?.tabs.map(t => t.id)).toEqual(['a']);
    shell.review()?.decide(choice && new Map([['a', choice]]));
    await closing;
    expect(shell.current()?.id).toBe('c');
    expect(released).toEqual(choice === 'discard' ? ['b', 'a'] : ['b']);
  }
  shell.dispose();
});

test('save promotes an edited preview even when the session becomes clean again', async () => {
  let dirty = false;
  const shell = createShellController({ bridge: { workspace: {
    openFile: path => makeTab(path!),
    session: () => ({ rev: '3', dirty }),
    editorCommand: () => { dirty = false; return true; },
  } } });
  shell.acceptProject({ path: 'D:/cards' });
  await shell.openPreviewFile('a');
  dirty = true;
  expect(await shell.editor('save')).toBe(true);
  expect(shell.store.workspace().previewId).toBe(undefined);
  await shell.openPreviewFile('b');
  await shell.openPreviewFile('c');
  expect(shell.allTabs().map(t => t.id)).toEqual(['a', 'c']);
  shell.dispose();
});

test('missing files and late preview results do not evict the previous editor or steal selection', async () => {
  const released: string[] = [];
  const shell = createShellController({ bridge: { workspace: {
    async openFile(path) {
      if (path === 'missing') throw new Error('missing');
      return path ? makeTab(path) : undefined;
    },
    release: ids => { released.push(...ids); },
  } } });
  shell.acceptProject({ path: 'D:/cards' });
  await shell.openFile('a');
  await shell.openPreviewFile('b');
  await shell.openPreviewFile('missing');
  expect(shell.error()).toBe('missing');
  expect(shell.current()?.id).toBe('b');
  const pending = shell.openPreviewFile('c');
  shell.activateTab('a', 0);
  await pending;
  expect(shell.current()?.id).toBe('a');
  expect(shell.store.workspace().previewId).toBe('b');
  expect(released).toEqual([]);
  shell.dispose();
});

test('closing a split leaves the session live; only its last view requests save and release', async () => {
  const actions: string[] = [];
  const shell = createShellController({ bridge: { workspace: {
    session: () => ({ dirty: true, rev: '17' }),
    editorCommand: (action, tab, rev) => { actions.push([action, tab.id, rev].join(':')); return true; },
    release: ids => { actions.push('release:' + ids.join(',')); },
  } } });
  shell.acceptProject({ path: 'D:/cards' });
  shell.store.tabs({ kind: 'open', tab: makeTab('a') });
  shell.command('split');
  await shell.closeTab('a', 0);
  expect(actions).toEqual([]);
  const close = shell.closeTab('a', 0);
  expect(shell.review()?.tabs.map(tab => tab.id)).toEqual(['a']);
  shell.review()?.decide(new Map([['a', 'save']]));
  await close;
  expect(actions).toEqual(['save:a:17', 'release:a']);
  expect(shell.current()).toBe(undefined);
  shell.dispose();
});

test('failed save cancels project switch before discarding other editors', async () => {
  const actions: string[] = [];
  const shell = createShellController({ bridge: {
    openProject: path => { actions.push('opened'); return { path }; },
    workspace: {
      session: () => ({ dirty: true, rev: '1' }),
      editorCommand: action => { actions.push(action); return false; },
    },
  } });
  shell.acceptProject({ path: 'D:/before' });
  for (const id of ['a', 'b']) shell.store.tabs({ kind: 'open', tab: makeTab(id) });
  const result = shell.openProject('D:/after');
  shell.review()?.decide(new Map([['a', 'discard'], ['b', 'save']]));
  await result;
  expect(actions).toEqual(['save']);
  expect(shell.store.project()).toBe('D:/before');
  expect(shell.notifications.active().length).toBe(1);
  shell.dispose();
});

test('file drop is queued during another host request and preserves standalone file tabs', async () => {
  const actions: string[] = [];
  let finish: () => void = () => {};
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const shell = createShellController({ bridge: {
    openExternal: async paths => {
      const id = paths[0]!;
      actions.push('start:' + id);
      await gate;
      actions.push('end:' + id);
      return { tabs: [makeTab(id)] };
    },
  } });
  const a = shell.external(['one']);
  const b = shell.external(['two']);
  finish();
  await Promise.all([a, b]);
  expect(actions).toEqual(['start:one', 'end:one', 'start:two', 'end:two']);
  expect(shell.allTabs().map(tab => tab.id)).toEqual(['one', 'two']);
  expect(shell.store.state().projects.recent).toEqual([]);
  shell.dispose();
});

test('explorer adds Git badges to a projection, preserves the source and prunes hidden roots', () => {
  const source = {
    rootKeys: ['a', 'hidden'], children: new Map<string, string[]>(),
    items: new Map([['a', { label: 'A', tail: 'old' }], ['hidden', { label: '.git', tail: '' }]]),
  };
  const tree = projectFiles(source, new Map([['a', 'M']]), true, true);
  expect(tree.rootKeys).toEqual(['a']);
  expect(tree.items.get('a')?.tail).toEqual(['old', 'M']);
  expect(source.items.get('a')?.tail).toBe('old');
});

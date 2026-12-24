import { expect, test } from 'nsh/test';
import type { EditorTab } from '../app-state';
import { createShellController } from './controller';
import { projectFiles } from './Explorer';

function makeTab(id: string): EditorTab {
  return { id, editorId: 'monaco', path: id + '.md', title: id };
}

test('blank cards use available editor names, not tree creation, and survive project switches but not persisted state', async () => {
  let persisted = '';
  let files = 0;
  let count = 0;
  const shell = createShellController({ bridge: {
    persistence: { load: async () => ({}), save: async snapshot => { persisted = JSON.stringify(snapshot); } },
    workspace: {
      newDocument: title => ({ id: 'draft-' + ++count, path: '', title, editorId: 'card-designer' }),
      fileAction() { files++; },
      session: id => ({ rev: '1', dirty: id === 'draft-1' }),
    },
  } });
  await shell.store.initialize();
  shell.command('new-open-card');
  expect(shell.route()).toBe('workbench');
  expect(shell.current()?.title).toBe('UNTITLED.ocdocument');
  await shell.openProject('D:/cards');
  expect(shell.current()?.id).toBe('draft-1');
  shell.store.tabs({ kind: 'open', tab: { ...makeTab('existing'), title: 'untitled-2.ocdocument' } });
  shell.command('new-open-card');
  expect(shell.current()?.title).toBe('UNTITLED-3.ocdocument');
  expect(shell.store.workspace().previewId).toBe(undefined);
  expect(files).toBe(0);
  await shell.store.flush();
  expect(persisted.includes('draft-')).toBe(false);
  expect(persisted.includes('existing')).toBe(true);
  await shell.closeProject();
  expect(shell.review()).toBe(null);
  expect(shell.allTabs().map(t => t.id)).toEqual(['draft-1', 'draft-2']);
  await shell.openProject('D:/cards');
  expect(shell.allTabs().map(t => t.id)).toEqual(['existing', 'draft-1', 'draft-2']);
  await shell.fileAction('new-open-card', 'D:/cards');
  expect(files).toBe(1);
  let closed = false;
  const close = shell.requestClose(() => { closed = true; });
  expect(shell.review()?.tabs.length).toBe(2);
  shell.review()?.decide();
  await close;
  expect(closed).toBe(false);
  shell.dispose();
});

test('cancelled draft stays untitled, first save binds both panes and subsequent saves use the same session', async () => {
  let cancel = true;
  let saves = 0;
  const shell = createShellController({ bridge: { workspace: {
    newDocument: title => ({ id: 'd', path: '', title, editorId: 'card-designer' }),
    saveCardAs: tab => cancel ? undefined : { ...tab, title: 'A.ocdocument', path: 'cards/A.ocdocument' },
    editorCommand: () => { saves++; return true; },
  } } });
  shell.acceptProject({ path: 'D:/project' });
  shell.command('new-open-card');
  shell.command('split');
  expect(await shell.editor('save')).toBe(false);
  expect(shell.current()?.path).toBe('');
  cancel = false;
  expect(await shell.editor('save')).toBe(true);
  expect(shell.store.workspace().panes.map(p => p.tabs[0]?.path)).toEqual(['cards/A.ocdocument', 'cards/A.ocdocument']);
  await shell.openFile('D:/project/cards/A.ocdocument');
  expect(shell.allTabs()).toHaveLength(1);
  expect(await shell.editor('save')).toBe(true);
  expect(saves).toBe(1);
  await shell.closeProject();
  expect(shell.allTabs()).toHaveLength(0);
  shell.dispose();
});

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

test('project switch closes the approved old workspace before activating the destination', async () => {
  const actions: string[] = [];
  const shell = createShellController({ bridge: {
    closeProject: () => { actions.push('close:' + shell.store.project()); },
    openProject: path => {
      actions.push('open:' + shell.store.project() + ':' + path);
      throw new Error('activation failed');
    },
    workspace: {
      session: () => ({ dirty: true, rev: '1' }),
      editorCommand: action => { actions.push(action); return action === 'discard'; },
    },
  } });
  shell.acceptProject({ path: 'D:/before' });
  shell.store.tabs({ kind: 'open', tab: makeTab('dirty') });
  const switching = shell.openProject('D:/after');
  shell.review()?.decide(new Map([['dirty', 'discard']]));
  expect(await switching).toBe(false);
  expect(actions).toEqual(['discard', 'close:D:/before', 'open::D:/after']);
  expect(shell.store.project()).toBe('');
  expect(shell.route()).toBe('workbench');
  shell.dispose();
});

test('cancelled or rejected project selection never opens the dirty-session review', async () => {
  const shell = createShellController({ bridge: {
    chooseFolder: () => undefined,
    canOpenProject: () => false,
    workspace: { session: () => ({ dirty: true, rev: '1' }) },
  } });
  shell.acceptProject({ path: 'D:/before' });
  shell.store.tabs({ kind: 'open', tab: makeTab('dirty') });
  await shell.openProject();
  expect(shell.review()).toBe(null);
  expect(shell.store.project()).toBe('D:/before');
  await shell.openProject('D:/missing');
  expect(shell.review()).toBe(null);
  expect(shell.store.project()).toBe('D:/before');
  shell.dispose();
});

test('failed save cancels new-project close and keeps the active project', async () => {
  let closes = 0;
  const shell = createShellController({ bridge: {
    closeProject: () => { closes++; },
    workspace: {
      session: () => ({ dirty: true, rev: '1' }),
      editorCommand: action => action === 'discard',
    },
  } });
  shell.acceptProject({ path: 'D:/before' });
  shell.store.tabs({ kind: 'open', tab: makeTab('dirty') });
  const closing = shell.closeProject('create-project');
  shell.review()?.decide(new Map([['dirty', 'save']]));
  await closing;
  expect(closes).toBe(0);
  expect(shell.store.project()).toBe('D:/before');
  expect(shell.route()).toBe('workbench');
  expect(shell.notifications.active().length).toBe(1);
  shell.dispose();
});

test('queued moves and late copy results do not follow a replacement project at the same path', async () => {
  const moved: string[] = [];
  let finish = () => {};
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const shell = createShellController({ bridge: { workspace: {
    moveEntry(from) { moved.push(from); },
    async importFiles() {
      await gate;
      return { added: ['D:/cards/a.txt'], failed: [], skipped: [] };
    },
  } } });
  const project = { path: 'D:/cards' };
  shell.acceptProject(project);
  const pending = shell.importFiles(['D:/outside/a.txt'], project.path);
  const queued = shell.moveEntries([{ from: 'D:/cards/b.txt', to: 'D:/cards/archive/b.txt' }]);
  shell.acceptProject(project);
  finish();
  await Promise.all([pending, queued]);
  expect(moved).toEqual([]);
  expect(shell.notifications.notices()).toEqual([]);
  shell.dispose();
});

test('external drops report copied and failed separately, all-skipped and invalid destination as warnings', async () => {
  const shell = createShellController({ bridge: { workspace: {
    importFiles(uris, directory) {
      if (!directory) return;
      if (!uris.length) return { added: [], failed: [], skipped: ['invalid'] };
      return { added: ['a'], failed: [{ path: 'b', message: 'missing' }], skipped: ['c'] };
    },
  } } });
  shell.acceptProject({ path: 'D:/cards' });
  await shell.importFiles(['a', 'b', 'c'], 'D:/cards');
  await shell.importFiles([], 'D:/cards');
  await shell.importFiles(['a'], '');
  expect(shell.notifications.notices().map(n => n.severity)).toEqual(['success', 'warning', 'warning', 'warning']);
  expect(new Set(shell.notifications.notices().map(n => n.message)).size).toBe(4);
  expect(shell.error()).toBe('');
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

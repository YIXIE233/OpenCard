import { expect, test } from 'nsh/test';
import type { EditorTab } from '../app-state';
import { createShellController } from './controller';
import { projectFiles } from './Explorer';

function makeTab(id: string): EditorTab {
  return { id, editorId: 'monaco', path: id + '.md', title: id };
}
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

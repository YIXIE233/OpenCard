import { expect, test } from 'nsh/test';
import type { EditorTab } from '../app-state';
import { createShellController } from './controller';

function makeTab(id: string): EditorTab {
  return { id, editorId: 'monaco', path: id + '.md', title: id };
}

test('trash reviews affected sessions once, skips nested selections and closes both panes only after success', async () => {
  const actions: string[] = [];
  let allowSave = false;
  let refuseTrash = false;
  const shell = createShellController({ bridge: { workspace: {
    session: id => ({ dirty: id !== 'notes', rev: '1' }),
    editorCommand(action, tab) { actions.push(action + ':' + tab.id); return action !== 'save' || allowSave; },
    fileAction(action, path) {
      actions.push(action + ':' + path);
      if (refuseTrash) throw new Error('trash failed');
    },
    release: ids => { actions.push('release:' + ids.join(',')); },
  } } });
  shell.acceptProject({ path: 'D:/p' });
  for (const id of ['cards/a', 'cards2/b', 'notes']) shell.store.tabs({ kind: 'open', tab: makeTab(id) });
  shell.store.tabs({ kind: 'split', id: 'cards/a', direction: 'horizontal' });
  shell.store.updateWorkspace(ws => ({ ...ws, expandedDirectories: ['cards', 'cards/sub', 'cards2'] }));
  const trash = () => shell.trashEntries(['D:/p/cards/a.md', 'D:/p/cards', 'D:/p/notes.md']);
  const cancel = trash();
  expect(shell.review()?.tabs.map(t => t.id)).toEqual(['cards/a']);
  shell.review()?.decide();
  await cancel;
  expect(actions).toEqual([]);
  const failedSave = trash();
  shell.review()?.decide(new Map([['cards/a', 'save']]));
  await failedSave;
  expect(actions.splice(0)).toEqual(['save:cards/a']);
  refuseTrash = true;
  const failedTrash = trash();
  shell.review()?.decide(new Map([['cards/a', 'discard']]));
  await failedTrash;
  expect(actions).toContain('trash:D:/p/cards');
  expect(actions.some(action => action.startsWith('release:'))).toBe(false);
  expect(shell.store.workspace().panes.length).toBe(2);
  expect(shell.allTabs().length).toBe(3);
  actions.length = 0;
  refuseTrash = false;
  allowSave = true;
  const saved = trash();
  shell.review()?.decide(new Map([['cards/a', 'save']]));
  await saved;
  expect(actions).toEqual(['save:cards/a', 'trash:D:/p/cards', 'release:cards/a', 'trash:D:/p/notes.md', 'release:notes']);
  expect(shell.store.workspace().panes.length).toBe(1);
  expect(shell.allTabs().map(tab => tab.id)).toEqual(['cards2/b']);
  expect(shell.store.workspace().expandedDirectories).toEqual(['cards2']);
  shell.dispose();
});

test('trash rejects an invalid batch before writing and never retires the failed or unprocessed paths', async () => {
  const touched: string[] = [];
  const shell = createShellController({ bridge: { workspace: {
    fileAction(_, path) {
      touched.push(path);
      if (path === 'D:/p/b.md') throw new Error('not writable');
    },
    release: ids => { touched.push('release:' + ids.join(',')); },
  } } });
  shell.acceptProject({ path: 'D:/p' });
  for (const id of ['a', 'b', 'c']) shell.store.tabs({ kind: 'open', tab: makeTab(id) });
  await shell.trashEntries(['D:/p/a.md', 'D:/p/.opencard/project.json']);
  expect(touched).toEqual([]);
  await shell.trashEntries(['D:/p/a.md', 'D:/p/b.md', 'D:/p/c.md']);
  expect(touched).toEqual(['D:/p/a.md', 'release:a', 'D:/p/b.md']);
  expect(shell.allTabs().map(t => t.id)).toEqual(['b', 'c']);
  shell.dispose();
});

test('a pending single-file trash review cannot save into a replacement project', async () => {
  const actions: string[] = [];
  const shell = createShellController({ bridge: { workspace: {
    session: () => ({ rev: '1', dirty: true }),
    editorCommand(action) { actions.push(action); return true; },
    fileAction(action) { actions.push(action); },
  } } });
  shell.acceptProject({ path: 'D:/p' });
  shell.store.tabs({ kind: 'open', tab: makeTab('a') });
  const pending = shell.fileAction('trash', 'D:/p/a.md');
  expect(shell.review()?.tabs.length).toBe(1);
  shell.acceptProject({ path: 'D:/p' });
  shell.review()?.decide(new Map([['a', 'save']]));
  await pending;
  expect(actions).toEqual([]);
  shell.dispose();
});

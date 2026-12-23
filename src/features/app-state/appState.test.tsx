import { expect, test } from 'nsh/test';
import { createAppStateStore, findProjectWorkspaceState, normalizeAppState } from './index';
import type { AppState, EditorTab } from './index';

function tab(id: string): EditorTab {
  return { id, title: id, path: id + '.ocdocument', editorId: 'card-designer' };
}
test('legacy projects preserve normalized paths, custom builder and per-project sidebar settings', () => {
  const state = normalizeAppState({
    layout: { sidebarWidth: 0, sidebarCollapsed: true, docks: { bad: [], good: { extent: 280 } } },
    projects: {
      recent: [' C:\\Deck\\ ', 'c:/deck', 0, '/Art', '/art'],
      workspaces: {
        'C:\\Deck\\': {
          expandedDirectories: ['/Decks/', 'Art\\A/', ''],
          sidebar: { collapsedLists: ['a', 'a'], listWeights: { a: 2, b: -1 } },
          packageBuilder: { name: 'deck', imagePaths: ['A\\b', '/A/b', ''] },
        },
      },
    },
  });
  expect(state.projects.recent).toEqual(['C:/Deck', '/Art', '/art']);
  expect(state.layout.sidebarWidth).toBe(220);
  expect(Object.keys(state.layout.docks)).toEqual(['good']);
  const ws = findProjectWorkspaceState(state.projects.workspaces, 'c:/DECK');
  expect(ws?.expandedDirectories).toEqual(['Decks', 'Art/A']);
  expect(ws?.sidebar).toEqual({ collapsedLists: ['a'], listWeights: { a: 2 } });
  expect(ws?.packageBuilder?.imagePaths).toEqual(['A/b']);
});

test('pinned recents survive eviction, reopen and flush, forgetting removes remembered workspace', async () => {
  let saved: AppState | undefined;
  let loads = 0;
  const store = createAppStateStore({ load: async () => { ++loads; return {}; }, save: async s => { saved = s; } });
  await Promise.all([store.initialize(), store.initialize()]);
  store.openProject('D:\\Card', { pinned: true, cover: 'cover.png', lastOpened: 123 });
  store.tabs({ kind: 'open', tab: tab('deck') });
  for (let i = 0; i < 10; i++) store.rememberRecentProject('D:/' + i);
  await store.flush();
  expect(loads).toBe(1);
  expect(store.recent()).toHaveLength(8);
  expect(store.recent()[0]?.cover).toBe('cover.png');
  expect(store.recent()[0]?.lastOpened).toBe(123);
  const restored = createAppStateStore(undefined, saved);
  restored.openProject('d:/card/');
  expect(restored.activeTab()?.id).toBe('deck');
  expect(restored.recent()[0]?.pinned).toBe(true);
  restored.forgetRecentProject('D:/Card');
  expect(restored.recent()).toHaveLength(7);
  expect(restored.activeTab()).toBe(undefined);
});

test('tab split pins, reorders, closes others and collapses an empty pane without losing the other project', () => {
  const s = createAppStateStore();
  s.openProject('D:/one');
  for (const id of ['a', 'b', 'c']) s.tabs({ kind: 'open', tab: tab(id) });
  s.tabs({ kind: 'pin', id: 'a' });
  s.tabs({ kind: 'reorder', id: 'c', target: 'b' });
  expect(s.workspace().panes[0]?.tabs.map(t => t.id)).toEqual(['a', 'c', 'b']);
  s.tabs({ kind: 'closeOthers', id: 'b' });
  s.tabs({ kind: 'split', id: 'b', direction: 'vertical' });
  expect(s.workspace().panes).toHaveLength(2);
  s.tabs({ kind: 'close', id: 'b' });
  expect(s.workspace().activePane).toBe(0);
  expect(s.workspace().panes[0]?.tabs.map(t => t.id)).toEqual(['a', 'b']);
  s.openProject('D:/two');
  expect(s.activeTab()).toBe(undefined);
  s.openProject('d:/ONE');
  expect(s.activeTab()?.id).toBe('b');
  s.resizeSidebar(168);
  expect(s.state().layout.sidebarCollapsed).toBe(true);
  s.resizeSidebar(500);
  expect(s.state().layout.sidebarWidth).toBe(420);
});

test('early UI changes survive hydration and a failed save does not poison later writes', async () => {
  const order: number[] = [];
  const s = createAppStateStore({
    load: async () => ({ projects: { recent: ['D:/saved'] } }),
    async save(snapshot) {
      order.push(snapshot.layout.sidebarWidth);
      if (order.length === 1) throw new Error('offline');
    },
  });
  const ready = s.initialize();
  s.resizeSidebar(312);
  await ready;
  expect(s.recent()[0]?.path).toBe('D:/saved');
  let failed = false;
  try { await s.flush(); } catch { failed = true; }
  expect(failed).toBe(true);
  s.resizeSidebar(342);
  await s.flush();
  expect(order).toEqual([312, 342]);
  expect(s.error()).toBe(null);
});

test('pin and split keep a preview; only a temporary view is dropped when restoring the project', () => {
  const store = createAppStateStore();
  store.openProject('C:/Cards');
  store.tabs({ kind: 'open', tab: tab('pinned'), preview: true });
  store.tabs({ kind: 'pin', id: 'pinned' });
  expect(store.workspace().previewId).toBe(undefined);
  store.tabs({ kind: 'open', tab: tab('split'), preview: true });
  store.tabs({ kind: 'split', id: 'split', direction: 'vertical' });
  expect(store.workspace().previewId).toBe(undefined);
  store.tabs({ kind: 'open', tab: tab('temp'), preview: true });
  store.tabs({ kind: 'close', id: 'split' }, 0);
  expect(store.activeTab()?.id).toBe('temp');
  expect(store.workspace().previewId).toBe('temp');
  const restored = createAppStateStore(undefined, store.state());
  restored.openProject('c:/cards');
  expect(restored.workspace().previewId).toBe(undefined);
  expect(restored.workspace().panes.map(p => p.tabs.map(t => t.id))).toEqual([['pinned'], ['split']]);
  expect(restored.activeTab()?.id).toBe('split');
});

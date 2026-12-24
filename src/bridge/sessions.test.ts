import { expect, test } from 'nsh/test';
import { OpenCardNative } from 'opencard-native';
import { detachedCard, normalizeWorkspaceState } from '../features/app-state';
import { join, normalize, tabFor } from './nativeFiles';
import { sessions } from './sessions';

test('card tree: only Save writes the export flags; Undo and Save restore the exact source', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const home = normalize(JSON.parse(ws.desktop(true)).home);
    const root = join(home, 'project');
    const file = join(root, 'cards.ocdocument');
    const source = '{"type":"card-document","name":"Deck","extra":1e+02,\r\n'
      + ' "instances":[{"id":"a","name":"\\u0041"}, {"id":"b","name":"B"}],"dataTable":{"exportInstanceIds":["a"]}}\r\n';
    ws.fileAction('mkdir', root, '');
    ws.fileAction('create', file, source);
    await ws.activateProject(root);
    const docs = sessions(ws, () => root, home, () => 100);
    const tab = tabFor(root, 'cards.ocdocument');
    const doc = docs.get(tab);
    expect(doc.status().dirty).toBe(false);
    ws.designEdit(doc.id, doc.info()!.rev, JSON.stringify({ type: 'excludeFromExport', id: 'a', ids: ['a', 'b'], exclude: true }));
    doc.refresh();
    expect(doc.status().dirty).toBe(true);
    expect(ws.readFile(file)).toBe(source);
    expect(await doc.command('save')).toBe(true);
    const changed = source.replace(/"name":"(?:\\u0041|B)"\}/g, part => part.slice(0, -1) + ',"excludeFromExport":"true"}');
    expect(ws.readFile(file)).toBe(changed);
    await doc.command('undo');
    expect(doc.status().dirty).toBe(true);
    expect(ws.readFile(file)).toBe(changed);
    expect(await doc.command('save')).toBe(true);
    await docs.clear();
    expect(ws.readFile(file)).toBe(source);
  } finally {
    stream.close();
    ws.dispose();
    stream.dispose();
  }
});

test('successful native project activation forgets retired leases without closing them twice', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const home = normalize(JSON.parse(ws.desktop(true)).home);
    const firstRoot = join(home, 'first');
    const secondRoot = join(home, 'second');
    ws.fileAction('mkdir', firstRoot, '');
    ws.fileAction('create', join(firstRoot, 'a.md'), 'first');
    ws.fileAction('mkdir', secondRoot, '');
    ws.fileAction('create', join(secondRoot, 'b.md'), 'second');
    await ws.activateProject(firstRoot);
    let root = firstRoot;
    const docs = sessions(ws, () => root, home, () => 100);
    const first = tabFor(firstRoot, 'a.md');
    const oldLease = docs.get(first);
    let failed = false;
    try { await ws.activateProject(join(home, 'missing')); } catch { failed = true; }
    expect(failed).toBe(true);
    expect(docs.get(first)).toBe(oldLease);
    expect(oldLease.text()).toBe('first');
    await ws.activateProject(secondRoot);
    await docs.forgetClosedProjectSessions();
    expect(docs.session(first.id)).toBe(undefined);
    root = secondRoot;
    const second = tabFor(secondRoot, 'b.md');
    expect(docs.get(second).text()).toBe('second');
    await docs.clear();
  } finally {
    stream.close();
    ws.dispose();
    stream.dispose();
  }
});

test('rename: split editors retain draft, history, preview and save destination across file and folder moves', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const home = normalize(JSON.parse(ws.desktop(true)).home);
    const root = join(home, 'project');
    const file = (name: string) => join(root, name);
    ws.fileAction('mkdir', file('cards/notes'), '');
    ws.fileAction('create', file('cards/notes/a.md'), 'original');
    ws.fileAction('create', file('cards/notes/taken.md'), 'untouched');
    await ws.activateProject(root);
    const docs = sessions(ws, () => root, home, () => 100);
    const a = tabFor(root, 'cards/notes/a.md');
    const preview = tabFor(root, 'cards/notes/taken.md');
    const doc = docs.get(a);
    doc.update('unsaved');
    const state = normalizeWorkspaceState({
      expandedDirectories: ['cards', 'cards/notes', 'cards2'], activePane: 1, previewId: preview.id,
      panes: [{ tabs: [{ ...a, pinned: true }, preview], active: preview.id }, { tabs: [a], active: a.id }],
    });
    let failed = false;
    try { docs.renameEntry(state, a.path, 'taken.md'); } catch { failed = true; }
    expect(failed).toBe(true);
    expect(ws.readFile(file(preview.path))).toBe('untouched');
    expect(docs.get(a)).toBe(doc);
    expect(doc.absolute).toBe(file(a.path));
    const renamed = docs.renameEntry(state, a.path, 'b.md');
    const moved = docs.renameEntry(renamed, 'cards', 'deck');
    const next = tabFor(root, 'deck/notes/b.md');
    expect(moved.expandedDirectories).toEqual(['deck', 'deck/notes', 'cards2']);
    expect(moved.panes.map(p => p.active)).toEqual(['deck/notes/taken.md', next.id]);
    expect(moved.previewId).toBe('deck/notes/taken.md');
    expect(moved.panes[0]!.tabs[0]!.pinned).toBe(true);
    for (const pane of moved.panes) expect(docs.get(pane.tabs[0]!)).toBe(doc);
    expect(docs.session(a.id)).toBe(undefined);
    expect(docs.get(next)).toBe(doc);
    expect(doc.absolute).toBe(file(next.path));
    expect(doc.status().dirty).toBe(true);
    expect(ws.readFile(doc.absolute)).toBe('original');
    await doc.command('undo');
    expect(doc.status().dirty).toBe(false);
    await doc.command('redo');
    expect(await doc.command('save')).toBe(true);
    expect(ws.readFile(doc.absolute)).toBe('unsaved');
    expect(ws.fileKind(file('cards'))).toBe('');
    expect(ws.fileKind(file('deck/notes/a.md'))).toBe('');
    await docs.clear();
  } finally {
    stream.close();
    ws.dispose();
    stream.dispose();
  }
});

test('moveEntry retargets an open session without changing its draft owner', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const home = normalize(JSON.parse(ws.desktop(true)).home);
    const root = join(home, 'project');
    ws.fileAction('mkdir', join(root, 'cards'), '');
    ws.fileAction('mkdir', join(root, 'archive'), '');
    ws.fileAction('create-card', join(root, 'cards/a.ocdocument'), 'A.ocdocument');
    await ws.activateProject(root);
    const docs = sessions(ws, () => root, home, () => 100);
    const tab = tabFor(root, 'cards/a.ocdocument');
    const doc = docs.get(tab);
    doc.set(['name'], 'draft');
    const state = normalizeWorkspaceState({
      expandedDirectories: ['cards', 'cards2'], previewId: tab.id,
      panes: [{ tabs: [tab], active: tab.id }],
    });
    const original = ws.readFile(doc.absolute);
    const directory = docs.moveEntry(state, join(root, 'cards'), join(root, 'archive/cards'));
    expect(directory.expandedDirectories).toEqual(['archive/cards', 'cards2']);
    expect(directory.previewId).toBe('archive/cards/a.ocdocument');
    const moved = docs.moveEntry(directory, doc.absolute, join(root, 'a.ocdocument'));
    const next = moved.panes[0]!.tabs[0]!;
    expect(next.path).toBe('a.ocdocument');
    expect(moved.panes[0]!.active).toBe(next.id);
    expect(docs.get(next)).toBe(doc);
    expect(doc.status().dirty).toBe(true);
    expect(ws.readFile(join(root, next.path))).toBe(original);
    expect(await doc.command('save')).toBe(true);
    expect(JSON.parse(ws.readFile(join(root, next.path))).name).toBe('draft');
    expect(ws.fileKind(join(root, 'archive/cards/a.ocdocument'))).toBe('');
    expect(ws.fileKind(join(root, 'cards/a.ocdocument'))).toBe('');
    await docs.clear();
  } finally {
    stream.close();
    ws.dispose();
    stream.dispose();
  }
});

test('rename: a saved external draft follows its directory when that project opens', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const home = normalize(JSON.parse(ws.desktop(true)).home);
    let root = '';
    const docs = sessions(ws, () => root, home, () => 100);
    const project = join(home, 'B');
    ws.fileAction('mkdir', join(project, 'cards'), '');
    const draft = docs.newDocument('A.ocdocument');
    const saved = { ...tabFor(root, join(project, 'cards/A.ocdocument')), id: draft.id };
    docs.bindCard(draft, saved);
    const doc = docs.get(saved);
    doc.set(['name'], 'changed');
    await ws.activateProject(project);
    root = project;
    const state = normalizeWorkspaceState({ panes: [{ tabs: [saved], active: draft.id }] });
    const moved = docs.renameEntry(state, 'cards', 'deck');
    const tab = moved.panes[0]!.tabs[0]!;
    expect(detachedCard(tab)).toBe(true);
    expect(tab.id).toBe(draft.id);
    expect(docs.get(tab)).toBe(doc);
    expect(doc.absolute).toBe(join(project, 'deck/A.ocdocument'));
    expect(normalize(doc.info()!.path)).toBe(doc.absolute);
    expect(JSON.parse(ws.readFile(doc.absolute)).name).toBe('A');
    expect(doc.status().dirty).toBe(true);
    await docs.clear(true);
    ws.closeProject();
    root = '';
    expect(await doc.command('save')).toBe(true);
    expect(JSON.parse(ws.readFile(doc.absolute)).name).toBe('changed');
    expect(ws.fileKind(saved.path)).toBe('');
    await docs.clear();
  } finally {
    stream.close();
    ws.dispose();
    stream.dispose();
  }
});

test('rename: changing a card to a text file retires only its clean native writer', async () => {
  const stream = OpenCardNative.createEventStream();
  const ws = OpenCardNative.createWorkspace(stream);
  try {
    const home = normalize(JSON.parse(ws.desktop(true)).home);
    const root = join(home, 'project');
    ws.fileAction('mkdir', root, '');
    ws.fileAction('create-card', join(root, 'A.ocdocument'), 'A.ocdocument');
    await ws.activateProject(root);
    const docs = sessions(ws, () => root, home, () => 100);
    const tab = tabFor(root, 'A.ocdocument');
    const state = normalizeWorkspaceState({ panes: [{ tabs: [tab], active: tab.id }] });
    const card = docs.get(tab);
    const before = ws.readFile(card.absolute);
    card.set(['name'], 'unsaved');
    let failed = false;
    try { docs.renameEntry(state, tab.path, 'A.txt'); } catch { failed = true; }
    expect(failed).toBe(true);
    expect(docs.get(tab)).toBe(card);
    expect(card.status().dirty).toBe(true);
    expect(ws.readFile(card.absolute)).toBe(before);
    await card.command('undo');
    const moved = docs.renameEntry(state, tab.path, 'A.txt');
    const text = moved.panes[0]!.tabs[0]!;
    expect(text.editorId).toBe('monaco');
    expect(docs.get(text).text()).toBe(before);
    expect(docs.session(tab.id)).toBe(undefined);
    const restored = docs.renameEntry(moved, text.path, tab.path);
    const reopened = docs.get(restored.panes[0]!.tabs[0]!);
    expect(reopened.id).not.toBe(card.id);
    expect(reopened.field('name')).toBe('A');
    expect(ws.readFile(reopened.absolute)).toBe(before);
    await docs.clear();
  } finally {
    stream.close();
    ws.dispose();
    stream.dispose();
  }
});

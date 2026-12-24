import { signal } from 'nsh';
import { FileDialog } from 'nsh/desktop';
import type { OcWorkspaceSession } from 'opencard-native';
import type { EditorTab, WorkspaceState } from '../features/app-state';
import { detachedCard } from '../features/app-state';
import type { EditorCommand, SessionSummary } from '../features/shell/ports';
import { isValidEntryName, relativeWorkspacePath, resolveWorkspacePath } from '../features/workspace/workspacePaths';
import { dirname, join, tabFor } from './nativeFiles';
import type { GitDiffSession } from '../features/version-control/gitPorts';
import type { ImageViewState } from '../components/editors/ImageViewerModel';
import type { ViewportOptions } from '../features/card-designer/designerPorts';

interface Info extends SessionSummary {
  sessionId: string;
  path: string;
  sessionEpoch: number;
  undoLen: number;
  redoLen: number;
}

export function sessions(ws: OcWorkspaceSession, root: () => string, home: string, historyLimit: () => number,
  renameDraft?: (id: string, title: string) => void) {
  const active = new Map<string, ReturnType<typeof create>>();
  // The sidebar can subscribe before the lazy editor has registered its
  // document. Publish membership after mount, not during the editor render.
  const membership = signal(0);
  let queued = false;
  function membershipChanged() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; membership.update(n => n + 1); });
  }
  const diffs = new Map<string, GitDiffSession>();
  const path = (tab: EditorTab) => resolveWorkspacePath(root(), tab.path);
  function create(tab: EditorTab, initialDraft?: Info) {
    const native = ['card-designer', 'dictionary', 'ocstate-editor'].includes(tab.editorId);
    let absolute = path(tab);
    const initial: Info | undefined = initialDraft ?? (native ? JSON.parse(ws.openDocument(tab.path)) : undefined);
    const id = initial?.sessionId ?? '';
    const info = signal(initial);
    const version = signal(0);
    // A comparison borrows this editor. Never serialize the lease or replace its draft.
    const comparison = signal<GitDiffSession | undefined>(undefined);
    function setComparison(next?: GitDiffSession) {
      const previous = comparison();
      if (previous === next) return;
      comparison.set(next);
      return previous?.close();
    }
    const cursor = signal<{ line: number; column: number } | undefined>(undefined);
    const editable = ['monaco', 'project-config', 'font-registry', 'icon-registry', 'custom-block-registry', 'gitignore'];
    const iconFolder = tab.editorId === 'icon-registry' && ws.fileKind(absolute) === 'directory';
    const read = () => iconFolder ? ws.readIcons() :
      tab.editorId === 'gitignore' && ws.fileKind(absolute) !== 'file' ? '' : ws.readFile(absolute);
    const original = editable.includes(tab.editorId) ? read() : undefined;
    const draft = signal<string | undefined>(original);
    const baseline = signal<string | undefined>(original);
    const back: string[] = [];
    const forward: string[] = [];
    let sequence = 0;
    const refresh = () => {
      if (!id) return;
      info.set(JSON.parse(ws.documentInfo(id)));
      if (!tab.path && initialDraft) {
        const value = field('name', true);
        if (typeof value !== 'string') return;
        const name = value.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '');
        if (!name) return;
        const title = /\.ocdocument$/i.test(name) ? name : name + '.ocdocument';
        if (title !== tab.title) {
          tab = { ...tab, title };
          renameDraft?.(tab.id, title);
        }
      }
    };
    function text() {
      if (draft() === undefined) throw new Error('This editor does not own a text draft');
      return draft()!;
    }
    function update(value: string) {
      const old = text();
      if (old === value) return;
      back.push(old);
      const excess = back.length - historyLimit();
      if (excess > 0) back.splice(0, excess);
      forward.length = 0;
      draft.set(value);
      version.update(v => v + 1);
    }
    const status = (): SessionSummary => {
      const current = info();
      const editing = !comparison();
      return current ? { ...current, canUndo: editing && !!current.undoLen, canRedo: editing && !!current.redoLen } :
        { rev: String(version()), dirty: draft() !== baseline(), canUndo: editing && !!back.length,
          canRedo: editing && !!forward.length, ...cursor() };
    };
    const set = (segments: string[], value: unknown) => {
      const current = info()!;
      const op = value === undefined ? { kind: 'reset' } : { kind: 'setJson', value: JSON.stringify(value) };
      const ack = JSON.parse(ws.dispatchIntent(JSON.stringify({
        sessionId: id, sessionEpoch: current.sessionEpoch, baseRev: current.rev, clientSeq: ++sequence, segments, op,
      })));
      if (ack.status !== 'committed') throw new Error(ack.error?.message ?? ack.status);
      refresh();
    };
    async function command(action: EditorCommand) {
      if (action === 'discard') return true;
      if (action === 'undo' || action === 'redo') {
        const undo = action === 'undo';
        if (id) {
          if (undo) ws.undoDocument(id);
          else ws.redoDocument(id);
          refresh();
        } else {
          const next = (undo ? back : forward).pop();
          if (next === undefined) return false;
          (undo ? forward : back).push(text());
          draft.set(next);
          version.update(v => v + 1);
        }
        return true;
      }
      if (action === 'save-as') {
        const destination = await FileDialog.saveFile({ fileName: tab.title });
        if (!destination) return false;
        if (id) ws.saveCopy(id, destination);
        else if (draft() !== undefined) ws.fileAction('write', destination, text());
        else ws.fileAction('copy', destination, absolute);
        return true;
      }
      if (id) {
        await ws.saveDocument(id);
        refresh();
      } else if (status().dirty) {
        if (read() !== baseline()) throw new Error('File changed on disk. Use Save As to keep your edits.');
        if (iconFolder) ws.writeIcons(text());
        else ws.fileAction('write', absolute, text());
        baseline.set(text());
      }
      return !status().dirty;
    }
    function field(name: string, optional = false) {
      try { return JSON.parse(JSON.parse(ws.readField(id, JSON.stringify([name]))).valueJson); }
      catch (error) { if (!optional) throw error; }
    }
    // A tab outlives its mounted editor. View-only changes never touch the document or undo stack.
    const view: { image?: ImageViewState; previewBackground?: ViewportOptions['background'] } = {};
    return { id, get absolute() { return absolute; }, info, refresh, status, field, set, text, update, cursor, command, view,
      comparison, setComparison,
      detached: () => detachedCard(tab), bind: (saved: EditorTab) => { tab = saved; absolute = path(saved); refresh(); } };
  }
  function newDocument(title: string): EditorTab {
    const info: Info = JSON.parse(ws.createCardDraft(title));
    const tab: EditorTab = { id: info.path, path: '', title, editorId: 'card-designer' };
    active.set(tab.id, create(tab, info));
    membershipChanged();
    return tab;
  }
  function bindCard(tab: EditorTab, saved: EditorTab) {
    const doc = get(tab);
    if (tab.id !== saved.id && active.has(saved.id)) throw new Error('Destination already open');
    ws.saveCardAs(doc.id, saved.path);
    void doc.setComparison();
    active.delete(tab.id);
    active.set(saved.id, doc);
    membershipChanged();
    doc.bind(saved);
  }
  function renameEntry(state: WorkspaceState, from: string, name: string): WorkspaceState {
    if (!isValidEntryName(name)) throw new Error('Invalid entry name');
    const target = join(dirname(from), name);
    return moveEntry(state, from, target);
  }
  function moveEntry(state: WorkspaceState, from: string, target: string): WorkspaceState {
    const source = resolveWorkspacePath(root(), from);
    const destination = resolveWorkspacePath(root(), target);
    const fromRelative = relativeWorkspacePath(root(), source);
    const toRelative = relativeWorkspacePath(root(), destination);
    if (!fromRelative || !toRelative) throw new Error('Project entry is outside the active project');
    const moved = (value: string) => {
      const suffix = relativeWorkspacePath(source, resolveWorkspacePath(root(), value));
      return suffix === null ? value : join(toRelative, suffix);
    };
    const changes = new Map<string, { saved: EditorTab; reopen: boolean }>();
    const tabs = state.panes.flatMap(pane => pane.tabs);
    for (const tab of tabs) {
      if (!tab.path || tab.mode === 'diff' || changes.has(tab.id)) continue;
      if (relativeWorkspacePath(destination, path(tab)) !== null) throw new Error('Destination already has an open editor');
      const next = moved(tab.path);
      if (next === tab.path) continue;
      const saved = tabFor(root(), next);
      // A draft saved outside the previous project stays app-owned when its folder is opened later.
      if (detachedCard(tab) && saved.editorId === 'card-designer') saved.path = path(saved);
      if (tab.id !== tab.path) saved.id = tab.id;
      const reopen = saved.editorId !== tab.editorId;
      if (reopen && active.get(tab.id)?.status().dirty) {
        throw new Error('Save edits before changing the document type');
      }
      if (saved.id !== tab.id && (active.has(saved.id) || tabs.some(t => t.id === saved.id))) {
        throw new Error('Destination already has an open editor');
      }
      changes.set(tab.id, { saved, reopen });
    }
    // No save/reopen: a failed filesystem move leaves both maps, all panes and undo history untouched.
    const retired = new Set<string>(JSON.parse(ws.moveProjectEntry(fromRelative, toRelative)));
    for (const [key, { saved, reopen }] of changes) {
      const doc = active.get(key);
      if (!doc) continue;
      void doc.setComparison();
      active.delete(key);
      membershipChanged();
      if (retired.has(doc.id)) continue;
      if (reopen) {
        if (doc.id) ws.closeDocument(doc.id);
      } else {
        active.set(saved.id, doc);
        doc.bind(saved);
      }
    }
    const id = (key: string) => changes.get(key)?.saved.id ?? key;
    return { ...state, expandedDirectories: state.expandedDirectories.map(moved),
      previewId: state.previewId && id(state.previewId),
      panes: state.panes.map(pane => ({ ...pane, active: id(pane.active),
        tabs: pane.tabs.map(tab => changes.has(tab.id) ? { ...tab, ...changes.get(tab.id)!.saved } : tab),
      })),
    };
  }
  function get(tab: EditorTab) {
    let doc = active.get(tab.id);
    if (!doc) { doc = create(tab); active.set(tab.id, doc); membershipChanged(); }
    return doc;
  }
  async function release(ids: readonly string[]) {
    for (const id of ids) {
      const doc = active.get(id);
      const diff = diffs.get(id);
      if (active.delete(id)) membershipChanged();
      diffs.delete(id);
      if (doc?.id) ws.closeDocument(doc.id);
      await doc?.comparison()?.close();
      if (diff) await diff.close();
    }
  }
  async function forgetClosedProjectSessions() {
    // activateProject installs the new native project atomically and drops the
    // previous project's non-detached Rust sessions. Forget their TS leases
    // without issuing close_document against the now-closed native sessions.
    for (const [id, doc] of [...active]) {
      if (doc.detached()) continue;
      active.delete(id);
      membershipChanged();
      await doc.comparison()?.close();
    }
    for (const [id, diff] of [...diffs]) {
      diffs.delete(id);
      await diff.close();
    }
  }
  return {
    get, path, root, ws, home, diffs, release, newDocument, bindCard, renameEntry, moveEntry,
    owns: (id: string, doc: ReturnType<typeof create>) => active.get(id) === doc,
    clear: (projectOnly = false) => release([...active.keys(), ...diffs.keys()].filter(id => !projectOnly || !active.get(id)?.detached())),
    forgetClosedProjectSessions,
    session: (id: string) => { void membership(); return active.get(id)?.status(); },
    editorCommand: (action: EditorCommand, tab: EditorTab) => get(tab).command(action),
  };
}
export type Sessions = ReturnType<typeof sessions>;
export type DocumentSession = ReturnType<Sessions['get']>;

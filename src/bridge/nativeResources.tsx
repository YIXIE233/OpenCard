import { cleanup, computed, signal } from 'nsh';
import { FileDialog } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import type { OcTransposedGridHandle } from 'opencard-native';
import { DictionaryEditor } from '../components/editors/DictionaryEditor';
import { buildDictionaryProjection } from '../components/editors/DictionaryModel';
import type { DictionaryIntent, DictionaryWorkbookPreview } from '../components/editors/DictionaryModel';
import { ProjectConfigEditor } from '../components/editors/ProjectConfigEditor';
import type { ProjectConfigIntent, ProjectConfigProjection } from '../components/editors/ProjectConfigModel';
import { ProjectFontRegistryFileEditor } from '../components/editors/ProjectFontRegistryFileEditor';
import { fontFamilyFromDraft } from '../components/editors/ProjectFontRegistryModel';
import type { ProjectFontRegistryDocument } from '../components/editors/ProjectFontRegistryModel';
import { ProjectCustomBlockRegistryFileEditor } from '../components/editors/ProjectCustomBlockRegistryFileEditor';
import { upsertCollection, removeCollection, removeBlock } from '../components/editors/ProjectCustomBlockModel';
import type { CustomBlockRegistryDocument } from '../components/editors/ProjectCustomBlockModel';
import { ProjectIconRegistryWorkbench } from '../components/editors/ProjectIconRegistryWorkbench';
import { parseProjectIconSeries, toKeySlug } from '../components/editors/ProjectIconModel';
import type { ProjectIconSeries } from '../components/editors/ProjectIconModel';
import { PackageManagerEditor } from '../components/editors/PackageManagerEditor';
import { PackageManifestEditor } from '../components/editors/PackageManifestEditor';
import { manifestCoordinate, normalizePackageManifest } from '../components/editors/PackageModel';
import type { PackageListEntry, PackagePort, UnreadablePackage } from '../components/editors/PackageModel';
import type { Sessions, DocumentSession } from './sessions';
import type { EditorSlot } from '../features/shell/ports';
import type { ShellController } from '../features/shell/controller';
import { basename, entries, join } from './nativeFiles';
import { resolveWorkspacePath, relativeWorkspacePath } from '../features/workspace/workspacePaths';
import { imageUrl, specimenPort } from './nativeMedia';

export interface Context { docs: Sessions; slot: EditorSlot; shell: ShellController }
function json<T>(doc: DocumentSession) {
  return computed<T | null>(() => {
    try { return JSON.parse(doc.text()); } catch { return null; }
  });
}
function change(doc: DocumentSession, value: unknown) { doc.update(JSON.stringify(value, null, 2) + '\n'); }

export function Config(props: Context) {
  const { docs, slot, shell } = props;
  const doc = docs.get(slot.tab);
  const data = json<Partial<ProjectConfigProjection>>(doc);
  const projection = computed<ProjectConfigProjection | null>(() => {
    const raw = data();
    return raw ? { cover: '', name: '', description: '', author: '', version: '', openCardVersion: '', defaultDpi: null,
      remoteResources: { mode: 'deny' }, ...raw, rev: doc.status().rev } : null;
  });
  async function apply(i: ProjectConfigIntent) {
    const next = { ...data() };
    if (i.type === 'set-field') next[i.field] = i.value || undefined;
    if (i.type === 'set-default-dpi') next.defaultDpi = i.dpi ?? undefined;
    if (i.type === 'set-cover') next.cover = i.relativePath || undefined;
    if (i.type === 'pick-cover') {
      const file = await FileDialog.openFile();
      if (!file) return;
      const target = '.opencard/' + basename(file);
      docs.ws.fileAction('copy', join(slot.project, target), file);
      next.cover = target;
    }
    if (i.type === 'set-remote-mode') next.remoteResources = i.mode === 'allowlist'
      ? { mode: i.mode, allowedHosts: [] } : { mode: i.mode };
    if (i.type === 'set-remote-hosts') next.remoteResources = { mode: 'allowlist', allowedHosts: i.hosts };
    change(doc, next);
  }
  return <ProjectConfigEditor projection={projection()} rawText={doc.text()} onIntent={i => void shell.run(() => apply(i))}
    coverPreviewSrc={data()?.cover ? imageUrl(join(slot.project, data()!.cover!)) : undefined} />;
}

export function Dictionary(props: Context) {
  const { docs, slot, shell } = props;
  const { ws } = docs;
  const doc = docs.get(slot.tab);
  const preview = signal<DictionaryWorkbookPreview | null>(null);
  let pending: OcTransposedGridHandle | undefined;
  cleanup(() => pending?.dispose());
  const projection = computed(() => {
    const rev = doc.info()!.rev;
    return buildDictionaryProjection({
      base: doc.field('base'), languages: doc.field('languages', true) ?? {}, active: doc.field('active', true),
    }, rev);
  });
  async function apply(i: DictionaryIntent) {
    switch (i.type) {
      case 'set-cell':
        return doc.set(i.columnKey === '$base' ? ['base', i.recordKey] : ['languages', i.columnKey, i.recordKey], i.value);
      case 'clear-override': return doc.set(['languages', i.language, i.recordKey], undefined);
      case 'set-active-language': return doc.set(['active'], i.language ?? undefined);
      case 'add-record': return doc.set(['base', i.recordKey], '');
      case 'add-language': return doc.set(['languages', i.language], {});
      case 'delete-record':
        for (const column of projection().columns) {
          if (column.kind === 'language') doc.set(['languages', column.key, i.recordKey], undefined);
        }
        return doc.set(['base', i.recordKey], undefined);
      case 'delete-language': return doc.set(['languages', i.language], undefined);
      case 'export-workbook': {
        const path = await FileDialog.saveFile({ fileName: 'locale.xlsx' });
        if (!path) return;
        const handle = OpenCardNative.createGrid(ws, doc.id, '{}', 120);
        try { await handle.exportDictionaryWorkbook(path, 'Key', 'Base'); } finally { handle.dispose(); }
        return;
      }
      case 'request-workbook-import': {
        const path = await FileDialog.openFile();
        if (!path) return;
        pending?.dispose();
        pending = OpenCardNative.createGrid(ws, doc.id, '{}', 120);
        const result = JSON.parse(await pending.importDictionaryWorkbook(path));
        preview.set({ importId: path, addedRecords: result.addedRecords ?? [], addedLanguages: result.addedLanguages ?? [],
          updatedCells: result.changes?.length ?? 0 });
        return;
      }
      case 'apply-workbook-import': case 'cancel-workbook-import':
        if (pending && i.importId === preview()?.importId) {
          if (i.type === 'apply-workbook-import') { OpenCardNative.commitGrid(ws, pending); doc.refresh(); }
          pending.dispose();
          pending = undefined;
          preview.set(null);
        }
    }
  }
  return <DictionaryEditor projection={projection()} workbookPreview={preview()} onIntent={i => void shell.run(() => apply(i))} />;
}

export function Fonts(props: Context) {
  const { docs, slot } = props;
  const doc = docs.get(slot.tab);
  const data = json<ProjectFontRegistryDocument>(doc);
  const { specimen, face } = specimenPort();
  return <ProjectFontRegistryFileEditor document={data() ?? null} rawText={doc.text()} onSaveRepair={doc.update}
    preview={{ specimen, resolveFace: path => face(resolveWorkspacePath(slot.project, path)) }}
    onPickSlot={async () => (await FileDialog.openFile()) ?? undefined}
    onPickFiles={async () => (await FileDialog.openFiles()).map(sourcePath => ({ sourcePath, slotKey: 'normal.upright' as const }))}
    onSubmitRegistration={req => {
      const families = req.families.map(fontFamilyFromDraft);
      const rest = data()?.families?.filter(f => !families.some(n => n.key === f.key)) ?? [];
      change(doc, { ...data(), families: [...rest, ...families] });
    }}
    onSubmitComposition={({ originalKey, ...next }) => {
      const rest = data()?.compositions?.filter(c => c.key !== (originalKey ?? next.key)) ?? [];
      change(doc, { ...data(), compositions: [...rest, next] });
    }}
    onRemoveComposition={key => change(doc, { ...data(), compositions: data()?.compositions?.filter(c => c.key !== key) })}
    onRemoveFamily={key => change(doc, { ...data(), families: data()?.families?.filter(c => c.key !== key) })} />;
}

export function Blocks(props: Context) {
  const { docs, slot } = props;
  const doc = docs.get(slot.tab);
  const data = json<CustomBlockRegistryDocument>(doc);
  const pick = async () => (await FileDialog.openFiles()).map(path => relativeWorkspacePath(slot.project, path) ?? path);
  return <ProjectCustomBlockRegistryFileEditor document={data() ?? null} rawText={doc.text()} onSaveRepair={doc.update}
    onPickBlockFiles={pick} onPickCollectionFiles={pick}
    onImportBlocks={(key, sources) => {
      const name = data()?.collections?.find(c => c.key === key)?.name ?? key;
      change(doc, upsertCollection(data()!, { key, name, originalKey: key, sources }));
    }}
    onRemoveCollection={key => change(doc, removeCollection(data()!, key))}
    onRemoveBlock={(key, block) => change(doc, removeBlock(data()!, key, block))}
    onSubmitCollectionSettings={req => change(doc, upsertCollection(data()!, req))} />;
}

export function Icons(props: Context) {
  const { docs, slot, shell } = props;
  const doc = docs.get(slot.tab);
  const data = json<ProjectIconSeries & { iconSeries?: ProjectIconSeries[] }>(doc);
  const series = () => parseProjectIconSeries(data()?.iconSeries ?? [data()]) ?? [];
  function update(next: readonly ProjectIconSeries[]) {
    change(doc, data()?.iconSeries ? { ...data(), iconSeries: next } : next[0] ?? { ...data(), icons: [] });
  }
  async function add(key: string) {
    const files = await FileDialog.openFiles();
    const icons = files.map(path => {
      const name = basename(path);
      return { iconKey: toKeySlug(name.split('.')[0]!), name, source: relativeWorkspacePath(slot.project, path) ?? path,
        tint: 'original' as const };
    });
    update(series().map(s => s.key === key ? { ...s, icons: [...s.icons, ...icons] } : s));
  }
  return <ProjectIconRegistryWorkbench series={series()} resolveAssetSrc={p => imageUrl(resolveWorkspacePath(slot.project, p))}
    onUpdateSeries={update} onRemoveSeries={key => update(series().filter(s => s.key !== key))}
    onAddIcons={key => void shell.run(() => add(key))} />;
}

export function Packages(props: Context) {
  const { docs, slot, shell } = props;
  const { ws } = docs;
  const path = docs.path(slot.tab);
  const directory = join(slot.project, '.opencard/packages');
  const list = signal<PackageListEntry[]>([]);
  const errors = signal<UnreadablePackage[]>([]);
  const inspect = async (archivePath: string): Promise<PackageListEntry> => {
    const raw = archivePath.endsWith('.json') ? { manifest: JSON.parse(ws.readFile(archivePath)) }
      : JSON.parse(await ws.packInspect(archivePath));
    const manifest = normalizePackageManifest(raw.manifest);
    const coordinate = manifest && manifestCoordinate(manifest);
    if (!manifest || !coordinate) throw new Error('Invalid package manifest');
    return { archivePath, manifest, coordinate, fingerprint: raw.fingerprint ?? '' };
  };
  async function reload() {
    const items = [], failed = [];
    for (const file of entries(ws, directory).filter(f => f.name.endsWith('.ocpack'))) {
      const archivePath = join(directory, file.name);
      try { items.push(await inspect(archivePath)); }
      catch (e) { failed.push({ archivePath, reason: String(e) }); }
    }
    list.set(items);
    errors.set(failed);
  }
  const port: PackagePort = {
    inspectPackage: inspect,
    async readCover(file) {
      if (!file.endsWith('.ocpack')) return null;
      return JSON.parse(await ws.packCover(file)).frame;
    },
    pickSavePath: () => FileDialog.saveFile({ fileName: 'resources.ocpack' }),
    async buildPackage(req) { return JSON.parse(await ws.packBuild(JSON.stringify({ ...req, projectRoot: slot.project }))); },
    async installPackage(file, fingerprint) {
      const pkg = await inspect(file);
      if (pkg.fingerprint !== fingerprint) throw new Error('Package changed');
      const target = join(join(docs.home, 'packages'), basename(file));
      if (ws.fileKind(target)) {
        if ((await inspect(target)).fingerprint !== fingerprint) throw new Error('A different package already uses this name');
        return;
      }
      ws.fileAction('copy', target, file);
    },
  };
  if (slot.tab.editorId === 'package-manifest') {
    return <PackageManifestEditor path={path} port={port} onIntent={i => shell.bridge.copyText?.(i.text)} />;
  }
  void shell.run(reload);
  return <PackageManagerEditor packages={list()} unreadable={errors()} port={port}
    onManifestIntent={i => shell.bridge.copyText?.(i.text)} onIntent={i => void shell.run(async () => {
    if (i.kind === 'open-file') slot.open(i.path);
    if (i.kind === 'reveal') ws.revealPath(i.path);
    if (i.kind === 'trash-file') { ws.trashPath(i.path); await reload(); }
    if (i.kind === 'add-package') {
      const file = await FileDialog.openFile();
      if (!file) return;
      await inspect(file);
      const target = join(directory, basename(file));
      if (ws.fileKind(target)) throw new Error('Package already exists in this project');
      ws.fileAction('copy', target, file);
      await reload();
    }
  })} />;
}

import { cleanup, computed, Image, signal } from 'nsh';
import { FileDialog } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import type { OcTransposedGridHandle } from 'opencard-native';
import { DictionaryEditor } from '../components/editors/DictionaryEditor';
import { buildDictionaryProjection } from '../components/editors/DictionaryModel';
import type { DictionaryIntent, DictionaryWorkbookPreview } from '../components/editors/DictionaryModel';
import { ProjectConfigEditor } from '../components/editors/ProjectConfigEditor';
import type { ProjectConfigIntent, ProjectConfigProjection } from '../components/editors/ProjectConfigModel';
import { ProjectFontRegistryFileEditor } from '../components/editors/ProjectFontRegistryFileEditor';
import type { ProjectFontRegistryDocument } from '../components/editors/ProjectFontRegistryModel';
import { ProjectCustomBlockRegistryFileEditor } from '../components/editors/ProjectCustomBlockRegistryFileEditor';
import { upsertCollection, removeCollection, removeBlock } from '../components/editors/ProjectCustomBlockModel';
import type { CustomBlockRegistryDocument } from '../components/editors/ProjectCustomBlockModel';
import { ProjectIconRegistryFileEditor } from '../components/editors/ProjectIconRegistryFileEditor';
import type { ProjectIconFilePort, ProjectIconPickOptions } from '../components/editors/ProjectIconPorts';
import { t } from '../foundation/i18n';
import { PackageManagerEditor } from '../components/editors/PackageManagerEditor';
import { PackageManifestEditor } from '../components/editors/PackageManifestEditor';
import { manifestCoordinate, normalizePackageManifest } from '../components/editors/PackageModel';
import type { PackageListEntry, PackagePort, UnreadablePackage } from '../components/editors/PackageModel';
import type { Sessions, DocumentSession } from './sessions';
import type { EditorSlot } from '../features/shell/ports';
import type { ShellController } from '../features/shell/controller';
import { basename, entries, imageUrl, importPackage, join } from './nativeFiles';
import { resolveWorkspacePath, relativeWorkspacePath } from '../features/workspace/workspacePaths';
import { specimenPort } from './nativeMedia';
import { importProjectFonts, systemFontSources } from './nativeResourcesFonts';
import { nativeIconPorts } from './nativeResourcesIcons';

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

function resourceSession({ docs, slot }: Context) {
  const { tab, project } = slot;
  const doc = docs.get(tab);
  const checkSession = () => {
    if (docs.root() !== project || !docs.session(tab.id) || docs.get(tab) !== doc) {
      throw new Error('Project or document changed during import');
    }
  };
  return { ws: docs.ws, project, doc, checkSession };
}

export function Fonts(props: Context) {
  const { ws, project, doc, checkSession } = resourceSession(props);
  const data = json<ProjectFontRegistryDocument>(doc);
  const { specimen, face } = specimenPort(ws);
  const options = {
    title: t('projectConfig.fonts.pickTitle'), directory: join(project, '.opencard/fonts'),
    filters: [{ name: t('projectConfig.fonts.fileType'), extensions: ['ttf', 'otf', 'ttc', 'otc'] }],
  };
  return <ProjectFontRegistryFileEditor document={data() ?? null} rawText={doc.text()} onSaveRepair={doc.update}
    preview={{ specimen, resolveFace: path => face(resolveWorkspacePath(project, path)) }}
    onPickSlot={() => FileDialog.openFile(options)}
    onPickFiles={async () => (await FileDialog.openFiles(options)).map(sourcePath => ({ sourcePath }))}
    loadSystemFamilies={async () => systemFontSources(JSON.parse(await ws.listSystemFonts()))}
    onSubmitRegistration={async req => {
      checkSession();
      const before = doc.text();
      const registry = data();
      if (!registry) throw new Error('Invalid font registry');
      const next = await importProjectFonts(ws, project, registry, req);
      checkSession();
      if (doc.text() !== before) throw new Error('Font registry changed during import');
      doc.update(JSON.stringify(next, null, 2));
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
  const { ws, project, doc, checkSession } = resourceSession(props);
  const options = (pick: ProjectIconPickOptions) => ({
    title: pick.title, directory: pick.defaultPath, filters: [{ name: pick.fileTypeName, extensions: [...pick.extensions] }],
  });
  const filePort: ProjectIconFilePort = {
    pickFiles: pick => FileDialog.openFiles(options(pick)),
    pickFile: pick => FileDialog.openFile(options(pick)),
    pickDirectory: title => FileDialog.openFolder({ title }),
    readDirectory: async path => entries(ws, path),
    loadRasterDimensions: path => Image.getSize(imageUrl(path)),
    resolveAssetSrc: imageUrl,
  };
  const { session, registryPort } = nativeIconPorts(ws, project, doc, filePort, checkSession);
  return <ProjectIconRegistryFileEditor session={session} registryPort={registryPort} filePort={filePort} />;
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
      await importPackage(ws, file, join(docs.home, 'packages'));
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
      await importPackage(ws, file, directory);
      await reload();
    }
  })} />;
}

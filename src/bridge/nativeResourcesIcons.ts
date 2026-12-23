import type { OcWorkspaceSession } from 'opencard-native';
import type { DocumentSession } from './sessions';
import {
  parseProjectIconSeries, PIXEL_ART_SHORT_SIDE, projectIconKeyPattern, projectIconSourcePattern, projectIconVectorPattern,
} from '../components/editors/ProjectIconModel';
import type {
  ProjectIcon, ProjectIconFilePort, ProjectIconRegistryDocument, ProjectIconRegistryPort, ProjectIconSeries, ProjectIconSize,
} from '../components/editors/ProjectIconModel';
import { joinWorkspacePath, normalizeWorkspacePath } from '../features/workspace/workspacePaths';

type IconHost = Pick<OcWorkspaceSession, 'importProjectIconFiles' | 'readFile' | 'fileKind' | 'files'>;
type IconDocument = Pick<DocumentSession, 'absolute' | 'text' | 'update' | 'command'>;
type FileFacts = { tint: ProjectIcon['tint']; size?: ProjectIconSize };

function withinSet(key: string, source: string) {
  const prefix = '.opencard/icons/' + key + '/';
  if (!source.startsWith(prefix) || !projectIconSourcePattern.test(source) || /[\\:#]/.test(source)) return null;
  const relative = source.slice(prefix.length);
  return relative.split('/').some(part => !part || part === '.' || part === '..') ? null : relative;
}

// The native folder aggregate keeps manifest "key" fields but expands sources. A physical
// icon-set.json has no set key and uses paths relative to its own folder.
function readRegistry(text: string, singleKey?: string): ProjectIconRegistryDocument | null {
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (!singleKey && value.iconSeries !== undefined && !Array.isArray(value.iconSeries)) return null;
    const list: ProjectIconSeries[] = singleKey ? [{ ...value, key: singleKey }] : value.iconSeries ?? [];
    const iconSeries = parseProjectIconSeries(list.map(set => ({
      ...set, icons: (set.icons ?? []).map(icon => ({
        ...icon, source: singleKey ? '.opencard/icons/' + singleKey + '/' + icon.source : icon.source,
      })),
    })));
    if (!iconSeries || iconSeries.some(set => set.icons.some(icon => !withinSet(set.key, icon.source)))) return null;
    return { iconSeries };
  } catch { return null; }
}

function manifest(set: ProjectIconSeries, single: boolean) {
  const icons = set.icons.map(icon => {
    const relative = withinSet(set.key, icon.source);
    if (!relative) throw new Error('Icon outside its set: ' + icon.source);
    return {
      key: icon.iconKey, name: icon.name, source: single ? relative : icon.source,
      ...(projectIconVectorPattern.test(relative) ? { tint: icon.tint } : {}),
      ...(icon.pixelated ? { pixelated: true } : {}), ...(icon.crop ? { crop: icon.crop } : {}),
    };
  });
  return { ...(single ? {} : { key: set.key }), name: set.name, icons };
}

function svgTint(markup: string): ProjectIcon['tint'] {
  if (/currentcolor/i.test(markup)) return 'context';
  if (/<(?:image|foreignObject)\b/i.test(markup)) return 'original';
  const colors = new Set<string>();
  const paints = /(?:fill|stroke|stop-color|flood-color)\s*[:=]\s*["']?\s*([^"';>)}{<]+)/gi;
  for (const match of markup.matchAll(paints)) {
    const color = match[1]!.trim().toLowerCase();
    if (!color || ['none', 'transparent', 'inherit', 'currentcolor'].includes(color)) continue;
    colors.add(color);
    if (colors.size > 1) return 'original';
  }
  return 'context';
}

export function nativeIconPorts(ws: IconHost, root: string, doc: IconDocument,
  files: Pick<ProjectIconFilePort, 'resolveAssetSrc' | 'loadRasterDimensions'>, checkSession: () => void) {
  const singleKey = normalizeWorkspacePath(doc.absolute).match(/\/\.opencard\/icons\/([^/]+)\/icon-set\.json$/i)?.[1];
  const sizes = new Map<string, ProjectIconSize>();
  const resolveProjectPath = (relative: string) => joinWorkspacePath(root, relative);
  const resolveAssetSrc = (source: string) => files.resolveAssetSrc(resolveProjectPath(source));
  function current() {
    checkSession();
    const registry = readRegistry(doc.text(), singleKey);
    if (!registry) throw new Error('Invalid project icon registry');
    return registry.iconSeries ?? [];
  }
  function updateSeries(series: readonly ProjectIconSeries[]) {
    checkSession();
    if (singleKey && (series.length !== 1 || series[0]!.key !== singleKey)) throw new Error('Invalid icon set');
    const previous = JSON.parse(doc.text());
    const next = singleKey ? manifest(series[0]!, true) : { iconSeries: series.map(set => ({
      ...previous.iconSeries?.find((entry: ProjectIconSeries) => entry.key === set.key), ...manifest(set, false),
    })) };
    const text = JSON.stringify({ ...previous, ...next }, null, 2);
    if (!readRegistry(text, singleKey)) throw new Error('Invalid project icon registry');
    doc.update(text);
  }
  const session = {
    get content() { return doc.text(); },
    singleSet: !!singleKey,
    readRegistry: () => readRegistry(doc.text(), singleKey),
    updateSeries, updateContent: doc.update,
    async save() { await doc.command('save'); },
  };
  const registryPort: ProjectIconRegistryPort = {
    resolveProjectPath, resolveAssetSrc,
    catalogEntries: series => series.flatMap(set => set.icons.map(icon => ({
      ...icon, seriesKey: set.key, src: resolveAssetSrc(icon.source), fileSize: sizes.get(icon.source),
    }))),
    async confirmAndRemoveSeries(key) {
      updateSeries(current().filter(set => set.key !== key));
    },
    async register({ key, name, icons }, append, progress) {
      if (!icons.length || !projectIconKeyPattern.test(key) || key.endsWith('.') || !name.trim()
        || icons.some(icon => !projectIconKeyPattern.test(icon.iconKey))) throw new Error('Invalid icon set');
      const checkTarget = (sets: readonly ProjectIconSeries[]) => {
        const index = sets.findIndex(s => s.key === key);
        if ((index >= 0) !== append || (singleKey && key !== singleKey)) throw new Error('Icon set changed: ' + key);
        return index;
      };
      checkTarget(current());
      if (!append) {
        const directory = resolveProjectPath('.opencard/icons/' + key);
        const kind = ws.fileKind(directory);
        if (kind && (kind !== 'directory' || JSON.parse(ws.files(directory)).length)) {
          throw new Error('Icon set folder is occupied: ' + key);
        }
      }
      const paths = [...new Set(icons.map(icon => icon.sourcePath))];
      const total = icons.length * 2;
      progress(0, total);
      const facts = new Map<string, FileFacts>();
      for (let first = 0; first < paths.length; first += 8) {
        await Promise.all(paths.slice(first, first + 8).map(async path => {
          if (!projectIconSourcePattern.test(path) || ws.fileKind(path) !== 'file') throw new Error('Invalid icon: ' + path);
          if (projectIconVectorPattern.test(path)) facts.set(path, { tint: svgTint(ws.readFile(path)) });
          else facts.set(path, { tint: 'original', size: await files.loadRasterDimensions(path) ?? undefined });
        }));
        progress(facts.size, total);
      }
      checkTarget(current());
      progress(icons.length, total);
      const result = JSON.parse(await ws.importProjectIconFiles(root, key, JSON.stringify(paths)));
      if (!Array.isArray(result) || result.length !== paths.length) throw new Error('Incomplete icon import');
      const sources = new Map<string, string>();
      for (const { inputPath, source } of result) {
        if (!facts.has(inputPath) || sources.has(inputPath) || typeof source !== 'string' || !withinSet(key, source)) {
          throw new Error('Invalid icon import');
        }
        sources.set(inputPath, source);
      }
      // The user may have edited the session while Rust was copying. Never resurrect a removed set.
      const sets = [...current()];
      const index = checkTarget(sets);
      const target = sets[index] ?? { key, name, icons: [] };
      // The native aggregate writer checks uniqueness across all sets.
      const used = new Set(sets.flatMap(set => set.icons.map(icon => icon.iconKey.toLowerCase())));
      const imported = icons.map(({ iconKey, name, sourcePath, crop }) => {
        const source = sources.get(sourcePath)!;
        const { size, tint } = facts.get(sourcePath)!;
        if (size) sizes.set(source, size);
        const short = crop ? Math.min(crop.w, crop.h) : size ? Math.min(size.width, size.height) : Infinity;
        let unique = iconKey;
        for (let n = 2; used.has(unique.toLowerCase()); n++) unique = iconKey + '-' + n;
        used.add(unique.toLowerCase());
        return { iconKey: unique, name, source, tint,
          ...(short <= PIXEL_ART_SHORT_SIDE ? { pixelated: true } : {}), ...(crop ? { crop } : {}) };
      });
      const seriesIndex = append ? index : sets.length;
      sets[seriesIndex] = { ...target, icons: [...target.icons, ...imported] };
      updateSeries(sets);
      progress(total, total);
      return { protocol: 'icon-registry', version: 1,
        target: { kind: 'icon-key', seriesIndex, iconIndex: target.icons.length, key: imported[0]!.iconKey } };
    },
  };
  return { session, registryPort };
}

import type { OcWorkspaceSession } from 'opencard-native';
import {
  createAvailableFontKey, fontFamilyFromDraft, fontSlotKey, fontSlotSource, isValidFontSource,
  parseFontSlotKey, PROJECT_FONT_SLOT_KEYS, PROJECT_FONT_WEIGHT_VALUES, validateFontFamilyDraft,
} from '../components/editors/ProjectFontRegistryModel';
import type {
  ProjectFontFamilyRegistrationDraft, ProjectFontFamilyRegistrationRequest, ProjectFontRegistryDocument,
  ProjectFontSlotKey, ProjectFontSlotRequest, ProjectFontStyle, ProjectFontWeight,
} from '../components/editors/ProjectFontRegistryModel';
import { isAbsoluteWorkspacePath, resolveWorkspacePath } from '../features/workspace/workspacePaths';

type ImportedFace = {
  inputPath: string; source: string; family: string; collectionIndex: number;
  weightClass: number; weight: ProjectFontWeight; style: ProjectFontStyle;
};
type SystemFace = { family: string; path: string; weight: number; italic: boolean; index: number };

function weightSlot(weight: number): ProjectFontWeight {
  return weight < 375 ? 'light' : weight > 550 ? 'bold' : 'normal';
}

type SystemSource = Pick<ProjectFontFamilyRegistrationDraft, 'name' | 'slots'>;
export function systemFontSources(faces: SystemFace[]): SystemSource[] {
  const groups = new Map<string, SystemSource>();
  const distance = (face: SystemFace) => Math.abs(face.weight - PROJECT_FONT_WEIGHT_VALUES[weightSlot(face.weight)]);
  for (const face of [...faces].sort((a, b) => distance(a) - distance(b) || a.weight - b.weight || a.index - b.index)) {
    if (!face.family || !/\.[to]t[fc]$/i.test(face.path)) continue;
    const family: SystemSource = groups.get(face.family) ?? { name: face.family, slots: {} };
    const slot = fontSlotKey(weightSlot(face.weight), face.italic ? 'italic' : 'upright');
    family.slots[slot] ??= { sourcePath: face.path, ...(/\.[to]tc$/i.test(face.path) ? { collectionIndex: face.index } : {}) };
    groups.set(face.family, family);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function preferredFace(faces: ImportedFace[], key: ProjectFontSlotKey) {
  const { weight, style } = parseFontSlotKey(key)!;
  const distance = (face: ImportedFace) =>
    Math.abs((face.weightClass ?? PROJECT_FONT_WEIGHT_VALUES[face.weight]) - PROJECT_FONT_WEIGHT_VALUES[weight]);
  return [...faces].sort((a, b) => Number(a.style !== style) - Number(b.style !== style) || distance(a) - distance(b))[0]!;
}

// Native inspection is part of the copy. Do not call it while the file picker or dialog can still be cancelled.
export async function importProjectFonts(ws: Pick<OcWorkspaceSession, 'importProjectFontFiles'>, root: string,
  document: ProjectFontRegistryDocument, request: ProjectFontFamilyRegistrationRequest): Promise<ProjectFontRegistryDocument> {
  const families = document.families ?? [];
  const compositions = document.compositions ?? [];
  const originals = new Map(families.map(f => [f.key.toLowerCase(), f]));
  const edits = new Set<string>();
  for (const { originalKey } of request.families) {
    if (!originalKey) continue;
    const id = originalKey.toLowerCase();
    if (!originals.has(id) || edits.has(id)) throw new Error('Font no longer available: ' + originalKey);
    edits.add(id);
  }
  const taken = [...families.filter(f => !edits.has(f.key.toLowerCase())), ...compositions].map(f => f.key);
  const inputs = new Map<string, { path: string; collectionIndex?: number }>();
  function queue({ sourcePath, collectionIndex }: ProjectFontSlotRequest) {
    const path = resolveWorkspacePath(root, sourcePath);
    const id = JSON.stringify([path, collectionIndex]);
    inputs.set(id, { path, collectionIndex });
    return id;
  }
  const plans = request.families.map(draft => {
    const original = originals.get(draft.originalKey?.toLowerCase() ?? '');
    const slots: ProjectFontFamilyRegistrationDraft['slots'] = {};
    const manual = new Map<ProjectFontSlotKey, string>();
    const sources: Partial<Record<ProjectFontSlotKey, string>> = {};
    for (const key of PROJECT_FONT_SLOT_KEYS) {
      const slot = draft.slots[key];
      if (!slot) continue;
      const path = slot.sourcePath;
      sources[key] = path;
      if (original && path === fontSlotSource(original, key) && !isAbsoluteWorkspacePath(path)
        && !path.includes(':') && !path.split(/[\\/]/).includes('..')
        && slot.collectionIndex == null && isValidFontSource(path)) {
        slots[key] = { sourcePath: path.replace(/\\/g, '/') };
      } else {
        manual.set(key, queue(slot));
      }
    }
    const error = validateFontFamilyDraft({ ...draft, slots: sources }, taken);
    if (error) throw new Error(error);
    taken.push(draft.key);
    const automatic = draft.autoSources?.map(sourcePath => queue({ sourcePath })) ?? [];
    return { draft, original, slots, manual, automatic };
  });

  const byInput = new Map<string, ImportedFace[]>();
  if (inputs.size) {
    const raw = await ws.importProjectFontFiles(root, JSON.stringify([...inputs.values()]));
    const rows: ImportedFace[] = JSON.parse(raw);
    if (!Array.isArray(rows)) throw new Error('Invalid font import result');
    for (const [id, { path, collectionIndex }] of inputs) {
      const faces = rows.filter(f => f.inputPath === path && (collectionIndex == null || f.collectionIndex === collectionIndex));
      if (!faces.length || faces.some(f => !/^\.opencard\/fonts\/[^/\\:#]+\.[to]tf$/i.test(f.source)
        || !parseFontSlotKey(fontSlotKey(f.weight, f.style)))) throw new Error('Invalid imported font: ' + path);
      byInput.set(id, faces);
    }
  }

  const replacements = new Map<string, ReturnType<typeof fontFamilyFromDraft>>();
  const added = [];
  for (const { draft, original, slots, manual, automatic } of plans) {
    for (const [key, id] of manual) {
      slots[key] = { sourcePath: preferredFace(byInput.get(id)!, key).source };
    }
    const faces = automatic.flatMap(id => byInput.get(id)!);
    for (const face of faces) {
      const weight = face.weightClass == null ? face.weight : weightSlot(face.weightClass);
      slots[fontSlotKey(weight, face.style)] ??= { sourcePath: face.source };
    }
    const name = (draft.useFamilyName && faces[0]?.family?.trim()) || draft.name;
    const key = draft.generateKey
      ? createAvailableFontKey(name, taken.filter(k => k !== draft.key), 'font') : draft.key;
    taken[taken.indexOf(draft.key)] = key;
    const next = fontFamilyFromDraft({ key, name, slots });
    if (original) replacements.set(original.key.toLowerCase(), { ...original, ...next });
    else added.push(next);
  }
  return {
    ...document,
    families: [...families.map(f => replacements.get(f.key.toLowerCase()) ?? f), ...added],
    ...(compositions.length && replacements.size ? { compositions: compositions.map(c => ({
      ...c, members: c.members.map(member => {
        const next = replacements.get(member.fontKey.toLowerCase());
        return next && next.key.toLowerCase() !== member.fontKey.toLowerCase() ? { ...member, fontKey: next.key } : member;
      }),
    })) } : {}),
  };
}

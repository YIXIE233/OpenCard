/**
 * Document -> narrow projections (scene, entities, objects, tree, issues).
 *
 * Pure and synchronous: this is the harness-side implementation of lane 1.
 * In production the native shell builds the same projections; the editor
 * only consumes them. Placement rules mirror the upstream scene builder:
 * placeholder 20mm when object/face missing, stack offset 0.35mm capped at
 * 12 layers, row gap at most 2mm, sole-face fallback stays silent.
 */
import { t } from '../../foundation/i18n';
import { hasOwn, isOcstateName, ownEntry } from './ocstateTypes';
import type {
  OcstateDocument,
  OcstateEntity,
  OcstateFace,
  OcstateIssueProjection,
  OcstateObject,
  OcstateProjection,
  OcstateSceneNodeProjection,
  OcstateSceneSlotProjection,
  OcstateTreeProjection,
} from './ocstateTypes';

export const OFF_TABLE_KEY = ':off-table';
export const slotTreeKey = (owner: string, slot: string): string => owner + '/' + slot;
export const OBJECT_TREE_PREFIX = 'object/';

const PLACEHOLDER_SIZE = 20;
const STACK_OFFSET = 0.35;
const STACK_OFFSET_LIMIT = 12;
const ROW_GAP = 2;

const finite = (value: unknown, fallback = 0): number =>
  (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

const issueMessage = (code: string, name?: string): string =>
  t('ocstateEditor.issues.' + code, name === undefined ? {} : { name });

export interface OcstateProjectionOptions {
  rev?: string;
  fileName?: string;
  resolveImageSrc?: (path: string, entityId: string) => string | undefined;
}

const arrangeSlot = (slot: OcstateSceneSlotProjection): void => {
  const items = slot.children;
  if (slot.arrange === 'row') {
    const total = items.reduce((sum, item) => sum + item.w, 0);
    const gap = items.length > 1 ? Math.min(ROW_GAP, (slot.w - total) / (items.length - 1)) : 0;
    let x = Math.max(0, (slot.w - total - gap * (items.length - 1)) / 2);
    for (const item of items) {
      item.x = x;
      item.y = (slot.h - item.h) / 2;
      x += item.w + gap;
    }
    return;
  }
  items.forEach((item, index) => {
    const offset = Math.min(index, STACK_OFFSET_LIMIT) * STACK_OFFSET;
    item.x = (slot.w - item.w) / 2 + offset;
    item.y = (slot.h - item.h) / 2 - offset;
  });
};

const deriveRoot = (document: OcstateDocument): string | undefined => {
  const contained = new Set<string>();
  for (const entity of Object.values(document.entities)) {
    for (const ids of Object.values(entity.slots ?? {})) {
      if (Array.isArray(ids)) ids.forEach((id) => contained.add(id));
    }
  }
  const size = (id: string, seen: Set<string>): number => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const slots = Object.values(ownEntry(document.entities, id)?.slots ?? {});
    return 1 + slots.reduce((sum, ids) =>
      sum + (Array.isArray(ids) ? ids.reduce((n, child) => n + size(child, seen), 0) : 0), 0);
  };
  let best: string | undefined;
  let bestSize = -1;
  for (const id of Object.keys(document.entities)) {
    if (contained.has(id)) continue;
    const current = size(id, new Set());
    if (current > bestSize) { best = id; bestSize = current; }
  }
  return best;
};

interface ResolvedFace { name?: string; face?: OcstateFace }

const resolveFace = (
  id: string,
  entity: OcstateEntity,
  object: OcstateObject,
  issues: OcstateIssueProjection[],
): ResolvedFace => {
  const faces = object.faces ?? {};
  const names = Object.keys(faces);
  const chosenName = entity.face && hasOwn(faces, entity.face) ? entity.face : undefined;
  if (chosenName) return { name: chosenName, face: faces[chosenName] };
  if (entity.face !== undefined || names.length !== 1) {
    issues.push({
      code: 'face-missing', entity: id, name: entity.face,
      message: issueMessage('face-missing', entity.face ?? ''), severity: 'warning',
    });
  }
  const first = names[0];
  return first === undefined ? {} : { name: first, face: faces[first] };
};

const buildTree = (
  document: OcstateDocument,
  rootId: string | undefined,
  imageFor: (entityId: string) => string | undefined,
): OcstateTreeProjection => {
  const items: OcstateTreeProjection['items'] = {};
  const children: Record<string, string[]> = {};
  const placed = new Set<string>();
  const visit = (id: string): void => {
    placed.add(id);
    const entity = ownEntry(document.entities, id) as OcstateEntity;
    const object = ownEntry(document.objects, entity.object);
    const faces = object?.faces ?? {};
    const face = ownEntry(faces, entity.face) ?? ownEntry(faces, Object.keys(faces)[0]);
    const src = face?.image ? imageFor(id) : undefined;
    items[id] = {
      label: id, tail: String(entity.object ?? ''),
      ...(src ? { imageSrc: src } : {}),
    };
    const slotKeys: string[] = [];
    const names = [...new Set([...Object.keys(object?.slots ?? {}), ...Object.keys(entity.slots ?? {})])];
    for (const name of names) {
      const ids = ownEntry(entity.slots, name);
      if (!Array.isArray(ids)) continue;
      const childKeys: string[] = [];
      for (const child of ids) {
        if (placed.has(child) || !ownEntry(document.entities, child)) continue;
        childKeys.push(child);
        visit(child);
      }
      if (!childKeys.length) continue;
      const key = slotTreeKey(id, name);
      slotKeys.push(key);
      children[key] = childKeys;
      items[key] = {
        label: name,
        ...(!ownEntry(face?.layout, name) ? { tail: t('ocstateEditor.slotHidden') } : {}),
      };
    }
    children[id] = slotKeys;
  };
  const rootKeys: string[] = [];
  if (rootId !== undefined && ownEntry(document.entities, rootId)) {
    rootKeys.push(rootId);
    visit(rootId);
  }
  const contained = new Set<string>();
  for (const entity of Object.values(document.entities)) {
    for (const ids of Object.values(entity.slots ?? {})) {
      if (Array.isArray(ids)) ids.forEach((id) => contained.add(id));
    }
  }
  const offTable: string[] = [];
  const ids = Object.keys(document.entities);
  for (const id of [...ids.filter((id) => !contained.has(id)), ...ids]) {
    if (placed.has(id)) continue;
    offTable.push(id);
    visit(id);
  }
  if (offTable.length) {
    rootKeys.push(OFF_TABLE_KEY);
    items[OFF_TABLE_KEY] = { label: t('ocstateEditor.offTable') };
    children[OFF_TABLE_KEY] = offTable;
  }
  for (const objectName of Object.keys(document.objects)) {
    const object = ownEntry(document.objects, objectName) as OcstateObject;
    const key = OBJECT_TREE_PREFIX + objectName;
    rootKeys.push(key);
    items[key] = { label: objectName, tail: t('ocstateEditor.fields.object') };
    const kids: string[] = [];
    for (const faceName of Object.keys(object.faces ?? {})) {
      const faceKey = key + '/face/' + faceName;
      kids.push(faceKey);
      items[faceKey] = { label: faceName };
    }
    for (const slotName of Object.keys(object.slots ?? {})) {
      const slotKey = key + '/slot/' + slotName;
      kids.push(slotKey);
      items[slotKey] = { label: slotName };
    }
    children[key] = kids;
  }
  return { rootKeys, items, children };
};

export const buildOcstateProjection = (
  document: OcstateDocument,
  options: OcstateProjectionOptions = {},
): OcstateProjection => {
  const badNames = [
    ...Object.keys(document.objects ?? {}), ...Object.keys(document.entities ?? {}),
  ].filter((name) => !isOcstateName(name));
  if (badNames.length) {
    return {
      rev: options.rev ?? '0', fileName: options.fileName, root: null,
      entities: [], objects: [],
      tree: { rootKeys: [], items: {}, children: {} },
      issues: [],
      readError: {
        code: 'invalid-name',
        message: t('ocstateEditor.invalidName', { names: badNames.join(', ') }),
      },
    };
  }
  const issues: OcstateIssueProjection[] = [];
  const placed = new Set<string>();
  const pushIssue = (code: string, entity: string | undefined, name?: string): void => {
    issues.push({
      code, entity, name, severity: code === 'cycle' || code === 'root-missing' ? 'error' : 'warning',
      message: issueMessage(code, name ?? ''),
    });
  };
  const resolvedById = new Map<string, ResolvedFace>();
  const imageFor = (entityId: string): string | undefined => {
    const entity = ownEntry(document.entities, entityId);
    const object = entity ? ownEntry(document.objects, entity.object) : undefined;
    if (!entity || !object) return undefined;
    const faces = object.faces ?? {};
    const face = ownEntry(faces, entity.face) ?? ownEntry(faces, Object.keys(faces)[0]);
    if (!face?.image) return undefined;
    return options.resolveImageSrc?.(face.image, entityId) ?? face.image;
  };
  const visit = (id: string, ancestors: Set<string>): OcstateSceneNodeProjection | null => {
    if (ancestors.has(id)) { pushIssue('cycle', id); return null; }
    if (placed.has(id)) { pushIssue('entity-repeated', id); return null; }
    const entity = ownEntry(document.entities, id) as OcstateEntity;
    placed.add(id);
    const object = ownEntry(document.objects, entity.object);
    if (!object) pushIssue('object-missing', id, String(entity.object ?? ''));
    const resolved = object ? resolveFace(id, entity, object, issues) : {};
    resolvedById.set(id, resolved);
    const face = resolved.face;
    const node: OcstateSceneNodeProjection = {
      id, x: 0, y: 0,
      w: face ? finite(face.w) : PLACEHOLDER_SIZE,
      h: face ? finite(face.h) : PLACEHOLDER_SIZE,
      rotation: finite(entity.rotation),
      ...(face?.image ? { image: face.image, imageSrc: imageFor(id) } : {}),
      placeholder: !face, slots: [],
    };
    if (!object || !face) return node;
    const logical = object.slots ?? {};
    const contents = entity.slots ?? {};
    for (const name of Object.keys(contents)) {
      if (!hasOwn(logical, name)) pushIssue('entity-slot-unknown', id, name);
    }
    const inside = new Set(ancestors).add(id);
    for (const [name, rect] of Object.entries(face.layout ?? {})) {
      if (!hasOwn(logical, name)) { pushIssue('layout-slot-unknown', id, name); continue; }
      const slot: OcstateSceneSlotProjection = {
        name, x: finite(rect.x), y: finite(rect.y), w: finite(rect.w), h: finite(rect.h),
        arrange: rect.arrange === 'row' ? 'row' : 'stack', children: [],
      };
      const ids = ownEntry(contents, name);
      for (const childId of Array.isArray(ids) ? ids : []) {
        if (!ownEntry(document.entities, childId)) { pushIssue('entity-missing', id, childId); continue; }
        const child = visit(childId, inside);
        if (child) slot.children.push(child);
      }
      arrangeSlot(slot);
      node.slots.push(slot);
    }
    return node;
  };
  let rootId = document.root;
  if (!ownEntry(document.entities, rootId)) {
    pushIssue('root-missing', undefined, rootId);
    rootId = deriveRoot(document);
  }
  const root = rootId === undefined ? null : visit(rootId, new Set());
  const objects = Object.keys(document.objects ?? {}).map((name) => {
    const object = ownEntry(document.objects, name) as OcstateObject;
    return {
      name, slots: Object.keys(object.slots ?? {}),
      faces: Object.entries(object.faces ?? {}).map(([faceName, face]) => ({
        name: faceName, w: finite(face.w), h: finite(face.h), image: face.image,
        layout: Object.entries(face.layout ?? {}).map(([slotName, rect]) => ({
          name: slotName, x: finite(rect.x), y: finite(rect.y),
          w: finite(rect.w), h: finite(rect.h),
          arrange: rect.arrange === 'row' ? 'row' as const : 'stack' as const,
        })),
      })),
    };
  });
  const entities = Object.keys(document.entities ?? {}).map((id) => {
    const entity = ownEntry(document.entities, id) as OcstateEntity;
    const object = ownEntry(document.objects, entity.object);
    const resolved = resolvedById.get(id)
      ?? (object ? resolveFace(id, entity, object, []) : {});
    const faceLayout = new Set((resolved.face?.layout ? Object.keys(resolved.face.layout) : []));
    const logical = Object.keys(object?.slots ?? {});
    const extra = Object.keys(entity.slots ?? {}).filter((name) => !logical.includes(name));
    return {
      id, object: entity.object, face: entity.face, resolvedFace: resolved.name,
      rotation: finite(entity.rotation),
      hasRotationField: typeof entity.rotation === 'number' && entity.rotation !== 0,
      slots: [...logical, ...extra].map((name) => ({
        name, entityIds: [...(ownEntry(entity.slots, name) ?? [])],
        hidden: !faceLayout.has(name),
        arrange: (resolved.face?.layout?.[name]?.arrange === 'row' ? 'row' : 'stack') as 'row' | 'stack',
      })),
    };
  });
  return {
    rev: options.rev ?? '0', fileName: options.fileName, root, entities, objects,
    tree: buildTree(document, rootId, imageFor), issues,
  };
};

const hitInSlot = (slot: OcstateSceneSlotProjection, x: number, y: number): string | null => {
  for (let i = slot.children.length - 1; i >= 0; i--) {
    const hit = hitInNode(slot.children[i] as OcstateSceneNodeProjection, x, y);
    if (hit) return hit;
  }
  return null;
};

const hitInNode = (node: OcstateSceneNodeProjection, px: number, py: number): string | null => {
  let lx = px - node.x;
  let ly = py - node.y;
  if (node.rotation) {
    const rad = (node.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const cx = node.w / 2;
    const cy = node.h / 2;
    const dx = lx - cx;
    const dy = ly - cy;
    lx = cos * dx + sin * dy + cx;
    ly = -sin * dx + cos * dy + cy;
  }
  for (let i = node.slots.length - 1; i >= 0; i--) {
    const slot = node.slots[i] as OcstateSceneSlotProjection;
    const hit = hitInSlot(slot, lx - slot.x, ly - slot.y);
    if (hit) return hit;
  }
  return lx >= 0 && ly >= 0 && lx <= node.w && ly <= node.h ? node.id : null;
};

/** Topmost entity under a world point (mm, relative to the root node origin). */
export const hitTestOcstateScene = (
  root: OcstateSceneNodeProjection | null,
  x: number,
  y: number,
): string | null => (root ? hitInNode(root, x, y) : null);

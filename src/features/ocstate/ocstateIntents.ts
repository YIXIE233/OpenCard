/**
 * Pure ocstate intent reducer (headless harness and tests).
 *
 * Production dispatch goes native through OcstateStudioPorts; the shell
 * splices the document there. This reducer mirrors the upstream ops rules
 * (PARITY_INVENTORY section 2.3) so the test harness can run the exact same
 * structured intents without a document mirror in the editor component:
 * rotation 0 deletes the field, slot contents are exclusive across slots,
 * empty slot lists and empty slots maps are pruned, and .ocobject export
 * keeps arrange only when it is row.
 */
import { hasOwn, ownEntry } from './ocstateTypes';
import type {
  OcstateDocument,
  OcstateEntity,
  OcstateIntent,
  OcstateIntentErrorCode,
} from './ocstateTypes';

export type OcstateIntentResult =
  | { ok: true; document: OcstateDocument }
  | { ok: false; code: OcstateIntentErrorCode; message: string };

const fail = (code: OcstateIntentErrorCode, message: string): OcstateIntentResult =>
  ({ ok: false, code, message });

const cloneDocument = (document: OcstateDocument): OcstateDocument =>
  JSON.parse(JSON.stringify(document)) as OcstateDocument;

const entityOf = (document: OcstateDocument, id: string): OcstateEntity | undefined =>
  ownEntry(document.entities, id);

const logicalSlots = (document: OcstateDocument, entityId: string): string[] => {
  const entity = entityOf(document, entityId);
  const object = entity ? ownEntry(document.objects, entity.object) : undefined;
  return object ? Object.keys(object.slots ?? {}) : [];
};

/** All entity ids directly inside any slot of ownerId. */
const directChildren = (document: OcstateDocument, ownerId: string): string[] => {
  const owner = entityOf(document, ownerId);
  const out: string[] = [];
  for (const ids of Object.values(owner?.slots ?? {})) {
    if (Array.isArray(ids)) out.push(...ids);
  }
  return out;
};

/** True when targetId sits inside ancestorId at any depth (cycle guard). */
const containsDeep = (document: OcstateDocument, ancestorId: string, targetId: string): boolean => {
  const seen = new Set<string>();
  const stack = directChildren(document, ancestorId);
  while (stack.length) {
    const current = stack.pop() as string;
    if (current === targetId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...directChildren(document, current));
  }
  return false;
};

const pruneSlots = (entity: OcstateEntity): void => {
  if (!entity.slots) return;
  for (const name of Object.keys(entity.slots)) {
    if (!entity.slots[name]?.length) delete entity.slots[name];
  }
  if (!Object.keys(entity.slots).length) delete entity.slots;
};

/** Remove entityId from every slot of every entity in the document. */
const removeFromAllSlots = (document: OcstateDocument, entityId: string): void => {
  for (const entity of Object.values(document.entities)) {
    if (!entity.slots) continue;
    for (const name of Object.keys(entity.slots)) {
      entity.slots[name] = (entity.slots[name] ?? []).filter((id) => id !== entityId);
    }
    pruneSlots(entity);
  }
};

const setSlotList = (document: OcstateDocument, ownerId: string, slot: string, ids: string[]): void => {
  const owner = entityOf(document, ownerId);
  if (!owner) return;
  const clean = ids.filter((id) => id.length > 0);
  if (!clean.length) {
    if (owner.slots) delete owner.slots[slot];
    pruneSlots(owner);
    return;
  }
  if (!owner.slots) owner.slots = {};
  owner.slots[slot] = clean;
};

/** Shared placement checks for moving an entity into a slot. */
const checkPlacement = (
  document: OcstateDocument,
  entityId: string,
  toOwnerId: string,
  slot: string,
): OcstateIntentResult | null => {
  if (!entityOf(document, entityId)) {
    return fail('entity-missing', entityId + ' does not exist');
  }
  if (!entityOf(document, toOwnerId)) {
    return fail('entity-missing', toOwnerId + ' does not exist');
  }
  if (!logicalSlots(document, toOwnerId).includes(slot)) {
    return fail('slot-unknown', 'There is no slot ' + slot + ' on ' + toOwnerId);
  }
  if (document.root === entityId) {
    return fail('root', entityId + ' is the root and cannot go into a slot');
  }
  if (entityId === toOwnerId || containsDeep(document, entityId, toOwnerId)) {
    return fail('cycle', toOwnerId + ' contains this entity and cannot go inside it');
  }
  return null;
};

export const applyOcstateIntent = (
  source: OcstateDocument,
  intent: OcstateIntent,
): OcstateIntentResult => {
  if (intent.type === 'select-entity') {
    if (intent.entityId !== null && !entityOf(source, intent.entityId)) {
      return fail('entity-missing', intent.entityId + ' does not exist');
    }
    return { ok: true, document: cloneDocument(source) };
  }
  const document = cloneDocument(source);
  switch (intent.type) {
    case 'set-face': {
      const entity = entityOf(document, intent.entityId);
      if (!entity) return fail('entity-missing', intent.entityId + ' does not exist');
      const object = ownEntry(document.objects, entity.object);
      if (!object) return fail('object-missing', 'Object ' + String(entity.object ?? '') + ' does not exist');
      if (!ownEntry(object.faces, intent.face)) {
        return fail('face-unknown', 'There is no face ' + intent.face);
      }
      entity.face = intent.face;
      return { ok: true, document };
    }
    case 'set-rotation': {
      const entity = entityOf(document, intent.entityId);
      if (!entity) return fail('entity-missing', intent.entityId + ' does not exist');
      if (!Number.isFinite(intent.degrees)) {
        return fail('rotation-invalid', 'Rotation must be a number');
      }
      if (intent.degrees === 0) delete entity.rotation;
      else entity.rotation = intent.degrees;
      return { ok: true, document };
    }
    case 'set-slot-contents': {
      const ids = intent.entityIds.filter((id) => id.length > 0);
      if (new Set(ids).size !== ids.length) {
        return fail('duplicate', 'An entity is listed twice in ' + intent.slot);
      }
      for (const id of ids) {
        const bad = checkPlacement(document, id, intent.ownerId, intent.slot);
        if (bad) return bad;
      }
      if (!entityOf(document, intent.ownerId)) {
        return fail('entity-missing', intent.ownerId + ' does not exist');
      }
      if (!logicalSlots(document, intent.ownerId).includes(intent.slot)) {
        return fail('slot-unknown', 'There is no slot ' + intent.slot + ' on ' + intent.ownerId);
      }
      for (const id of ids) removeFromAllSlots(document, id);
      setSlotList(document, intent.ownerId, intent.slot, ids);
      return { ok: true, document };
    }
    case 'move-entity': {
      const bad = checkPlacement(document, intent.entityId, intent.toOwnerId, intent.slot);
      if (bad) return bad;
      const owner = entityOf(document, intent.toOwnerId) as OcstateEntity;
      const current = owner.slots?.[intent.slot] ?? [];
      const alreadyHere = current.includes(intent.entityId);
      removeFromAllSlots(document, intent.entityId);
      const next = [...(entityOf(document, intent.toOwnerId)?.slots?.[intent.slot] ?? [])];
      if (alreadyHere && intent.index === undefined) {
        const at = current.indexOf(intent.entityId);
        next.splice(Math.min(at, next.length), 0, intent.entityId);
      } else {
        const at = intent.index === undefined ? next.length : Math.max(0, Math.min(intent.index, next.length));
        next.splice(at, 0, intent.entityId);
      }
      setSlotList(document, intent.toOwnerId, intent.slot, next);
      return { ok: true, document };
    }
    case 'remove-from-slot': {
      const owner = entityOf(document, intent.ownerId);
      if (!owner) return fail('entity-missing', intent.ownerId + ' does not exist');
      if (!logicalSlots(document, intent.ownerId).includes(intent.slot)) {
        return fail('slot-unknown', 'There is no slot ' + intent.slot + ' on ' + intent.ownerId);
      }
      const ids = (owner.slots?.[intent.slot] ?? []).filter((id) => id !== intent.entityId);
      setSlotList(document, intent.ownerId, intent.slot, ids);
      return { ok: true, document };
    }
    case 'reorder-slot-entity': {
      const owner = entityOf(document, intent.ownerId);
      if (!owner) return fail('entity-missing', intent.ownerId + ' does not exist');
      const ids = [...(owner.slots?.[intent.slot] ?? [])];
      const at = ids.indexOf(intent.entityId);
      if (at < 0) return fail('entity-missing', intent.entityId + ' does not exist');
      const to = intent.direction === 'up' ? at - 1 : at + 1;
      if (to < 0 || to >= ids.length) return { ok: true, document };
      const other = ids[to] as string;
      ids[to] = intent.entityId;
      ids[at] = other;
      setSlotList(document, intent.ownerId, intent.slot, ids);
      return { ok: true, document };
    }
    case 'set-slot-arrange': {
      const object = ownEntry(document.objects, intent.object);
      if (!object) return fail('object-missing', 'Object ' + intent.object + ' does not exist');
      const face = ownEntry(object.faces, intent.face);
      if (!face) return fail('face-unknown', 'There is no face ' + intent.face);
      const slot = ownEntry(face.layout, intent.slot);
      if (!slot) return fail('slot-unknown', 'There is no slot ' + intent.slot + ' on ' + intent.face);
      if (intent.arrange === 'row') slot.arrange = 'row';
      else delete slot.arrange;
      return { ok: true, document };
    }
    default:
      return fail('conflict', 'Unknown intent');
  }
};

export const hasOcstateSlot = (document: OcstateDocument, ownerId: string, slot: string): boolean =>
  logicalSlots(document, ownerId).includes(slot) && hasOwn(entityOf(document, ownerId)?.slots ?? {}, slot);

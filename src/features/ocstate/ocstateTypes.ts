/**
 * `.ocstate` Board Studio contract (Wave 4a).
 *
 * The native shell owns the document. TSX only receives the narrow read-only
 * projections below and answers with structured intents through
 * `OcstateStudioPorts`; it never mirrors or mutates the document itself
 * (FINAL_ARCHITECTURE §2.2). The shell stamps each intent with
 * `(session_id, session_epoch, base_rev, client_seq)` before dispatch.
 *
 * Persisted shape parity (PARITY_INVENTORY §2.3): names match
 * `/^[A-Za-z0-9_-]+$/`; rotation `0` deletes the field; `.ocstate` text ends
 * with one LF (writer side, native); unknown fields survive (native splice).
 */

export const OCSTATE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
export const isOcstateName = (name: string): boolean => OCSTATE_NAME_PATTERN.test(name);

export type OcstateArrange = 'stack' | 'row';

/** Persisted layout rectangle of one logical slot on one face of an object. */
export interface OcstateLayoutSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  arrange?: OcstateArrange;
}

export interface OcstateFace {
  w: number;
  h: number;
  image?: string;
  layout?: Record<string, OcstateLayoutSlot>;
}

export interface OcstateObject {
  slots?: Record<string, object>;
  faces?: Record<string, OcstateFace>;
}

export interface OcstateEntity {
  object?: string;
  face?: string;
  /** Absent means 0; writing 0 deletes the key again. */
  rotation?: number;
  slots?: Record<string, string[]>;
}

export interface OcstateDocument {
  format: 'ocstate';
  version: 1;
  root?: string;
  objects: Record<string, OcstateObject>;
  entities: Record<string, OcstateEntity>;
}

// --- Narrow read-only projections (Rust -> TSX lane 1) ---

export interface OcstateLayoutSlotProjection {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  arrange: OcstateArrange;
}

export interface OcstateFaceProjection {
  name: string;
  w: number;
  h: number;
  image?: string;
  layout: OcstateLayoutSlotProjection[];
}

export interface OcstateObjectProjection {
  name: string;
  /** Logical slot names in document order. */
  slots: string[];
  faces: OcstateFaceProjection[];
}

export interface OcstateSlotContentsProjection {
  name: string;
  entityIds: string[];
  /** True when the current face layout does not draw this slot. */
  hidden: boolean;
  arrange: OcstateArrange;
}

export interface OcstateEntityProjection {
  id: string;
  object?: string;
  /** Requested face (may be stale); `resolvedFace` is what the stage draws. */
  face?: string;
  resolvedFace?: string;
  rotation: number;
  /** False when rotation is absent or 0 (0 deletes the persisted field). */
  hasRotationField: boolean;
  slots: OcstateSlotContentsProjection[];
}

export interface OcstateSceneSlotProjection {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  arrange: OcstateArrange;
  children: OcstateSceneNodeProjection[];
}

/** Millimetre scene node; coordinates are relative to the parent slot. */
export interface OcstateSceneNodeProjection {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  image?: string;
  /** Resolved by the shell/ports; empty when the face has no image. */
  imageSrc?: string;
  placeholder: boolean;
  slots: OcstateSceneSlotProjection[];
}

export type OcstateIssueSeverity = 'error' | 'warning';

export interface OcstateIssueProjection {
  code: string;
  entity?: string;
  name?: string;
  message: string;
  severity: OcstateIssueSeverity;
}

/** Serializable tree shape; the editor adapts it to `OcNodeCollection`. */
export interface OcstateTreeProjection {
  rootKeys: string[];
  items: Record<string, { label: string; tail?: string; imageSrc?: string }>;
  children: Record<string, string[]>;
}

export interface OcstateReadErrorProjection {
  code: 'invalid-json' | 'invalid-document' | 'invalid-name';
  message: string;
}

export interface OcstateProjection {
  /** Monotonic string revision of this projection (lane-1 `rev`). */
  rev: string;
  fileName?: string;
  root: OcstateSceneNodeProjection | null;
  entities: OcstateEntityProjection[];
  objects: OcstateObjectProjection[];
  tree: OcstateTreeProjection;
  issues: OcstateIssueProjection[];
  /** Set when the stored text could not be read at all. */
  readError?: OcstateReadErrorProjection;
  selectedEntityId?: string | null;
}

// --- Structured intents (TSX -> Rust lane 2) ---

export type OcstateIntent =
  | { type: 'select-entity'; entityId: string | null }
  | { type: 'set-face'; entityId: string; face: string }
  /** Degrees; `0` means "delete the rotation field", never write 0. */
  | { type: 'set-rotation'; entityId: string; degrees: number }
  | { type: 'set-slot-contents'; ownerId: string; slot: string; entityIds: readonly string[] }
  | { type: 'move-entity'; entityId: string; toOwnerId: string; slot: string; index?: number }
  | { type: 'remove-from-slot'; ownerId: string; slot: string; entityId: string }
  | { type: 'reorder-slot-entity'; ownerId: string; slot: string; entityId: string; direction: 'up' | 'down' }
  | { type: 'set-slot-arrange'; object: string; face: string; slot: string; arrange: OcstateArrange };

export type OcstateIntentErrorCode =
  | 'entity-missing'
  | 'object-missing'
  | 'face-unknown'
  | 'rotation-invalid'
  | 'slot-unknown'
  | 'duplicate'
  | 'cycle'
  | 'root'
  | 'conflict';

export type OcstateIntentAck =
  | { status: 'committed'; rev: string }
  | { status: 'queued'; rev?: string }
  | { status: 'rejected'; code: OcstateIntentErrorCode; message: string };

export interface OcstateStudioPorts {
  /** Single structured dispatch; the shell stamps rev/seq and splices natively. */
  dispatch: (intent: OcstateIntent) => OcstateIntentAck;
  /** Resolve a face image path stored in the document to a displayable src. */
  resolveImageSrc?: (path: string, entityId: string) => string | undefined;
}

export const hasOwn = (source: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(source, key);

export const ownEntry = <T>(source: Record<string, T> | undefined, key: unknown): T | undefined =>
  source && typeof key === 'string' && hasOwn(source, key) ? source[key] : undefined;

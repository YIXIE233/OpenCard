import { t } from '../../foundation/i18n';
import { landingFromRatio, nodeDragCurve } from './ocNode';
import type {
  OcNodeCollection, OcNodeDropRule, OcNodeKey, OcNodeLanding, OcTreeEntry,
} from './ocNode';
import type { OcTreeDragPreviewState } from './OcTreeDragPreview';

export interface ResolvedLanding {
  landing: OcNodeLanding; allowed: boolean; label: string; deniedReason?: string;
}
export interface DragOverLike { y: number; height: number }

export function dragKeysFor(data: OcNodeCollection, value: unknown): OcNodeKey[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const keys = value.filter((v): v is string => typeof v === 'string');
  const ok = keys.length > 0 && keys.every(k => {
    const item = data.items.get(k);
    return Boolean(item?.draggable && !item.disabled);
  });
  return ok ? keys : null;
}

export function dragValueFor(
  data: OcNodeCollection, selectedKeys: readonly OcNodeKey[], entry: OcTreeEntry,
): OcNodeKey[] | undefined {
  const item = entry.item;
  if (!item.draggable || item.disabled) return undefined;
  if (selectedKeys.includes(entry.key)) {
    const picked = selectedKeys.filter(k => {
      const pickedItem = data.items.get(k);
      return Boolean(pickedItem?.draggable && !pickedItem.disabled);
    });
    if (picked.length) return picked;
  }
  return [entry.key];
}

export function resolveLandingFor(
  rule: OcNodeDropRule | undefined, keys: readonly OcNodeKey[], landing: OcNodeLanding,
): ResolvedLanding {
  if (!rule) return { landing, allowed: true, label: '' };
  const plan = rule({ ...landing, keys });
  if (!plan) return { landing, allowed: false, label: '', deniedReason: t('app.menu.dropDenied') };
  if ('denied' in plan) return { landing, allowed: false, label: '', deniedReason: plan.denied };
  return { landing: plan.landing ?? landing, allowed: true, label: plan.label };
}

export function canDropForRule(
  rule: OcNodeDropRule | undefined, data: OcNodeCollection, targetKey: OcNodeKey | null,
): (value: unknown) => boolean {
  return value => {
    const keys = dragKeysFor(data, value);
    if (!keys) return false;
    if (!rule) return true;
    return (['before', 'inside', 'after'] as const).some(position =>
      resolveLandingFor(rule, keys, { targetKey, position }).allowed);
  };
}

export function landingFromDragEvent(targetKey: OcNodeKey | null, e: DragOverLike): OcNodeLanding {
  return { targetKey, position: landingFromRatio(e.height > 0 ? e.y / e.height : 0.5) };
}

export function previewStateFor(
  data: OcNodeCollection, keys: readonly OcNodeKey[], resolved: ResolvedLanding, x: number, y: number,
): OcTreeDragPreviewState {
  const first = keys[0] ? data.items.get(keys[0]) : undefined;
  const curve = nodeDragCurve({ x: Math.max(0, x - 120), y }, { x, y });
  return {
    visual: first?.visual ?? null, label: first?.label ?? '',
    count: keys.length, allowed: resolved.allowed, x, y,
    planLabel: resolved.label || undefined, deniedReason: resolved.deniedReason,
    middle: curve.middle,
  };
}

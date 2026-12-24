import type { IconTone } from '../base/OcIcon';
import type { ViewProps } from 'nsh';
export type ActionButtonSize = 'sm' | 'md' | 'lg';
export type ActionButtonVariant = 'solid' | 'soft' | 'ghost' | 'outline';
export interface OcActionDefinition {
  testID?: string;
  type?: 'action'; key: string; icon?: string; iconTone?: IconTone;
  thumbnailStyle?: ViewProps['style']; thumbnailLabel?: string; title?: string;
  badge?: number; badgeLabel?: string; shortcut?: readonly string[];
  disabled?: boolean; disabledReason?: string;
  children?: readonly OcActionMenuEntry[] | (() => readonly OcActionMenuEntry[]);
  alwaysVisible?: boolean; active?: boolean;
}
export interface OcActionDivider { type: 'divider'; key: string }
export type OcActionMenuEntry = OcActionDefinition | OcActionDivider;
export interface OcActionInputItem {
  testID?: string;
  type: 'input'; key: string; value: string; title: string; placeholder?: string;
  width: number; live?: boolean; autofocus?: boolean; commitOnBlur?: boolean;
}
export type OcActionBarItem = OcActionMenuEntry | OcActionInputItem | string;
export interface OcActionChangePayload { key: string; value: string }
export interface OcActionSelectPayload { key: string; rootKey?: string }
export function actionChildren(action: OcActionDefinition): readonly OcActionMenuEntry[] {
  return typeof action.children === 'function' ? action.children() : action.children ?? [];
}
export function hasActionChildren(action: OcActionDefinition): boolean {
  return typeof action.children === 'function' || Boolean(action.children?.length);
}
type FoldInput = OcActionBarItem | { type: 'badge' };
export type FoldedActionBar<T extends FoldInput = OcActionBarItem> = { visible: T[]; overflow: OcActionMenuEntry[] };
function isDivider(item: FoldInput | undefined): item is OcActionDivider {
  return typeof item === 'object' && item !== null && (item as { type?: string }).type === 'divider';
}
export function isAction(item: FoldInput): item is OcActionDefinition {
  return typeof item !== 'string' && ((item as { type?: string }).type === undefined || (item as { type?: string }).type === 'action');
}
export function isFoldableAction(item: FoldInput): item is OcActionDefinition {
  return isAction(item) && !item.alwaysVisible;
}
export function budgetKeep(items: readonly FoldInput[], budget: number): number {
  const foldable = items.filter(isFoldableAction).length;
  return foldable <= budget ? foldable : Math.max(0, budget - 1);
}
export function foldActionBar<T extends FoldInput>(items: readonly T[], keep: number): FoldedActionBar<T> {
  const visible: T[] = []; const overflow: OcActionMenuEntry[] = []; let kept = 0;
  for (const item of items) {
    const folding = kept >= keep;
    if (isFoldableAction(item)) { if (folding) overflow.push(item); else { visible.push(item); kept += 1; } }
    else if (isDivider(item) && folding) overflow.push(item);
    else visible.push(item);
  }
  return { visible: trimDividers(visible), overflow: trimDividers(overflow) };
}
export function actionContains(entry: OcActionMenuEntry, key: string): boolean {
  if (entry.key === key) return true;
  return entry.type !== 'divider' && actionChildren(entry).some(child => actionContains(child, key));
}
function trimDividers<T extends FoldInput>(items: T[]): T[] {
  const out = [...items];
  while (isDivider(out[0])) out.shift();
  while (isDivider(out[out.length - 1])) out.pop();
  return out.filter((item, index) => !(isDivider(item) && isDivider(out[index - 1])));
}
// Node tail (shared/ui/node/node.types subset)
export interface OcNodeBadge { type: 'badge'; icon: string; tone?: IconTone; label: string }
export type OcNodeAction = OcActionDefinition;
export type OcNodeTailPart = string | OcNodeBadge | OcNodeAction;
export function normalizeNodeTail(tail: OcNodeTailPart | readonly OcNodeTailPart[] | undefined): readonly OcNodeTailPart[] {
  if (!tail) return [];
  return Array.isArray(tail) ? tail : [tail as OcNodeTailPart];
}
export function isNodeTailAction(part: OcNodeTailPart): part is OcNodeAction {
  return typeof part !== 'string' && part.type !== 'badge';
}

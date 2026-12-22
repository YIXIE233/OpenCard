import { signal } from 'nsh';
import type { Bounds, ContextMenuEvent, KeyEvent, Point, ViewRef } from 'nsh';
import type { OcViewProps } from '../base/control';
import type { OcActionMenuEntry } from './actionTypes';
import { OcActionMenu } from './OcActionMenu';
import { OcOverlayMarker } from './OcOverlayMarker';

export type OcContextMenuAnchor = Point | Bounds | ViewRef | null;

export interface OcContextMenuBinding {
  open: () => boolean;
  items: () => readonly OcActionMenuEntry[];
  anchor: () => OcContextMenuAnchor;
  close: (restoreFocus?: boolean) => void;
  select: (key: string) => void;
  trigger: (e: ContextMenuEvent, resolveItems: () => readonly OcActionMenuEntry[], onSelect: (key: string) => void) => void;
  triggerAt: (anchor: OcContextMenuAnchor, resolveItems: () => readonly OcActionMenuEntry[], onSelect: (key: string) => void) => void;
}

export function useOcContextMenu(): OcContextMenuBinding {
  const open = signal(false);
  const items = signal<readonly OcActionMenuEntry[]>([]);
  const anchor = signal<OcContextMenuAnchor>(null);
  let handler: ((key: string) => void) | null = null;

  const close = () => { open.set(false); handler = null; };
  const select = (key: string) => {
    const selected = handler;
    close();
    selected?.(key);
  };
  const triggerAt = (
    a: OcContextMenuAnchor,
    resolveItems: () => readonly OcActionMenuEntry[],
    onSelect: (key: string) => void,
  ) => {
    const next = resolveItems();
    if (!next.length) return;
    items.set(next);
    anchor.set(a);
    handler = onSelect;
    open.set(true);
  };
  const trigger = (
    e: ContextMenuEvent,
    resolveItems: () => readonly OcActionMenuEntry[],
    onSelect: (key: string) => void,
  ) => {
    triggerAt({ x: e.pagePosition.x, y: e.pagePosition.y }, resolveItems, onSelect);
  };
  return { open, items, anchor, close, select, trigger, triggerAt };
}

export function ocContextMenuViewProps(
  binding: OcContextMenuBinding,
  resolveItems: () => readonly OcActionMenuEntry[],
  onSelect: (key: string) => void,
  keyboardAnchor?: () => OcContextMenuAnchor,
) {
  return {
    onContextMenu: (e: ContextMenuEvent) => binding.trigger(e, resolveItems, onSelect),
    onKeyDown: (e: KeyEvent) => {
      if (e.key === 'Escape') {
        if (binding.open()) binding.close(true);
        return;
      }
      const isMenuKey = e.key === 'ContextMenu' || (e.key === 'F10' && e.modifiers.shift);
      if (!isMenuKey) return;
      const a = keyboardAnchor ? keyboardAnchor() : { x: 0, y: 0 };
      binding.triggerAt(a, resolveItems, onSelect);
    },
  };
}

export interface OcContextMenuProps extends OcViewProps {
  menu?: OcContextMenuBinding;
  open?: boolean;
  items?: readonly OcActionMenuEntry[];
  anchor?: OcContextMenuAnchor;
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end' | 'right-start' | 'left-start' | 'top' | 'bottom' | 'left' | 'right';
  group?: string;
  overlayKey?: string;
  maxHeight?: number;
  onSelect?: (key: string) => void;
  onClose?: (restoreFocus: boolean) => void;
}

function normalizeAnchor(a: OcContextMenuAnchor) {
  if (a && typeof a === 'object' && 'origin' in a && 'size' in a) {
    const b = a as Bounds;
    return { x: b.origin.x, y: b.origin.y, width: b.size.width, height: b.size.height };
  }
  if (a && 'x' in a) return { x: a.x, y: a.y, width: 0, height: 0 };
  return a;
}

export function OcContextMenu(props: OcContextMenuProps) {
  const binding = props.menu;
  const isOpen = () => binding ? binding.open() : !!props.open;
  const items = () => binding ? binding.items() : props.items ?? [];
  const anchor = () => normalizeAnchor(binding ? binding.anchor() : props.anchor ?? null);

  const closeAll = (restoreFocus: boolean) => {
    if (binding) binding.close(restoreFocus);
    props.onClose?.(restoreFocus);
  };
  const handleSelect = (key: string) => {
    if (binding) { binding.select(key); return; }
    closeAll(false);
    props.onSelect?.(key);
  };

  return (
    <OcOverlayMarker
      group={props.group ?? 'context-menu'}
      anchor={anchor()}
      placement={props.placement ?? 'bottom-start'}
      maxHeight={props.maxHeight ?? 480}
      open={isOpen()}
      onClose={() => closeAll(false)}
    >
      <OcActionMenu
        actions={items()}
        overlayKey={props.overlayKey ?? props.group ?? 'context-menu'}
        maxHeight={props.maxHeight ?? 480}
        onSelect={handleSelect}
        onClose={closeAll}
      />
    </OcOverlayMarker>
  );
}

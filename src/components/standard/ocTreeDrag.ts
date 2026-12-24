import { cleanup, context, effect, signal } from 'nsh';
import type { GestureResponderEvent, ScrollRef, ViewRef } from 'nsh';
import { windowState } from 'nsh/desktop';
import { edgeScrollSpeed, landingFromRatio } from './ocNode';
import type {
  OcDragPoint, OcNode, OcNodeCollection, OcNodeDropRule, OcNodeKey, OcNodeLanding, OcNodeMoveEvent, OcTreeEntry, OcTreeStructure,
} from './ocNode';

export const useTreeDragHints = context<() => boolean>(() => true);

export interface ResolvedLanding {
  landing: OcNodeLanding; allowed: boolean; label: string;
}

export function resolveLandingFor(
  rule: OcNodeDropRule | undefined, keys: readonly OcNodeKey[], landing: OcNodeLanding,
): ResolvedLanding {
  if (!rule) return { landing, allowed: true, label: '' };
  const plan = rule({ ...landing, keys });
  if (!plan || 'denied' in plan) return { landing, allowed: false, label: plan?.denied ?? '' };
  return { landing: plan.landing ?? landing, allowed: true, label: plan.label };
}

export function landingFromDragEvent(targetKey: OcNodeKey | null, e: { y: number; height: number }): OcNodeLanding {
  return { targetKey, position: targetKey !== null && e.height > 0 ? landingFromRatio(e.y / e.height) : 'inside' };
}

export interface OcTreeDragPreviewState {
  source: string;
  node: OcNode;
  count: number;
  label: string;
  allowed: boolean;
  above: boolean;
  from?: OcDragPoint;
  to: OcDragPoint;
  closing?: 'drop' | 'cancel';
}

interface TreeDragOptions {
  data(): OcNodeCollection;
  structure(): OcTreeStructure;
  selectedKeys(): readonly OcNodeKey[];
  row(key: string): ViewRef | undefined;
  pitch(): number;
  viewportH(): number;
  scrollTop(): number;
  scroll(): ScrollRef | null;
  dropRule(): OcNodeDropRule | undefined;
  move(event: OcNodeMoveEvent): void;
}

interface Press {
  source: string;
  id: number;
  origin: OcDragPoint;
  pointer: OcDragPoint;
  offset: number;
  box?: { left: number; right: number; top: number; height: number };
  keys?: readonly string[];
}

// One tree owns the pointer through release. NSH's generic drag destinations lose the preview
// outside the tree and auto-scroll a fixed 16 DIP band, not the original row-height ramp.
export function useTreeDrag(options: TreeDragOptions) {
  const preview = signal<OcTreeDragPreviewState | null>(null);
  const active = signal<{ source: string; keys: readonly string[] } | null>(null);
  const landing = signal<OcNodeLanding | null>(null);
  let press: Press | undefined;
  let hovered: OcNodeLanding | null = null;
  let frame: number | undefined;
  let speed = 0;
  let previous = 0;
  let suppressed = false;
  const draggable = (key: string) => {
    const node = options.data().items.get(key);
    return !!node?.draggable && !node.disabled;
  };

  function finish(release: boolean) {
    const keys = press?.keys;
    press = undefined;
    cancelAnimationFrame(frame);
    frame = undefined;
    if (!keys) return;
    const target = release && keys.every(draggable) ? landing() : null;
    const p = preview();
    hovered = null;
    active.set(null);
    landing.set(null);
    preview.set(p?.from ? { ...p, closing: target ? 'drop' : 'cancel' } : null);
    if (target) options.move({ keys, ...target });
  }

  // Schedule only while the gesture can actually scroll. onScroll re-hits the stationary
  // pointer for both these steps and wheel input, without a second native DnD scroller.
  function scrollFrame(now: number) {
    frame = undefined;
    if (!press?.keys) return;
    const step = Math.round(speed * (now - previous));
    previous = now;
    if (step) options.scroll()?.scrollTo({ y: Math.max(0, options.scrollTop() + step), animated: false });
    frame = requestAnimationFrame(scrollFrame);
  }

  function resolve() {
    if (!press?.keys || !press.box) return;
    const { source, keys, origin, pointer, box } = press;
    const node = options.data().items.get(source);
    if (!node) return finish(false);
    const scroll = options.scrollTop();
    const bottom = box.top + options.viewportH();
    const aligned = pointer.x >= box.left && pointer.x <= box.right;
    const pitch = options.pitch();
    let next: OcNodeLanding | null = null;
    if (aligned && pointer.y >= box.top && pointer.y < bottom) {
      const contentY = pointer.y - box.top + scroll;
      const entry = options.structure().entries[Math.floor(contentY / pitch)];
      next = landingFromDragEvent(entry?.key ?? null, { y: contentY % pitch, height: pitch });
    }
    let label = preview()?.label ?? '';
    if (next?.targetKey !== hovered?.targetKey || next?.position !== hovered?.position) {
      hovered = next;
      const plan = next && resolveLandingFor(options.dropRule(), keys, next);
      label = plan?.label ?? '';
      landing.set(plan?.allowed ? plan.landing : null);
    }
    const from = { x: origin.x, y: Math.max(box.top, Math.min(bottom, origin.y + press.offset - scroll)) };
    preview.set({
      source, node, count: keys.length, allowed: !!landing(), label, above: pointer.y < from.y, to: pointer,
      from: Math.hypot(from.x - pointer.x, from.y - pointer.y) < box.height / 2 ? undefined : from,
    });
    speed = aligned ? edgeScrollSpeed(pointer.y, box.top, bottom, box.height) : 0;
    const max = options.structure().entries.length * pitch - options.viewportH();
    if (!options.scroll() || !(speed < 0 ? scroll > 0 : speed > 0 && scroll < max)) {
      cancelAnimationFrame(frame);
      frame = undefined;
    } else if (frame === undefined) {
      previous = performance.now();
      frame = requestAnimationFrame(scrollFrame);
    }
  }

  function start(entry: OcTreeEntry, e: GestureResponderEvent) {
    const row = options.row(entry.key);
    if (!row || !draggable(entry.key) || e.touches.length > 1) return;
    const origin = { x: e.pageX, y: e.pageY };
    const current: Press = { id: e.identifier, source: entry.key, origin, pointer: origin, offset: options.scrollTop() };
    press = current;
    void row.measure().then(result => {
      if (press !== current) return;
      if (!result || options.row(entry.key) !== row) return finish(false);
      const { pagePosition, bounds } = result;
      current.box = {
        left: pagePosition.x, right: pagePosition.x + bounds.size.width,
        top: pagePosition.y - entry.index * options.pitch() + current.offset, height: bounds.size.height,
      };
      resolve();
    }, () => { if (press === current) finish(false); });
  }

  function move(e: GestureResponderEvent) {
    if (!press || press.id !== e.identifier) return;
    const { source, origin } = press;
    if (!press.keys) {
      if (Math.hypot(e.pageX - origin.x, e.pageY - origin.y) < 4 || !draggable(source)) return;
      const selected = options.selectedKeys();
      press.keys = selected.includes(source) ? selected.filter(draggable) : [source];
      suppressed = true;
      preview.set(null);
      active.set({ source, keys: press.keys });
    }
    press.pointer = { x: e.pageX, y: e.pageY };
    resolve();
  }

  function cancelAfterUpdate() {
    const owner = press;
    queueMicrotask(() => { if (owner && owner === press) finish(false); });
  }
  effect(() => {
    const drag = active();
    if (!drag) return;
    if (!options.structure().indexByKey.has(drag.source) || !drag.keys.every(draggable)) cancelAfterUpdate();
  });
  let focused = false;
  effect(() => {
    const next = !!windowState()?.focused;
    if (focused && !next) cancelAfterUpdate();
    focused = next;
  });
  cleanup(() => { press = undefined; cancelAnimationFrame(frame); });
  return {
    start, active, landing, preview, resolve, suppressesClick: () => suppressed, cancel: () => finish(false),
    events: {
      onTouchStartCapture: () => { suppressed = false; },
      onTouchMove: move,
      onTouchEnd: (e: GestureResponderEvent) => { if (e.identifier === press?.id) finish(true); },
      onTouchCancel: () => finish(false),
    },
  };
}

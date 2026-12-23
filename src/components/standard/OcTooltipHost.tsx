import { cleanup, context, createAnimatedValue, Overlay, signal, View, windowSize } from 'nsh';
import { OcMotion } from '../../theme/OcMotion';
import type { Bounds, JSX, Point, ViewRef } from 'nsh';
import {
  resolveTooltipPosition, TOOLTIP_EDGE_PADDING, TOOLTIP_GAP, TOOLTIP_GROUP_BRIDGE_MS, TOOLTIP_POINTER_DELAY_MS, TooltipStateMachine,
} from '../../foundation/tooltipState';
import type { TooltipPlacement, TooltipStateSnapshot, TooltipTarget } from '../../foundation/tooltipState';
import { overlayScope } from '../../foundation/overlayScope';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';

export type OcTooltipAnchor = ViewRef | Point | Bounds | (() => Point | Bounds | ViewRef | null) | null;

export interface OcTooltipController {
  machine: TooltipStateMachine;
  subscribe?: (listener: () => void) => () => void;
  anchor?: (id: string) => OcTooltipAnchor;
  registerAnchor: (id: string, get: () => OcTooltipAnchor) => () => void;
  unregisterAnchor: (id: string) => void;
  enter: (target: TooltipTarget, now?: number, anchor?: () => OcTooltipAnchor) => void;
  leave: (now?: number, nextGroupId?: string) => void;
  focus: (target: TooltipTarget, anchor?: () => OcTooltipAnchor, now?: number) => void;
  escape: () => void;
}

export function createOcTooltipController(machine = new TooltipStateMachine()): OcTooltipController {
  const anchors = new Map<string, () => OcTooltipAnchor>();
  const listeners = new Set<() => void>();
  let timer: number | undefined;
  let temporary: { id: string; get: () => OcTooltipAnchor } | undefined;
  const notify = () => { for (const listener of listeners) listener(); };
  const schedule = (now: number, delay = 0) => {
    if (timer !== undefined) clearTimeout(timer);
    if (delay) timer = setTimeout(() => {
      timer = undefined;
      machine.advance(now + delay);
      notify();
    }, delay);
    notify();
  };
  return {
    machine,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          if (timer !== undefined) clearTimeout(timer);
          temporary = undefined;
          machine.escape();
        }
      };
    },
    anchor(id) { return temporary?.id === id ? temporary.get() : anchors.get(id)?.() ?? null; },
    registerAnchor(id, get) {
      anchors.set(id, get);
      return () => { if (anchors.get(id) === get) this.unregisterAnchor(id); };
    },
    unregisterAnchor(id) {
      anchors.delete(id);
      if (machine.snapshot.target?.id === id) this.escape();
    },
    enter(target, now = performance.now(), anchor) {
      temporary = anchor && { id: target.id, get: anchor };
      machine.pointerEnter(target, now);
      schedule(now, machine.snapshot.pending ? TOOLTIP_POINTER_DELAY_MS : 0);
    },
    leave(now = performance.now(), nextGroupId) {
      const target = machine.snapshot.target;
      machine.pointerLeave(now, nextGroupId ?? target?.groupId ?? target?.id);
      schedule(now, machine.snapshot.visible ? TOOLTIP_GROUP_BRIDGE_MS : 0);
    },
    focus(target, anchor, now = performance.now()) {
      temporary = anchor && { id: target.id, get: anchor };
      machine.focus(target, undefined, now);
      schedule(now);
    },
    escape() { temporary = undefined; machine.escape(); schedule(0); },
  };
}

export const globalTooltip = createOcTooltipController();
export const useOcTooltip = context<{ controller: OcTooltipController; root?: string } | null>(null);
function isViewRef(a: unknown): a is ViewRef {
  return !!a && typeof a === 'object' && 'measure' in (a as object) && 'focus' in (a as object);
}
function resolveRaw(a: OcTooltipAnchor): Point | Bounds | ViewRef | null {
  return typeof a === 'function' ? a() : a ?? null;
}

export interface OcTooltipHostProps extends OcViewProps {
  controller?: OcTooltipController;
  machine?: TooltipStateMachine;
  overlayRootId?: string;
  maxWidth?: number;
  getAnchor?: (target: TooltipTarget) => OcTooltipAnchor;
  children?: JSX.Element;
}

export function OcTooltipHost(props: OcTooltipHostProps) {
  const theme = useOcTheme();
  const controller = props.controller ?? (props.machine ? createOcTooltipController(props.machine) : globalTooltip);
  const machine = controller.machine;
  const snap = signal(machine.snapshot, { equals: (a, b) =>
    a.target === b.target && a.text === b.text && a.visible === b.visible && a.instant === b.instant && a.pending === b.pending });
  const fade = createAnimatedValue(1);
  let alive = true;
  cleanup(() => { alive = false; });
  const refresh = () => queueMicrotask(() => {
    if (!alive) return;
    const next = machine.snapshot;
    if (next.visible && (!snap().visible || next.target !== snap().target)) {
      const duration = next.instant ? 0 : theme.duration(theme.number('duration'));
      fade.set(duration ? 0 : 1);
      if (duration) void fade.timing(1, { duration, easing: OcMotion.ease });
    }
    snap.set(next);
  });
  if (controller.subscribe) cleanup(controller.subscribe(refresh));
  const advance = () => { machine.advance(performance.now()); refresh(); };
  cleanup(overlayScope.subscribe(advance));
  if (props.machine || !controller.subscribe) {
    // Compatibility with consumers driving a bare foundation state machine.
    const timer = setInterval(advance, 16);
    cleanup(() => clearInterval(timer));
  }
  const anchorFor = (target: TooltipTarget): OcTooltipAnchor => {
    return controller.anchor?.(target.id) ?? props.getAnchor?.(target) ?? null;
  };
  const maxW = () => props.maxWidth ?? 280;
  const render = (s: TooltipStateSnapshot) => {
  if (!s.visible || !s.target || !s.text || s.target.overlayRootId !== props.overlayRootId) return null;
  const raw = resolveRaw(anchorFor(s.target));
  const preferred: TooltipPlacement = s.target.placement ?? 'bottom';
  let placement: TooltipPlacement = preferred;
  if (raw && typeof raw === 'object' && 'origin' in raw && 'size' in raw && !isViewRef(raw)) {
    const b = raw as Bounds;
    const rect = {
      left: b.origin.x, top: b.origin.y,
      right: b.origin.x + b.size.width, bottom: b.origin.y + b.size.height,
    };
    const est = { width: Math.min(maxW(), Math.max(48, s.text.length * 7 + 24)), height: 30 };
    const vp = windowSize();
    placement = resolveTooltipPosition(preferred, rect, est, { width: vp.width, height: vp.height }).placement;
  }
  return (
      <Overlay
        anchor={raw} placement={placement} align="center" offset={TOOLTIP_GAP}
        margin={TOOLTIP_EDGE_PADDING} onCancel={() => controller.escape()}
        style={[{ pointerEvents: 'none', zIndex: theme.number('z-tooltip') }, props.style]}
      >
        <View
          testID={props.testID} accessibilityLabel={props.accessibilityLabel} role="text"
          style={{
            backgroundColor: theme.color('bg-raised'), borderWidth: hairline(),
            borderColor: theme.color('border-default'), borderRadius: theme.number('radius-control'),
            boxShadow: theme.token('shadow-lg'), paddingHorizontal: theme.number('space-sm'),
            paddingVertical: theme.number('space-xs'), maxWidth: maxW(), opacity: fade,
          }}
        >
          <OcText size="sm">{s.text}</OcText>
        </View>
      </Overlay>
  );
  };
  return <useOcTooltip.Provider value={{ controller, root: props.overlayRootId }}>
    {props.children}{render(snap())}
  </useOcTooltip.Provider>;
}

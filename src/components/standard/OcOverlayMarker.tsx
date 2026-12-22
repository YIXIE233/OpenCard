import { cleanup, effect, Overlay, signal } from 'nsh';
import type { Align, JSX, Placement, ViewRef } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { activateMarker, deactivateMarker, setGroupContentToken } from '../../foundation/overlayGroups';
import type { OverlayAnchor as FoundationAnchor, OverlayPlacement } from '../../foundation/overlayGroups';
import type { OcViewProps } from '../base/control';
export type OcOverlayAnchor = ViewRef | FoundationAnchor | (() => FoundationAnchor | null) | null;
export interface OcOverlayMarkerProps extends OcViewProps {
  group: string; anchor?: OcOverlayAnchor; owner?: string | null;
  placement?: OverlayPlacement | 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end' | 'right-start' | 'left-start';
  maxHeight?: number; open?: boolean; offset?: number; margin?: number; managed?: boolean;
  onOpenChange?: (open: boolean) => void; onClose?: () => void;
  markerRef?: (handle: OcOverlayMarkerHandle | null) => void;
  children?: JSX.Element;
}
const closers = new Map<string, () => void>();
const managed = new Map<string, { anchor: () => ViewRef | null; close: () => void }>();
export const managedMarker = (id: string) => managed.get(id);
let seq = 0;
function splitPlacement(p?: OcOverlayMarkerProps['placement']): { placement: Placement; align: Align } {
  const v = p ?? 'bottom-start';
  if (v === 'bottom-start') return { placement: 'bottom', align: 'start' };
  if (v === 'bottom-end') return { placement: 'bottom', align: 'end' };
  if (v === 'top-start') return { placement: 'top', align: 'start' };
  if (v === 'top-end') return { placement: 'top', align: 'end' };
  if (v === 'right-start') return { placement: 'right', align: 'start' };
  if (v === 'left-start') return { placement: 'left', align: 'start' };
  if (v === 'top' || v === 'bottom' || v === 'left' || v === 'right') return { placement: v, align: 'center' };
  return { placement: 'bottom', align: 'start' };
}
function isViewRef(a: unknown): a is ViewRef {
  return !!a && typeof a === 'object' && 'measure' in (a as object) && 'focus' in (a as object);
}
export interface OcOverlayMarkerHandle { open(): void; close(): void; toggle(): void }
export function OcOverlayMarker(props: OcOverlayMarkerProps) {
  const theme = useOcTheme();
  const id = 'oc-marker-' + (++seq);
  const visible = signal(false);
  const hide = () => { if (!visible()) return; visible.set(false); props.onOpenChange?.(false); props.onClose?.(); };
  const resolveAnchor = (): FoundationAnchor => {
    const a = props.anchor;
    if (typeof a === 'function') return (a as () => FoundationAnchor | null)() ?? null;
    if (isViewRef(a)) return null; // ViewRef handled natively below; foundation anchor probe handled separately
    return (a as FoundationAnchor) ?? null;
  };
  const hasAnchor = () => {
    const a = props.anchor;
    if (!a) return false;
    if (isViewRef(a)) return true;
    return resolveAnchor() != null;
  };
  const openFn = () => {
    if (!hasAnchor()) return;
    const foundationAnchor: FoundationAnchor = isViewRef(props.anchor) ? null : resolveAnchor();
    const prev = activateMarker(props.group, id, {
      anchor: foundationAnchor, owner: props.owner ?? null,
      placement: (props.placement as OverlayPlacement) ?? 'bottom-start', maxHeight: props.maxHeight,
    });
    if (props.managed) {
      managed.set(id, { anchor: () => isViewRef(props.anchor) ? props.anchor : null, close: closeFn });
      setGroupContentToken(props.group, props.children);
    } else setGroupContentToken(props.group, null);
    visible.set(true); props.onOpenChange?.(true);
    if (prev && prev !== id) closers.get(prev)?.();
  };
  const closeFn = () => {
    if (!visible()) return;
    managed.delete(id);
    deactivateMarker(props.group, id);
    setGroupContentToken(props.group, null);
    hide();
  };
  const handle: OcOverlayMarkerHandle = { open: openFn, close: closeFn, toggle: () => visible() ? closeFn() : openFn() };
  closers.set(id, () => { managed.delete(id); hide(); });
  props.markerRef?.(handle);
  cleanup(() => { closeFn(); closers.delete(id); managed.delete(id); props.markerRef?.(null); });
  effect(() => {
    const next = props.open;
    if (next === undefined) return;
    let stale = false;
    queueMicrotask(() => {
      if (!stale && next !== visible()) { if (next) openFn(); else closeFn(); }
    });
    return () => { stale = true; };
  });
  const nativeAnchor = () => {
    const a = props.anchor;
    if (isViewRef(a)) return a;
    const r = typeof a === 'function' ? (a as () => FoundationAnchor | null)() : (a as FoundationAnchor | null);
    if (r && typeof r === 'object' && 'x' in r && 'width' in r) {
      return { origin: { x: r.x, y: r.y }, size: { width: r.width, height: r.height } };
    }
    return null;
  };
  const pa = () => splitPlacement(props.placement);
  return <>
    {visible() && !props.managed && nativeAnchor() ? <Overlay anchor={nativeAnchor()} placement={pa().placement} align={pa().align}
      offset={props.offset ?? 4} margin={props.margin}
      ref={props.ref} testID={props.testID} accessibilityLabel={props.accessibilityLabel}
      onPressOutside={() => closeFn()} onCancel={() => closeFn()}
      style={[{ zIndex: theme.number('z-popover'), maxHeight: props.maxHeight }, props.style]}>
      <>{props.children}</>
    </Overlay> : null}
  </>;
}

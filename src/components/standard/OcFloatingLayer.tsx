import { cleanup, effect, linkedSignal, Overlay, signal, View } from 'nsh';
import type { Align, Bounds, JSX, Placement, Point, ViewRef } from 'nsh';
import { isOverlayRootActive, overlayScope } from '../../foundation/overlayScope';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';

export type OcFloatingPlacement =
  | 'top' | 'bottom' | 'left' | 'right'
  | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end'
  | 'left-start' | 'left-end' | 'right-start' | 'right-end';
export type OcFloatingAnchor = ViewRef | Point | Bounds | (() => Point | Bounds | ViewRef | null) | null;

export interface OcFloatingLayerProps extends OcViewProps {
  open: boolean;
  anchor?: OcFloatingAnchor;
  /** Overlay root id used for foundation scope gating (Vue: owner element). */
  owner?: string | null;
  placement?: OcFloatingPlacement;
  gap?: number;
  viewportPadding?: number;
  matchAnchorWidth?: boolean;
  maxHeight?: number;
  /**
   * Vue API compat only: an outer container owned mounting. NSH <Overlay>
   * always renders into the native top layer, so this flag is inert.
   */
  inline?: boolean;
  onAfterLeave?: () => void;
  onPressOutside?: (e: { pagePosition: Point }) => void;
  onCancel?: () => void;
  onPosition?: (e: { placement: Placement; bounds: Bounds; available: { width: number; height: number } }) => void;
  children?: JSX.Element;
}

// FloatingUI (side-align) names: NSH takes placement (side) + align separately.
function splitPlacement(p?: OcFloatingPlacement): { placement: Placement; align: Align } {
  const side = (p ?? 'bottom-start').split('-')[0] as Placement;
  const suffix = (p ?? 'bottom-start').split('-')[1];
  const align: Align = suffix === 'start' ? 'start' : suffix === 'end' ? 'end' : 'center';
  const placement: Placement = ['top', 'bottom', 'left', 'right'].includes(side) ? side : 'bottom';
  return { placement, align };
}

function isViewRef(a: unknown): a is ViewRef {
  return !!a && typeof a === 'object' && 'measure' in (a as object) && 'focus' in (a as object);
}

export function OcFloatingLayer(props: OcFloatingLayerProps) {
  const theme = useOcTheme();
  const positioned = linkedSignal<boolean>(() => { void props.open; return false; });
  const rendered = signal(!!props.open);
  const closing = () => !props.open && rendered();
  const availableHeight = signal(props.maxHeight ?? 320);
  const measuredWidth = signal<number | undefined>(undefined);

  const resolveAnchor = (): Point | Bounds | ViewRef | null => {
    const a = props.anchor;
    if (typeof a === 'function') return a();
    return a ?? null;
  };

  // Keep mounted through the fade (Vue Transition after-leave), then notify.
  effect(() => {
    if (props.open) {
      queueMicrotask(() => { if (props.open) rendered.set(true); });
      return;
    }
    if (!closing()) return;
    const timer = setTimeout(() => {
      rendered.set(false);
      props.onAfterLeave?.();
    }, theme.duration(100));
    return () => clearTimeout(timer);
  });

  // matchAnchorWidth: the native overlay does not report the anchor size.
  effect(() => {
    if (!props.open || !props.matchAnchorWidth) return;
    const a = resolveAnchor();
    if (isViewRef(a)) {
      let live = true;
      void a.measure().then(m => { if (live && m) measuredWidth.set(m.bounds.size.width); });
      return () => { live = false; };
    }
  });
  const anchorWidth = () => {
    if (!props.matchAnchorWidth) return;
    const anchor = resolveAnchor();
    if (anchor && 'size' in anchor) return anchor.size.width;
    return isViewRef(anchor) ? measuredWidth() : undefined;
  };

  const pair = () => splitPlacement(props.placement);
  const maxH = () => Math.max(0, Math.min(props.maxHeight ?? 320, availableHeight()));
  const revision = signal(0);
  cleanup(overlayScope.subscribe(() => revision.update(n => n + 1)));
  const scopeVisible = () => { revision(); return !props.owner || isOverlayRootActive(props.owner); };
  return <>{(props.open || rendered()) && scopeVisible() && (
    <Overlay
      anchor={resolveAnchor()} placement={pair().placement} align={pair().align}
      offset={props.gap ?? 4} margin={props.viewportPadding ?? 8} closing={closing()}
      onPressOutside={props.onPressOutside} onCancel={props.onCancel}
      onPosition={e => {
        positioned.set(true);
        availableHeight.set(e.available.height);
        props.onPosition?.(e);
      }}
      style={[{ zIndex: theme.number('z-popover') }, props.style]}
    >
      <View
        testID={props.testID} ref={props.ref} accessibilityLabel={props.accessibilityLabel}
        style={{
          backgroundColor: theme.color('bg-surface'), borderWidth: hairline(),
          borderColor: theme.color('border-default'), borderRadius: theme.number('radius-control'),
          boxShadow: theme.token('shadow-lg'), maxHeight: maxH(), width: anchorWidth(),
          opacity: positioned() && !closing() ? 1 : 0,
          transitionProperty: 'opacity', transitionDuration: theme.duration(100),
        }}
      >
        {props.children}
      </View>
    </Overlay>
  )}</>;
}

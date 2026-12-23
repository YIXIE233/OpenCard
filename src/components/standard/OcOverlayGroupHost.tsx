import { cleanup, Overlay, signal } from 'nsh';
import type { JSX, Placement, Align } from 'nsh';
import {
  deactivateMarker,
  getOverlayGroup,
  subscribeOverlayGroups,
} from '../../foundation/overlayGroups';
import type { OverlayGroupState } from '../../foundation/overlayGroups';
import type { OverlayScopeStack } from '../../foundation/overlayScope';
import { overlayScope } from '../../foundation/overlayScope';
import { useOcTheme } from '../../theme/ThemeProvider';
import { managedMarker } from './OcOverlayMarker';

export interface OcOverlayGroupHostProps {
  group: string;
  scope?: OverlayScopeStack;
  rootId?: string;
  offset?: number;
  margin?: number;
  onClose?: (markerId: string) => void;
}

function anchorOf(anchor: OverlayGroupState['anchor']) {
  const resolved = typeof anchor === 'function' ? anchor() : anchor;
  if (typeof resolved === 'function') return anchorOf(resolved);
  return resolved ? {
    origin: { x: resolved.x, y: resolved.y },
    size: { width: resolved.width, height: resolved.height },
  } : null;
}

function placementOf(value: OverlayGroupState['placement']): [Placement, Align] {
  if (value.endsWith('-start')) return [value.slice(0, value.indexOf('-')) as Placement, 'start'];
  if (value.endsWith('-end')) return [value.slice(0, value.indexOf('-')) as Placement, 'end'];
  return [value as Placement, 'center'];
}

export function OcOverlayGroupHost(props: OcOverlayGroupHostProps) {
  const theme = useOcTheme();
  const scope = props.scope ?? overlayScope;
  const revision = signal(0);
  // Opening/closing a dialog may notify synchronously during NSH reconciliation.
  let alive = true;
  cleanup(() => { alive = false; });
  const refresh = () => queueMicrotask(() => { if (alive) revision.update(n => n + 1); });
  cleanup(subscribeOverlayGroups(refresh));
  cleanup(scope.subscribe(refresh));
  cleanup(() => {
    const state = getOverlayGroup(props.group);
    if (state?.activeMarker) managedMarker(state.activeMarker)?.close();
  });
  const state = () => {
    revision();
    return getOverlayGroup(props.group);
  };
  const close = () => {
    const marker = state()?.activeMarker;
    if (!marker) return;
    const managed = managedMarker(marker);
    if (managed) managed.close();
    else deactivateMarker(props.group, marker);
    props.onClose?.(marker);
  };
  const open = () => {
    const current = state();
    const gate = scope.gate(props.rootId ?? props.group);
    return !!current?.visible && !!current.contentToken && !gate?.inert;
  };
  const position = () => placementOf(state()?.placement ?? 'bottom-start');
  const content = () => state()?.contentToken as JSX.Element | null;
  const anchor = () => managedMarker(state()?.activeMarker ?? '')?.anchor() ?? anchorOf(state()?.anchor ?? null);
  return <>{open() && anchor() ? <Overlay
    anchor={anchor()} placement={position()[0]} align={position()[1]}
    offset={props.offset ?? 4} margin={props.margin}
    onPressOutside={close} onCancel={close}
    style={{ zIndex: theme.number('z-popover'), maxHeight: state()?.maxHeight ?? 480 }}
  >
    {content()}
  </Overlay> : null}</>;
}

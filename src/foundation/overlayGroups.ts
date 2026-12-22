export type OverlayPlacement = 'top' | 'bottom' | 'left' | 'right' | 'bottom-start' | 'bottom-end';
export type OverlayAnchor =
  { x: number; y: number; width: number; height: number } | (() => OverlayAnchor | null) | null;

export type OverlayMarkerLayout = {
  anchor: OverlayAnchor;
  owner?: string | null;
  placement?: OverlayPlacement;
  maxHeight?: number;
};

export type OverlayGroupState = {
  anchor: OverlayAnchor;
  owner: string | null;
  placement: OverlayPlacement;
  maxHeight: number;
  activeMarker: string | null;
  visible: boolean;
  contentToken: unknown | null;
};

const groups = new Map<string, OverlayGroupState>();
const listeners = new Set<() => void>();
const DEFAULT_LAYOUT = { owner: null, placement: 'bottom-start', maxHeight: 480 } as const;
let suppressFocusOpen = false;

function notify(): void {
  for (const listener of listeners) listener();
}

function withDefaults(layout: OverlayMarkerLayout) {
  return {
    anchor: layout.anchor,
    owner: layout.owner ?? DEFAULT_LAYOUT.owner,
    placement: layout.placement ?? DEFAULT_LAYOUT.placement,
    maxHeight: layout.maxHeight ?? DEFAULT_LAYOUT.maxHeight,
  };
}

function createGroup(layout: OverlayMarkerLayout): OverlayGroupState {
  const state: OverlayGroupState = {
    ...withDefaults(layout),
    activeMarker: null,
    visible: true,
    contentToken: null,
  };
  return state;
}

export function getOverlayGroups(): ReadonlyMap<string, OverlayGroupState> {
  return groups;
}

export function getOverlayGroup(group: string): OverlayGroupState | undefined {
  return groups.get(group);
}

export function activateMarker(group: string, markerId: string, layout: OverlayMarkerLayout): string | null {
  const state = groups.get(group) ?? createGroup(layout);
  const previous = state.activeMarker;
  Object.assign(state, withDefaults(layout), { activeMarker: markerId, visible: true });
  groups.set(group, state);
  notify();
  return previous === markerId ? null : previous;
}

export function deactivateMarker(group: string, markerId: string): void {
  const state = groups.get(group);
  if (!state || state.activeMarker !== markerId) return;
  state.activeMarker = null;
  state.visible = false;
  notify();
}

export function disposeGroup(group: string): void {
  if (groups.delete(group)) notify();
}

export function setGroupContentToken(group: string, contentToken: unknown | null): void {
  const state = groups.get(group);
  if (!state) return;
  state.contentToken = contentToken;
  notify();
}

export function subscribeOverlayGroups(listener: () => void): () => void {
  listeners.add(listener);
  listener();
  return () => listeners.delete(listener);
}

export function groupContentToken(group: string): unknown | null {
  return groups.get(group)?.contentToken ?? null;
}

export function withFocusOpenSuppressed<T>(run: () => T): T {
  const previous = suppressFocusOpen;
  suppressFocusOpen = true;
  try {
    return run();
  } finally {
    suppressFocusOpen = previous;
  }
}

export function isFocusOpenSuppressed(): boolean {
  return suppressFocusOpen;
}

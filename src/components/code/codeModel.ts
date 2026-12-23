// Pure model for the code/diff editors and their minimap: thumb geometry,
// hunk markers, the native minimap request, and the 16ms-coalesced,
// epoch-guarded scroll sync that keeps the minimap slider from looping
// against the editor's own onScroll echoes.

import { t } from '../../foundation/i18n';

export interface OcCodeScrollState {
  x: number;
  y: number;
  viewHeight: number;
  totalHeight: number;
}

export interface OcCodeFold {
  startLine: number;
  endLine: number;
}

export interface OcCodeHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
}

export interface BoundsLike {
  origin: { x: number; y: number };
  size: { width: number; height: number };
}

export interface OcCodeHunkBounds {
  index: number;
  bounds: BoundsLike;
}

export interface OcMinimapRequest {
  text: string;
  language: string;
  dark: boolean;
  folds: OcCodeFold[];
  hunks: OcCodeHunk[];
  background: string;
}

export interface OcMinimapGeom {
  mapHeight: number;
  thumbHeight: number;
  limit: number;
  viewHeight: number;
  totalHeight: number;
}

export interface OcScrollTarget {
  setScrollOffset(offset: { x: number; y: number }): void;
}

export type OcValue<T> = T | (() => T);

export function resolveValue<T>(value: OcValue<T> | undefined, fallback: T): T {
  if (typeof value === 'function') return (value as () => T)();
  return value === undefined ? fallback : value;
}

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export const clamp01 = (value: number) => clamp(value, 0, 1);

/** Editor positions are 0-based; the status line is 1-based. */
export function formatCursor(line0: number, column0: number): string {
  return t('editorUi.code.cursor', { line: Math.max(0, line0) + 1, column: Math.max(0, column0) + 1 });
}

const LANGUAGE_EXT: Record<string, string> = {
  typescript: 'ts', javascript: 'js', python: 'py', rust: 'rs', markdown: 'md', ruby: 'rb',
};

export function normalizeMinimapLanguage(language: string | undefined): string {
  const raw = (language ?? '').trim().replace(/^\./, '').toLowerCase();
  if (!raw) return 'text';
  const base = raw.includes('/') ? raw.split('/').pop() ?? raw : raw;
  const dotted = base.includes('.') ? base.split('.').pop() ?? base : base;
  return LANGUAGE_EXT[dotted] ?? dotted;
}

/** Theme colours arrive as #rrggbb, #rgb or rgba(...); the native side wants #rrggbb. */
export function toHex6(color: string | undefined, fallback = '#000000'): string {
  const value = (color ?? '').trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  if (short) return ('#' + short[1] + short[1] + short[2] + short[2] + short[3] + short[3])
    .toLowerCase();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value)) return value.slice(0, 7).toLowerCase();
  const rgba = /^rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)/i.exec(value);
  if (rgba) {
    const part = (n: string) => clamp(Math.round(Number(n)), 0, 255).toString(16).padStart(2, '0');
    return '#' + part(rgba[1]) + part(rgba[2]) + part(rgba[3]);
  }
  return fallback;
}

export function buildMinimapRequest(input: OcMinimapRequest): string {
  return JSON.stringify({
    text: input.text,
    language: normalizeMinimapLanguage(input.language),
    dark: input.dark,
    folds: input.folds.map(f => ({ startLine: f.startLine, endLine: f.endLine })),
    hunks: input.hunks.map(h => ({
      oldStart: h.oldStart, oldLines: h.oldLines, newStart: h.newStart, newLines: h.newLines,
    })),
    background: toHex6(input.background, ''),
  });
}

export function mapHeight(totalHeight: number, viewHeight: number): number {
  const total = Math.max(1, totalHeight || 1);
  const view = Math.max(1, viewHeight || 1);
  return Math.max(2, Math.min(view, Math.ceil(total / 20) * 2));
}

export function thumbHeight(map: number, viewHeight: number, totalHeight: number): number {
  const total = Math.max(1, totalHeight || 1);
  return Math.min(map, Math.max(8, (map * Math.max(0, viewHeight)) / total));
}

export function scrollLimit(state: OcCodeScrollState): number {
  return Math.max(0, state.totalHeight - state.viewHeight);
}

export function minimapGeom(state: OcCodeScrollState): OcMinimapGeom {
  const map = mapHeight(state.totalHeight, state.viewHeight);
  return {
    mapHeight: map,
    thumbHeight: thumbHeight(map, state.viewHeight, state.totalHeight),
    limit: scrollLimit(state),
    viewHeight: state.viewHeight,
    totalHeight: Math.max(1, state.totalHeight || 1),
  };
}

export function thumbTop(y: number, geom: OcMinimapGeom): number {
  if (geom.limit <= 0) return 0;
  return ((geom.mapHeight - geom.thumbHeight) * clamp(y, 0, geom.limit)) / geom.limit;
}

/** Pointer y (thumb centre) -> content scroll offset. Inverse of pointerYForOffset. */
export function offsetForPointerY(pointerY: number, geom: OcMinimapGeom): number {
  const range = Math.max(1, geom.mapHeight - geom.thumbHeight);
  return clamp01((pointerY - geom.thumbHeight / 2) / range) * geom.limit;
}

export function pointerYForOffset(y: number, geom: OcMinimapGeom): number {
  return thumbTop(y, geom) + geom.thumbHeight / 2;
}

export function hunkMarkerGeom(bounds: BoundsLike, totalHeight: number, map: number) {
  const total = Math.max(1, totalHeight || 1);
  const ratio = map / total;
  return {
    top: clamp(bounds.origin.y * ratio, 0, map),
    height: Math.max(2, bounds.size.height * ratio),
  };
}

export interface OcMinimapScheduler {
  now?: () => number;
  schedule?: (run: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

/**
 * One-way scroll sync with an epoch anti-loop guard: seeks made through the
 * minimap are coalesced to one setScrollOffset per 16ms frame; the onScroll
 * echo of a seek we sent is recognised (same y) and does not bump the epoch,
 * while any other external scroll bumps it and cancels a pending seek.
 */
export class OcMinimapScrollSync {
  state: OcCodeScrollState = { x: 0, y: 0, viewHeight: 1, totalHeight: 1 };
  epoch = 0;
  sends = 0;
  private readonly target: () => OcScrollTarget | null;
  private readonly now: () => number;
  private readonly schedule: (run: () => void, ms: number) => unknown;
  private readonly cancel: (handle: unknown) => void;
  private readonly frameMs: number;
  private pendingY: number | null = null;
  private timer: unknown = null;
  private echoes: { y: number; time: number; epoch: number }[] = [];
  private lastSendAt = -Infinity;
  private readonly listeners = new Set<(state: OcCodeScrollState) => void>();

  constructor(target: () => OcScrollTarget | null, opts?: OcMinimapScheduler & { frameMs?: number }) {
    this.target = target;
    this.now = opts?.now ?? (() => Date.now());
    this.schedule = opts?.schedule ?? ((run, ms) => setTimeout(run, ms));
    this.cancel = opts?.cancel ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.frameMs = opts?.frameMs ?? 16;
  }

  subscribe(listener: (state: OcCodeScrollState) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  onScroll(state: OcCodeScrollState): void {
    const resized = state.totalHeight !== this.state.totalHeight || state.viewHeight !== this.state.viewHeight;
    const now = this.now();
    this.echoes = this.echoes.filter(e => now - e.time < 100);
    // A 31ms host callback can arrive *after* a second 16ms frame was
    // sent. Ignore that old echo rather than aborting the user's drag.
    const index = this.echoes.findIndex(e => Math.abs(state.y - e.y) < 1);
    const echo = index < 0 ? null : this.echoes.splice(index, 1)[0];
    if (!resized && echo && echo.epoch !== this.epoch) return;
    const external = resized || (!echo && Math.abs(state.y - this.state.y) >= 1);
    this.state = { ...state };
    if (external) {
      this.epoch += 1;
      this.cancelPending();
      this.echoes = [];
    }
    for (const listener of this.listeners) listener(this.state);
  }

  seekTo(y: number): void {
    this.pendingY = clamp(y, 0, Math.max(0, this.state.totalHeight - this.state.viewHeight));
    if (this.timer !== null) return;
    const wait = Math.max(0, this.frameMs - (this.now() - this.lastSendAt));
    const epoch = this.epoch;
    this.timer = this.schedule(() => {
      if (epoch === this.epoch) this.flush();
    }, wait);
  }

  seek(pointerY: number, geom: OcMinimapGeom): void {
    this.seekTo(offsetForPointerY(pointerY, geom));
  }

  private flush(): void {
    if (this.timer !== null) {
      this.cancel(this.timer);
      this.timer = null;
    }
    if (this.pendingY === null) return;
    if (this.now() - this.lastSendAt < this.frameMs) {
      this.seekTo(this.pendingY);
      return;
    }
    const y = this.pendingY;
    this.pendingY = null;
    const target = this.target();
    if (!target) return;
    this.lastSendAt = this.now();
    this.epoch += 1;
    this.sends += 1;
    this.echoes = this.echoes.slice(-7);
    this.echoes.push({ y, time: this.lastSendAt, epoch: this.epoch });
    target.setScrollOffset({ x: this.state.x, y });
  }

  destroy(): void {
    this.epoch++;
    this.cancelPending();
    this.echoes = [];
    this.listeners.clear();
  }

  private cancelPending(): void {
    if (this.timer !== null) {
      this.cancel(this.timer);
      this.timer = null;
    }
    this.pendingY = null;
  }
}

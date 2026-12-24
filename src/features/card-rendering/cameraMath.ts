// Camera maths for the native card stage (FINAL_ARCHITECTURE §3.2).
//
// Coordinate systems: world = millimetres (card space), screen = DIP.
//   screen_pt = pan + mm * (96/25.4) * zoom
// `zoom` is the unitless factor (0.1..20); pxPerMm is DIP per mm. Physical
// tile pixels multiply by the display DPR. The tile grid here MUST mirror
// viewport_bridge/tile.rs exactly so TS and Rust agree on tile placement.

import { DIP_PER_MM } from '../../foundation/scaleBar';

export { DIP_PER_MM };
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 20;
export const TILE_PX = 512;
export const HALO_MM = 4;
export const WHEEL_SENSITIVITY = 0.0015;
export const WHEEL_DELTA_LIMIT = 240;
export const SMOOTHING_FACTOR = 0.25;
export const SNAP_EPSILON = 0.001;

export interface Camera {
  zoom: number;
  panX: number;
  panY: number;
}

export interface ViewportInsets { left?: number; right?: number; top?: number; bottom?: number }

export const TABLE_INFO_WIDTH = 228;
export const TABLE_INFO_GAP = 16;

// The editor passes a target built from clientWidth/clientHeight in page coordinates.
// CardViewport.fitContent subtracts the viewport origin before centring the card.
export function tablePreviewInsets(width: number, height: number, page: { x: number; y: number }): ViewportInsets {
  const w = Math.round(width), h = Math.round(height);
  const left = w / 2 - page.x, top = h / 2 - page.y;
  const targetWidth = Math.max(w / 2 - TABLE_INFO_WIDTH - TABLE_INFO_GAP, w / 8);
  return { left, top, right: width - left - targetWidth, bottom: height - top - h / 2 };
}

// CardViewport stores pan relative to the centre of the integer client rect.
// The native camera stores the absolute card origin. Resizing is not another fit.
export function resizeCamera(cam: Camera, from: { w: number; h: number }, to: { w: number; h: number }): Camera {
  return {
    zoom: cam.zoom,
    panX: cam.panX + (Math.round(to.w) - Math.round(from.w)) / 2,
    panY: cam.panY + (Math.round(to.h) - Math.round(from.h)) / 2,
  };
}

export function wheelPixels(delta: number, mode: string, height: number): number {
  const unit = mode === 'lines' ? 16 : mode === 'pages' ? height : 1;
  return Math.max(-WHEEL_DELTA_LIMIT, Math.min(WHEEL_DELTA_LIMIT, delta * unit));
}

export interface WorldPoint {
  x: number;
  y: number;
}

// Edge WheelEvent.clientX/Y use integer page coordinates. The host's origin
// can still be fractional; rounding the local point would move the anchor.
export function wheelPoint({ position, pagePosition }: { position: WorldPoint; pagePosition: WorldPoint }) {
  return {
    x: position.x + Math.floor(pagePosition.x) - pagePosition.x,
    y: position.y + Math.floor(pagePosition.y) - pagePosition.y,
  };
}

/** Physical-pixel tile rectangle in card space (matches the Rust TileRect). */
export interface TileRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** DIP per millimetre at a zoom factor. */
export function pxPerMm(zoom: number): number {
  return clampZoom(zoom) * DIP_PER_MM;
}

export function screenToWorld(cam: Camera, sx: number, sy: number): WorldPoint {
  const ppm = pxPerMm(cam.zoom);
  return { x: (sx - cam.panX) / ppm, y: (sy - cam.panY) / ppm };
}

export function worldToScreen(cam: Camera, wx: number, wy: number): WorldPoint {
  const ppm = pxPerMm(cam.zoom);
  return { x: cam.panX + wx * ppm, y: cam.panY + wy * ppm };
}

/** Zoom while keeping the world point under (sx, sy) fixed on screen. */
export function zoomAtPoint(cam: Camera, sx: number, sy: number, nextZoom: number): Camera {
  const zoom = clampZoom(nextZoom);
  const world = screenToWorld(cam, sx, sy);
  const ppm = pxPerMm(zoom);
  return { zoom, panX: sx - world.x * ppm, panY: sy - world.y * ppm };
}

/** Wheel zoom anchored at the mouse; delta clamped to +/-240 per spec. */
export function wheelZoomAt(cam: Camera, sx: number, sy: number, deltaY: number): Camera {
  const raw = Number.isFinite(deltaY) ? deltaY : 0;
  const delta = Math.max(-WHEEL_DELTA_LIMIT, Math.min(WHEEL_DELTA_LIMIT, raw));
  const next = cam.zoom * Math.exp(-WHEEL_SENSITIVITY * delta);
  return zoomAtPoint(cam, sx, sy, next);
}

/**
 * One smoothing frame: current += (target - current) * 0.25 per field.
 * CardViewport tests the residuals BEFORE stepping, in DIP/mm and centre-relative DIP.
 * Absolute card origins also interpolate linearly, but have different residuals.
 */
export function stepCamera(cur: Camera, target: Camera, card: { width: number; height: number }): { camera: Camera; settled: boolean } {
  const scale = (target.zoom - cur.zoom) * DIP_PER_MM;
  const dx = target.panX - cur.panX, dy = target.panY - cur.panY;
  if (Math.abs(scale) < SNAP_EPSILON && Math.abs(dx + scale * card.width / 2) < SNAP_EPSILON &&
      Math.abs(dy + scale * card.height / 2) < SNAP_EPSILON) return { camera: target, settled: true };
  const next: Camera = {
    zoom: cur.zoom + (target.zoom - cur.zoom) * SMOOTHING_FACTOR,
    panX: cur.panX + dx * SMOOTHING_FACTOR,
    panY: cur.panY + dy * SMOOTHING_FACTOR,
  };
  return { camera: next, settled: false };
}

// Only the main viewport uses clientWidth/clientHeight. A table target lives in
// page space and can deliberately start outside the viewport.
export function viewportRegion(w: number, h: number, insets: ViewportInsets) {
  const width = Math.round(w), height = Math.round(h);
  const clamp = (v: number | undefined, limit: number) => v && Number.isFinite(v) ? Math.max(0, Math.min(limit, v)) : 0;
  const left = clamp(insets.left, width), top = clamp(insets.top, height);
  const right = clamp(insets.right, width - left), bottom = clamp(insets.bottom, height - top);
  return { left, top, width: Math.max(1, width - left - right), height: Math.max(1, height - top - bottom) };
}

/** Fit a card (mm) into a view (DIP), centred, with padding on every side. */
export function fitCamera(
  cardWmm: number,
  cardHmm: number,
  viewW: number,
  viewH: number,
  padding = 16,
  insets: ViewportInsets = {},
  space: 'client' | 'target' = 'client',
): Camera {
  const { left = 0, right = 0, top = 0, bottom = 0 } = insets;
  const region = space === 'client' ? viewportRegion(viewW, viewH, insets)
    : { left, top, width: viewW - left - right, height: viewH - top - bottom };
  const availW = Math.max(1, region.width - padding * 2);
  const availH = Math.max(1, region.height - padding * 2);
  const zoom = clampZoom(Math.min(availW / (cardWmm * DIP_PER_MM), availH / (cardHmm * DIP_PER_MM)));
  const ppm = pxPerMm(zoom);
  return {
    zoom,
    panX: region.left + (region.width - cardWmm * ppm) / 2,
    panY: region.top + (region.height - cardHmm * ppm) / 2,
  };
}

// ResizeObserver supplies the miniature's unpadded content box. The face is
// centred in the actual host; its scale, unlike interactive zoom, is unbounded.
export function previewCamera(cardW: number, cardH: number, w: number, h: number, padding: number): Camera {
  const content = (side: number) => Math.max(1, Math.round(side - 2 * padding));
  const scale = Math.min(content(w) / cardW, content(h) / cardH);
  return { zoom: scale / DIP_PER_MM, panX: (w - cardW * scale) / 2, panY: (h - cardH * scale) / 2 };
}

// Only the raster request is constrained by the bridge. StageLayers draws the
// resulting tiles at the true miniature zoom, including large and tiny faces.
export function previewRaster(cam: Camera, card: { width: number; height: number }, dpr: number) {
  const zoom = clampZoom(cam.zoom);
  const scale = pxPerMm(zoom);
  return { zoom, w: card.width * scale, h: card.height * scale, panX: 0, panY: 0,
    dpr: Math.max(0.25, Math.min(8, dpr * cam.zoom / zoom)) };
}

// The floating docks only affect fit. The navigator shows the entire
// CardViewport client rect, including the area behind the docks.
export function previewFrame(cam: Camera, mini: Camera, size: { width: number; height: number }, widthMm: number, heightMm: number) {
  const ratio = mini.zoom / cam.zoom;
  const scale = mini.zoom * DIP_PER_MM;
  const w = widthMm * scale, h = heightMm * scale;
  const x = -cam.panX * ratio, y = -cam.panY * ratio;
  const width = Math.round(size.width) * ratio, height = Math.round(size.height) * ratio;
  const overlap = (pos: number, length: number, edge: number) => Math.max(0, Math.min(edge, pos + length) - Math.max(0, pos));
  const coverage = w > 0 && h > 0 && width > 0 && height > 0 ? overlap(x, width, w) * overlap(y, height, h) / (w * h) : 1;
  return {
    rect: { left: mini.panX + x, top: mini.panY + y, width, height },
    visible: coverage < 0.7,
    anchor(point: WorldPoint) {
      return {
        x: cam.panX + Math.min(w, Math.max(0, point.x - mini.panX)) / ratio,
        y: cam.panY + Math.min(h, Math.max(0, point.y - mini.panY)) / ratio,
      };
    },
  };
}

function clampSpan(start: number, end: number, limit: number): [number, number] {
  const hi = Math.max(0, limit);
  return [Math.min(hi, Math.max(0, start)), Math.min(hi, Math.max(0, end))];
}

/**
 * Row-major 512 physical-px tiles covering the visible window expanded by
 * HALO_MM, clipped to the card. Mirrors tile.rs `tile_grid` line for line.
 */
export function tileGrid(
  cardWmm: number,
  cardHmm: number,
  cam: Camera,
  dpr: number,
  viewW: number,
  viewH: number,
): TileRect[] {
  const ppm = pxPerMm(cam.zoom) * dpr;
  if (!Number.isFinite(ppm) || ppm <= 0 || viewW <= 0 || viewH <= 0) return [];
  const cardW = Math.ceil(cardWmm * ppm);
  const cardH = Math.ceil(cardHmm * ppm);
  if (cardW <= 0 || cardH <= 0) return [];
  const halo = Math.ceil(HALO_MM * ppm);
  const x0 = Math.floor((-cam.panX * dpr - halo) / TILE_PX) * TILE_PX;
  const x1 = Math.ceil(((viewW - cam.panX) * dpr + halo) / TILE_PX) * TILE_PX;
  const y0 = Math.floor((-cam.panY * dpr - halo) / TILE_PX) * TILE_PX;
  const y1 = Math.ceil(((viewH - cam.panY) * dpr + halo) / TILE_PX) * TILE_PX;
  const [startX, endX] = clampSpan(x0, x1, cardW);
  const [startY, endY] = clampSpan(y0, y1, cardH);
  const rects: TileRect[] = [];
  for (let ty = startY; ty < endY; ty += TILE_PX) {
    const h = Math.min(TILE_PX, endY - ty);
    for (let tx = startX; tx < endX; tx += TILE_PX) {
      rects.push({ x: tx, y: ty, w: Math.min(TILE_PX, endX - tx), h });
    }
  }
  return rects;
}

/** DIP rect for placing a physical tile under the current camera. */
export function tileScreenRect(
  tile: TileRect,
  cam: Camera,
  dpr: number,
): { left: number; top: number; width: number; height: number } {
  const scale = dpr > 0 ? dpr : 1;
  return {
    left: cam.panX + tile.x / scale,
    top: cam.panY + tile.y / scale,
    width: tile.w / scale,
    height: tile.h / scale,
  };
}

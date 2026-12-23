/**
 * Image preview pure model: fit/anchored zoom/pan math for the NSH editor.
 *
 * View scale is relative to the fitted image. Only the toolbar/metadata and
 * screen rectangle use the rendered scale (fit times the view multiplier).
 * All functions are pure so the math is headless-testable.
 */
export interface ImageSize { width: number; height: number }
export interface ImagePan { x: number; y: number }
export interface ImageViewState { scale: number; pan: ImagePan; pixelated?: boolean }
export type ImageDiffMode = 'side-by-side' | 'slider';

export const IMAGE_MIN_SCALE = 0.1;
export const IMAGE_MAX_SCALE = 16;
/** Total inset in CSS pixels; the original leaves half on each side. */
export const IMAGE_VIEWPORT_PADDING = 32;
export const IMAGE_DIFF_MIN_SPLIT = 0;
export const IMAGE_DIFF_MAX_SPLIT = 100;

const finiteOr = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function clampImageScale(scale: number, fallback = 1): number {
  return clamp(finiteOr(scale, fallback), IMAGE_MIN_SCALE, IMAGE_MAX_SCALE);
}

/** Largest scale that fits the image inside the viewport minus padding. */
export function fitImageScale(image: ImageSize, viewport: ImageSize, padding = IMAGE_VIEWPORT_PADDING): number {
  if (image.width <= 0 || image.height <= 0 || viewport.width <= 0 || viewport.height <= 0) return 1;
  const vw = Math.max(1, viewport.width - padding);
  const vh = Math.max(1, viewport.height - padding);
  return Math.min(vw / image.width, vh / image.height);
}

export interface ImageDisplayRect extends ImageSize { x: number; y: number; scale: number }

/** Displayed rect of the centered image with pan applied, in viewport coords. */
export function imageDisplayRect(
  image: ImageSize, viewport: ImageSize, state: ImageViewState,
): ImageDisplayRect {
  const scale = fitImageScale(image, viewport) * clampImageScale(state.scale);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: (viewport.width - width) / 2 + state.pan.x,
    y: (viewport.height - height) / 2 + state.pan.y,
    width, height, scale,
  };
}

/**
 * Zoom by factor around an anchor point (viewport coords): the content point
 * under the anchor stays fixed. Returns the clamped next view state.
 */
export function zoomImageAtPoint(
  state: ImageViewState, anchor: ImagePan, factor: number,
  image: ImageSize, viewport: ImageSize,
): ImageViewState {
  const oldScale = clampImageScale(state.scale);
  const nextScale = clampImageScale(oldScale * finiteOr(factor, 1));
  if (Math.abs(nextScale - oldScale) < 0.0001) return state;
  const before = imageDisplayRect(image, viewport, { scale: oldScale, pan: state.pan });
  const after = imageDisplayRect(image, viewport, { scale: nextScale, pan: { x: 0, y: 0 } });
  const ratio = after.scale / before.scale;
  const pan = {
    x: anchor.x - after.x - (anchor.x - before.x) * ratio,
    y: anchor.y - after.y - (anchor.y - before.y) * ratio,
  };
  return { ...state, scale: nextScale, pan };
}

/** One frame of the reference useFittedViewport easing; return target itself on the final frame. */
export function stepImageZoom(current: ImageViewState, target: ImageViewState): ImageViewState {
  const ds = target.scale - current.scale, dx = target.pan.x - current.pan.x, dy = target.pan.y - current.pan.y;
  if (Math.max(Math.abs(ds), Math.abs(dx), Math.abs(dy)) < 0.001) return target;
  return { ...current, scale: current.scale + ds * 0.25,
    pan: { x: current.pan.x + dx * 0.25, y: current.pan.y + dy * 0.25 } };
}

export function formatImageZoom(scale: number): string {
  return String(Math.round(finiteOr(scale, 1) * 100)) + '%';
}

export function clampDiffSplit(split: number, fallback = 50): number {
  return clamp(finiteOr(split, fallback), IMAGE_DIFF_MIN_SPLIT, IMAGE_DIFF_MAX_SPLIT);
}

export function formatImageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return String(bytes);
  if (bytes < 1024) return String(Math.round(bytes)) + ' B';
  const units = ['KiB', 'MiB', 'GiB'];
  let value = bytes;
  let unit = 'B';
  for (const next of units) {
    if (value < 1024) break;
    value /= 1024;
    unit = next;
  }
  return value.toFixed(1) + ' ' + unit;
}

export interface ImageMetadataInfo {
  fileName?: string;
  naturalSize?: ImageSize | null;
  format?: string;
  sizeBytes?: number;
  colorSpace?: string;
  scale?: number;
  pixelated?: boolean;
}

/** Human-readable metadata lines for the toggleable info panel. */
export function formatImageMetadata(info: ImageMetadataInfo): string[] {
  const lines: string[] = [];
  if (info.fileName) lines.push(info.fileName);
  if (info.naturalSize) {
    lines.push(String(Math.round(info.naturalSize.width)) + ' × ' + String(Math.round(info.naturalSize.height)));
  }
  if (info.format) lines.push('Format: ' + info.format);
  if (info.sizeBytes != null) lines.push('Size: ' + formatImageBytes(info.sizeBytes));
  if (info.colorSpace) lines.push('Color space: ' + info.colorSpace);
  if (info.scale != null) lines.push('Zoom: ' + formatImageZoom(info.scale));
  lines.push('Pixelated: ' + (info.pixelated ? 'on' : 'off'));
  return lines;
}

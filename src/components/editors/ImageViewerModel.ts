/**
 * Image preview pure model: fit/anchored zoom/pan math for the NSH editor.
 *
 * Scale is absolute against natural pixels: 1 is 100%, the task range is
 * 10..1600 percent (0.1..16), matching the original image preview.
 * All functions are pure so the math is headless-testable.
 */
export interface ImageSize { width: number; height: number }
export interface ImagePan { x: number; y: number }
export interface ImageViewState { scale: number; pan: ImagePan; pixelated?: boolean }
export type ImageDiffMode = 'side-by-side' | 'slider';

export const IMAGE_MIN_SCALE = 0.1;
export const IMAGE_MAX_SCALE = 16;
/** Inset (px per side) reserved around the fitted image, as in the Vue editor. */
export const IMAGE_VIEWPORT_PADDING = 32;
export const IMAGE_DIFF_MIN_SPLIT = 0;
export const IMAGE_DIFF_MAX_SPLIT = 100;

const finiteOr = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);
const positiveOr = (v: number, fallback: number) => (Number.isFinite(v) && v > 0 ? v : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function clampImageScale(scale: number, fallback = 1): number {
  return clamp(finiteOr(scale, fallback), IMAGE_MIN_SCALE, IMAGE_MAX_SCALE);
}

/** Largest scale that fits the image inside the viewport minus padding. */
export function fitImageScale(image: ImageSize, viewport: ImageSize, padding = IMAGE_VIEWPORT_PADDING): number {
  const iw = positiveOr(image.width, 1);
  const ih = positiveOr(image.height, 1);
  const vw = Math.max(0, viewport.width - padding * 2);
  const vh = Math.max(0, viewport.height - padding * 2);
  if (vw <= 0 || vh <= 0) return IMAGE_MIN_SCALE;
  return clampImageScale(Math.min(vw / iw, vh / ih));
}

export interface ImageDisplayRect extends ImageSize { x: number; y: number; scale: number }

/** Displayed rect of the centered image with pan applied, in viewport coords. */
export function imageDisplayRect(
  image: ImageSize, viewport: ImageSize, state: ImageViewState,
): ImageDisplayRect {
  const scale = clampImageScale(state.scale);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: (viewport.width - width) / 2 + state.pan.x,
    y: (viewport.height - height) / 2 + state.pan.y,
    width, height, scale,
  };
}

/**
 * Clamp pan so the image stays reachable: generous margins let small images
 * center while large ones can pan until the opposite edge nears the bed.
 */
export function clampImagePan(
  pan: ImagePan, image: ImageSize, viewport: ImageSize, scale: number,
): ImagePan {
  const display = {
    width: image.width * clampImageScale(scale),
    height: image.height * clampImageScale(scale),
  };
  // Overflowing images may pan until 64px of image remains inside the bed;
  // smaller images may drift until their center crosses a bed edge.
  const rangeX = Math.max((viewport.width - display.width) / 2, (display.width - viewport.width) / 2 + 64);
  const rangeY = Math.max((viewport.height - display.height) / 2, (display.height - viewport.height) / 2 + 64);
  return {
    x: clamp(finiteOr(pan.x, 0), -rangeX, rangeX),
    y: clamp(finiteOr(pan.y, 0), -rangeY, rangeY),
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
  if (nextScale === oldScale) return { ...state, scale: oldScale };
  const before = imageDisplayRect(image, viewport, { scale: oldScale, pan: state.pan });
  const contentX = (anchor.x - before.x) / oldScale;
  const contentY = (anchor.y - before.y) / oldScale;
  const nextWidth = image.width * nextScale;
  const nextHeight = image.height * nextScale;
  const pan = {
    x: anchor.x - ((viewport.width - nextWidth) / 2 + contentX * nextScale),
    y: anchor.y - ((viewport.height - nextHeight) / 2 + contentY * nextScale),
  };
  return { ...state, scale: nextScale, pan: clampImagePan(pan, image, viewport, nextScale) };
}

export function formatImageZoom(scale: number): string {
  return String(Math.round(clampImageScale(scale) * 100)) + '%';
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

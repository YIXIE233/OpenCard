import { createOklabPalette } from '../../foundation/palette';
export type OcPhaseImageDirection = 'forward' | 'reverse';
export type OcPhaseImageFit = 'contain' | 'cover' | 'fill';
export const PHASE_LOGO_ASPECT = 1;
export const PHASE_WORDMARK_ASPECT = 3;
export function buildPhasePalette(from: string, to: string): number[] | null {
  const rgb = (value: string) => /^#[\da-f]{8}$/i.test(value) ? value.slice(0, 7) : value;
  const palette = createOklabPalette(rgb(from), rgb(to));
  return palette ? Array.from(palette) : null;
}

// NSH caps the uniform block at 4 KiB. Pack the 768 RGB channels into
// 192 vec4 entries so image geometry and clock parameters also fit.
export function packPhasePalette(bytes: readonly number[]): number[][] {
  return Array.from({ length: 192 }, (_, i) => bytes.slice(i * 4, i * 4 + 4).map(value => value / 255));
}
export function resolveFitScale(
  sourceAspectRatio: number, canvasAspectRatio: number, fit: OcPhaseImageFit,
): readonly [number, number, number] {
  const source = sourceAspectRatio > 0 && Number.isFinite(sourceAspectRatio) ? sourceAspectRatio : 1;
  const canvas = canvasAspectRatio > 0 && Number.isFinite(canvasAspectRatio) ? canvasAspectRatio : 1;
  if (fit === 'fill' || Math.abs(source - canvas) < 0.0001) return [1, 1, 0];
  if (fit === 'contain') {
    return source > canvas ? [1, source / canvas, 1] : [canvas / source, 1, 1];
  }
  return source > canvas ? [canvas / source, 1, 0] : [1, source / canvas, 0];
}

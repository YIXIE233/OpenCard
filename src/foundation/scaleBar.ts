export const SCALE_BAR_MAX_WIDTH = 120;
export const DIP_PER_MM = 96 / 25.4;

export type ScaleBar = { lengthMm: number; width: number };

export function resolveScaleBar(pixelsPerMm: number): ScaleBar {
  if (!Number.isFinite(pixelsPerMm) || pixelsPerMm <= 0) return { lengthMm: 0, width: 0 };
  const longest = SCALE_BAR_MAX_WIDTH / pixelsPerMm;
  const decade = 10 ** Math.floor(Math.log10(longest));
  const step = [5, 2, 1].find((candidate) => candidate * decade <= longest) ?? 1;
  const lengthMm = Number((step * decade).toPrecision(1));
  return { lengthMm, width: lengthMm * pixelsPerMm };
}

export function resolveScaleBarForZoom(zoom: number): ScaleBar {
  return resolveScaleBar(zoom * DIP_PER_MM);
}

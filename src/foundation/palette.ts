export type SrgbColor = [number, number, number];
export type OklabColor = [number, number, number];

export function parseHexColor(value: string): SrgbColor | null {
  const normalized = value.trim().replace(/^#/, '');
  const expanded =
    normalized.length === 3
      ? normalized
          .split('')
          .map((character) => character + character)
          .join('')
      : normalized;
  if (!/^[\da-f]{6}$/i.test(expanded)) return null;
  return [
    Number.parseInt(expanded.slice(0, 2), 16) / 255,
    Number.parseInt(expanded.slice(2, 4), 16) / 255,
    Number.parseInt(expanded.slice(4, 6), 16) / 255,
  ];
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

export function srgbToOklab(color: SrgbColor): OklabColor {
  const [red, green, blue] = color.map(srgbToLinear);
  const l = 0.4122214708 * red! + 0.5363325363 * green! + 0.0514459929 * blue!;
  const m = 0.2119034982 * red! + 0.6806995451 * green! + 0.1073969566 * blue!;
  const s = 0.0883024619 * red! + 0.2817188376 * green! + 0.6299787005 * blue!;
  const lRoot = Math.cbrt(l);
  const mRoot = Math.cbrt(m);
  const sRoot = Math.cbrt(s);
  return [
    0.2104542553 * lRoot + 0.793617785 * mRoot - 0.0040720468 * sRoot,
    1.9779984951 * lRoot - 2.428592205 * mRoot + 0.4505937099 * sRoot,
    0.0259040371 * lRoot + 0.7827717662 * mRoot - 0.808675766 * sRoot,
  ];
}

export function oklabToSrgb(color: OklabColor): SrgbColor {
  const [lightness, a, b] = color;
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export function createOklabPalette(from: string, to: string): Uint8Array | null {
  const fromRgb = parseHexColor(from);
  const toRgb = parseHexColor(to);
  if (!fromRgb || !toRgb) return null;
  const fromLab = srgbToOklab(fromRgb);
  const toLab = srgbToOklab(toRgb);
  const palette = new Uint8Array(256 * 3);
  for (let index = 0; index < 256; index += 1) {
    const cyclicProgress = index / 255;
    const progress = cyclicProgress <= 0.5 ? cyclicProgress * 2 : (1 - cyclicProgress) * 2;
    const color = oklabToSrgb([
      fromLab[0] + (toLab[0] - fromLab[0]) * progress,
      fromLab[1] + (toLab[1] - fromLab[1]) * progress,
      fromLab[2] + (toLab[2] - fromLab[2]) * progress,
    ]);
    palette[index * 3] = Math.round(color[0] * 255);
    palette[index * 3 + 1] = Math.round(color[1] * 255);
    palette[index * 3 + 2] = Math.round(color[2] * 255);
  }
  return palette;
}

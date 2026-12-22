// Color math/builders ported from Vue OcColorPicker + OcColorPanel contracts.
import {
  COLOR_PRESETS, hexToHsva, hexToRgba, hsvaToHex, hsvaToRgba,
  normalizeHexColor, rgbaToHex, rgbaToHsva,
} from '../../foundation/colorModel';
import type { HsvaColor } from '../../foundation/colorModel';

export type ColorInputMode = 'hex' | 'rgb' | 'hsv';
export type ColorChannelKey =
  | 'hex' | 'red' | 'green' | 'blue' | 'hue' | 'saturation' | 'value' | 'alpha';
export type ColorSliderKey = Exclude<ColorChannelKey, 'hex'>;

export interface ColorChannelField {
  key: ColorChannelKey;
  label: string;
  ariaLabel: string;
  type: 'text' | 'number';
  value: string | number;
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
}

export interface ColorSliderField {
  key: ColorSliderKey;
  label: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  railBackground: string;
}

export const COLOR_PICKER_PRESETS: readonly string[] = COLOR_PRESETS;

export function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizePickerColor(
  value: string | undefined | null, allowAlpha = true,
): string | null {
  if (!value) return null;
  const normalized = normalizeHexColor(value);
  if (!normalized) return null;
  if (!allowAlpha && normalized.length === 9) return normalized.slice(0, 7);
  return normalized;
}

export function normalizedPresets(allowAlpha = true): string[] {
  return COLOR_PRESETS
    .map((color) => normalizePickerColor(color, allowAlpha))
    .filter((color): color is string => Boolean(color));
}

export function preserveAchromaticAxes(next: HsvaColor, previous: HsvaColor): HsvaColor {
  if (next.value === 0) {
    return { ...next, hue: previous.hue, saturation: previous.saturation };
  }
  if (next.saturation === 0) return { ...next, hue: previous.hue };
  return next;
}

export function opaqueHex(color: HsvaColor): string {
  return hsvaToHex({ ...color, alpha: 1 });
}

export function applyChannelValue(
  hsva: HsvaColor, key: ColorSliderKey, value: number,
): HsvaColor {
  if (key === 'alpha') return { ...hsva, alpha: clampRange(value, 0, 100) / 100 };
  if (key === 'hue') return { ...hsva, hue: clampRange(value, 0, 359) };
  if (key === 'saturation' || key === 'value') {
    return { ...hsva, [key]: clampRange(value, 0, 100) / 100 };
  }
  const rgba = hsvaToRgba(hsva);
  const nextRgba = { ...rgba, [key]: clampRange(value, 0, 255) };
  return preserveAchromaticAxes(rgbaToHsva(nextRgba), hsva);
}

// Parses a committed channel field; null means invalid input (caller restores).
export function parseChannelInput(
  hsva: HsvaColor, key: ColorChannelKey, raw: string,
): HsvaColor | null {
  const trimmed = raw.trim();
  if (key === 'hex') {
    const normalized = normalizeHexColor(trimmed);
    const next = normalized ? hexToHsva(normalized) : null;
    if (!next) return null;
    return preserveAchromaticAxes({ ...next, alpha: hsva.alpha }, hsva);
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric)) return null;
  return applyChannelValue(hsva, key, numeric);
}

export function nextSaturationOnKey(
  hsva: HsvaColor, key: string, shiftKey: boolean,
): HsvaColor | null {
  const step = shiftKey ? 0.1 : 0.02;
  if (key === 'ArrowLeft') return { ...hsva, saturation: clampUnit(hsva.saturation - step) };
  if (key === 'ArrowRight') return { ...hsva, saturation: clampUnit(hsva.saturation + step) };
  if (key === 'ArrowDown') return { ...hsva, value: clampUnit(hsva.value - step) };
  if (key === 'ArrowUp') return { ...hsva, value: clampUnit(hsva.value + step) };
  return null;
}

export function rgbChannelGradient(hsva: HsvaColor, channel: 'red' | 'green' | 'blue'): string {
  const rgba = hsvaToRgba(hsva);
  const start = rgbaToHex({ ...rgba, [channel]: 0, alpha: 1 });
  const end = rgbaToHex({ ...rgba, [channel]: 255, alpha: 1 });
  return `linear-gradient(to right, ${start}, ${end})`;
}

export function hueGradient(): string {
  return 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';
}

export function saturationGradient(hsva: HsvaColor): string {
  const start = hsvaToHex({ ...hsva, saturation: 0, alpha: 1 });
  const end = hsvaToHex({ ...hsva, saturation: 1, alpha: 1 });
  return `linear-gradient(to right, ${start}, ${end})`;
}

export function valueGradient(hsva: HsvaColor): string {
  const end = hsvaToHex({ ...hsva, value: 1, alpha: 1 });
  return `linear-gradient(to right, #000000, ${end})`;
}

export function alphaRailBackground(hsva: HsvaColor): string {
  return `linear-gradient(to right, transparent, ${opaqueHex(hsva)})`;
}

function sliderField(
  key: ColorSliderKey, label: string, ariaLabel: string,
  value: number, max: number, railBackground: string,
): ColorSliderField {
  return { key, label, ariaLabel, value, min: 0, max, step: 1, railBackground };
}

export function buildSliderChannels(
  mode: ColorInputMode, hsva: HsvaColor,
): ColorSliderField[] {
  if (mode === 'rgb') {
    const rgba = hsvaToRgba(hsva);
    return [
      sliderField('red', 'R', 'Red', rgba.red, 255, rgbChannelGradient(hsva, 'red')),
      sliderField('green', 'G', 'Green', rgba.green, 255, rgbChannelGradient(hsva, 'green')),
      sliderField('blue', 'B', 'Blue', rgba.blue, 255, rgbChannelGradient(hsva, 'blue')),
    ];
  }
  if (mode === 'hsv') {
    return [
      sliderField('hue', 'H', 'Hue', Math.round(hsva.hue), 359, hueGradient()),
      sliderField('saturation', 'S', 'Saturation', Math.round(hsva.saturation * 100),
        100, saturationGradient(hsva)),
      sliderField('value', 'V', 'Value', Math.round(hsva.value * 100), 100, valueGradient(hsva)),
    ];
  }
  return [sliderField('hue', 'H', 'Hue', Math.round(hsva.hue), 359, hueGradient())];
}

function numericField(
  key: ColorChannelKey, label: string, ariaLabel: string, value: number, max: number,
): ColorChannelField {
  return { key, label, ariaLabel, type: 'number', value, min: 0, max, step: 1 };
}

export function buildChannelFields(
  mode: ColorInputMode, hsva: HsvaColor, allowAlpha: boolean,
): ColorChannelField[] {
  const alphaField: ColorChannelField = {
    key: 'alpha', label: 'A', ariaLabel: 'Alpha', type: 'number',
    value: Math.round(hsva.alpha * 100), min: 0, max: 100, step: 1,
  };
  if (mode === 'rgb') {
    const rgba = hsvaToRgba(hsva);
    const fields = [
      numericField('red', 'R', 'Red', rgba.red, 255),
      numericField('green', 'G', 'Green', rgba.green, 255),
      numericField('blue', 'B', 'Blue', rgba.blue, 255),
    ];
    return allowAlpha ? [...fields, alphaField] : fields;
  }
  if (mode === 'hsv') {
    const fields = [
      numericField('hue', 'H', 'Hue', Math.round(hsva.hue), 359),
      numericField('saturation', 'S', 'Saturation', Math.round(hsva.saturation * 100), 100),
      numericField('value', 'V', 'Value', Math.round(hsva.value * 100), 100),
    ];
    return allowAlpha ? [...fields, alphaField] : fields;
  }
  const fields: ColorChannelField[] = [{
    key: 'hex', label: '#', ariaLabel: 'HEX', type: 'text',
    value: opaqueHex(hsva), maxLength: 7,
  }];
  return allowAlpha ? [...fields, alphaField] : fields;
}

export function hexAlpha(color: string): number {
  return hexToRgba(color)?.alpha ?? 1;
}

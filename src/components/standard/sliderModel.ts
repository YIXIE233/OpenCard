// Pure slider math ported from the Vue OcSlider normalization/tick rules.

export function decimalPlaces(value: number): number {
  const text = String(value);
  return text.includes('.') ? text.length - text.indexOf('.') - 1 : 0;
}

export function normalizeSliderValue(
  value: number, min: number, max: number, step: number,
): number {
  const lower = Math.min(min, max);
  const upper = Math.max(min, max);
  const clamped = Math.min(upper, Math.max(lower, value));
  const safeStep = step > 0 ? step : 1;
  const stepped = min + Math.round((clamped - min) / safeStep) * safeStep;
  const precision = Math.max(decimalPlaces(safeStep), decimalPlaces(min));
  return Number(Math.min(upper, Math.max(lower, stepped)).toFixed(precision));
}

export function validSliderTicks(
  ticks: readonly number[] | undefined, min: number, max: number,
): number[] {
  return [...new Set((ticks ?? []).filter((v) => (
    Number.isFinite(v) && v >= min && v <= max
  )))].sort((a, b) => a - b);
}

export function sliderPercentage(
  value: number, ticks: readonly number[], min: number, max: number,
): number {
  if (ticks.length > 1) {
    let closest = 0;
    for (let i = 1; i < ticks.length; i += 1) {
      if (Math.abs(ticks[i]! - value) < Math.abs(ticks[closest]! - value)) closest = i;
    }
    return (closest / (ticks.length - 1)) * 100;
  }
  const range = max - min;
  return range <= 0 ? 0 : ((value - min) / range) * 100;
}

export interface SliderTickMark { value: number; percentage: number }

export function sliderTickMarks(ticks: readonly number[]): SliderTickMark[] {
  if (ticks.length <= 1) return [];
  const span = ticks.length - 1;
  return ticks.slice(1, -1).map((value, index) => ({
    value, percentage: ((index + 1) / span) * 100,
  }));
}

export function sliderValueAtRatio(
  ratio: number, ticks: readonly number[], min: number, max: number,
): number {
  const clamped = Math.min(1, Math.max(0, ratio));
  if (ticks.length > 1) {
    const index = Math.round(clamped * (ticks.length - 1));
    return ticks[index]!;
  }
  return min + clamped * (max - min);
}

export function nextSliderValueOnKey(
  current: number, key: string, shiftKey: boolean,
  min: number, max: number, step: number,
): number | null {
  const safeStep = step > 0 ? step : 1;
  const keyStep = safeStep * (shiftKey ? 10 : 1);
  if (key === 'ArrowLeft' || key === 'ArrowDown') return current - keyStep;
  if (key === 'ArrowRight' || key === 'ArrowUp') return current + keyStep;
  if (key === 'PageDown') return current - safeStep * 10;
  if (key === 'PageUp') return current + safeStep * 10;
  if (key === 'Home') return min;
  if (key === 'End') return max;
  return null;
}

export function snapToDevicePixel(value: number, ratio: number): number {
  return Math.round(value * ratio) / ratio;
}

export function snapHairlineCenter(value: number, ratio: number): number {
  return (Math.round(value * ratio - 0.5) + 0.5) / ratio;
}

export function clampRatio(value: number): number {
  return Math.min(1, Math.max(0, value));
}

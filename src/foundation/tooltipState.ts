import { overlayScope } from './overlayScope';

export const TOOLTIP_GAP = 10;
export const TOOLTIP_EDGE_PADDING = 8;
export const TOOLTIP_CLIP_TOLERANCE = 1;
export const TOOLTIP_SUBPIXEL_TOLERANCE = 0.05;
export const TOOLTIP_POINTER_DELAY_MS = 350;
export const TOOLTIP_WARM_WINDOW_MS = 400;
export const TOOLTIP_GROUP_BRIDGE_MS = 80;
export const DEFAULT_TOOLTIP_PLACEMENT: TooltipPlacement = 'bottom';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';
export type TooltipRect = { left: number; top: number; right: number; bottom: number };
export type TooltipSize = { width: number; height: number };
export type TooltipTarget = {
  id: string;
  groupId?: string;
  declaredText?: string;
  overflowText?: string;
  overflowOnly?: boolean;
  clipped?: boolean;
  placement?: TooltipPlacement;
  overlayRootId?: string;
};

export type TooltipStateSnapshot = {
  target: TooltipTarget | null;
  text: string;
  visible: boolean;
  instant: boolean;
  pending: boolean;
};

export type TooltipPosition = { placement: TooltipPlacement; left: number; top: number };

const placements: readonly TooltipPlacement[] = ['top', 'bottom', 'left', 'right'];
const fallbacks: Record<TooltipPlacement, readonly TooltipPlacement[]> = {
  top: ['top', 'bottom', 'right', 'left'],
  bottom: ['bottom', 'top', 'right', 'left'],
  left: ['left', 'right', 'top', 'bottom'],
  right: ['right', 'left', 'top', 'bottom'],
};

export function resolveTooltipText(target: TooltipTarget): string {
  const declared = target.declaredText?.trim() ?? '';
  if (target.overflowOnly) return target.clipped ? declared : '';
  const full = target.overflowText?.trim() ?? '';
  return full && declared && !declared.includes(full) ? `${full}\n${declared}` : declared || full;
}

function isOverlayScopeActive(target: TooltipTarget, requested?: boolean): boolean {
  if (requested === false) return false;
  if (target.overlayRootId) return overlayScope.isRootActive(target.overlayRootId);
  return overlayScope.activeScope === null;
}

export function isTooltipTextOverflowing(measuredTextWidth: number, availableWidth: number): boolean {
  return measuredTextWidth > availableWidth + TOOLTIP_SUBPIXEL_TOLERANCE;
}

export function isTooltipClipped(target: TooltipRect, clip: TooltipRect): boolean {
  return target.right > clip.right + TOOLTIP_CLIP_TOLERANCE || target.left < clip.left - TOOLTIP_CLIP_TOLERANCE;
}

export function isTooltipTargetClipped(
  target: TooltipRect,
  clip: TooltipRect,
  targetWidth: number,
  measuredTextWidth: number,
  clipActive: boolean,
): boolean {
  if (isTooltipTextOverflowing(measuredTextWidth, targetWidth)) return true;
  return clipActive && isTooltipClipped(target, clip);
}

function placementAnchor(placement: TooltipPlacement, target: TooltipRect, size: TooltipSize) {
  const left = target.left + (target.right - target.left - size.width) / 2;
  const top = target.top + (target.bottom - target.top - size.height) / 2;
  if (placement === 'top') return { left, top: target.top - TOOLTIP_GAP - size.height };
  if (placement === 'bottom') return { left, top: target.bottom + TOOLTIP_GAP };
  if (placement === 'left') return { left: target.left - TOOLTIP_GAP - size.width, top };
  return { left: target.right + TOOLTIP_GAP, top };
}

function fits(
  placement: TooltipPlacement,
  point: { left: number; top: number },
  size: TooltipSize,
  viewport: TooltipSize,
): boolean {
  if (placement === 'top') return point.top >= TOOLTIP_EDGE_PADDING;
  if (placement === 'bottom') return point.top + size.height <= viewport.height - TOOLTIP_EDGE_PADDING;
  if (placement === 'left') return point.left >= TOOLTIP_EDGE_PADDING;
  return point.left + size.width <= viewport.width - TOOLTIP_EDGE_PADDING;
}

function clamp(value: number, size: number, viewportSize: number): number {
  return Math.max(TOOLTIP_EDGE_PADDING, Math.min(value, viewportSize - size - TOOLTIP_EDGE_PADDING));
}

export function resolveTooltipPosition(
  preferred: TooltipPlacement = DEFAULT_TOOLTIP_PLACEMENT,
  target: TooltipRect,
  size: TooltipSize,
  viewport: TooltipSize,
): TooltipPosition {
  const candidates = placements.includes(preferred) ? fallbacks[preferred] : fallbacks.bottom;
  const placement =
    candidates.find((candidate) => fits(candidate, placementAnchor(candidate, target, size), size, viewport)) ??
    candidates[0]!;
  const point = placementAnchor(placement, target, size);
  return {
    placement,
    left: clamp(point.left, size.width, viewport.width),
    top: clamp(point.top, size.height, viewport.height),
  };
}

export class TooltipStateMachine {
  private current: TooltipTarget | null = null;
  private pending: TooltipTarget | null = null;
  private shownText = '';
  private isVisible = false;
  private instant = false;
  private showAt: number | null = null;
  private hideAt: number | null = null;
  private warmGroup: string | null = null;
  private warmUntil = 0;
  private pointerInside = false;

  get snapshot(): TooltipStateSnapshot {
    return {
      target: this.current,
      text: this.shownText,
      visible: this.isVisible,
      instant: this.instant,
      pending: this.pending !== null,
    };
  }

  pointerEnter(target: TooltipTarget, now: number, overlayActive?: boolean): void {
    if (!isOverlayScopeActive(target, overlayActive)) return this.dismiss();
    const text = resolveTooltipText(target);
    if (!text) {
      this.pointerLeave(now);
      return;
    }
    this.pointerInside = true;
    this.hideAt = null;
    const group = target.groupId ?? target.id;
    this.current = target;
    if (this.warmGroup === group && now <= this.warmUntil) {
      this.pending = null;
      this.showAt = null;
      this.show(target, text, true, now);
      return;
    }
    this.pending = target;
    this.showAt = now + TOOLTIP_POINTER_DELAY_MS;
    this.isVisible = false;
    this.instant = false;
  }

  pointerLeave(now: number, nextGroupId?: string): void {
    this.pointerInside = false;
    this.pending = null;
    this.showAt = null;
    if (this.isVisible && this.current) {
      const group = this.current.groupId ?? this.current.id;
      if (nextGroupId !== group) return this.dismiss();
      this.warmGroup = group;
      this.warmUntil = now + TOOLTIP_WARM_WINDOW_MS;
      this.hideAt = now + TOOLTIP_GROUP_BRIDGE_MS;
      return;
    }
    this.dismiss();
  }

  focus(target: TooltipTarget, overlayActive?: boolean, now = 0): void {
    if (!isOverlayScopeActive(target, overlayActive)) return this.dismiss();
    const text = resolveTooltipText(target);
    if (!text) return this.dismiss();
    this.pointerInside = false;
    this.pending = null;
    this.showAt = null;
    this.hideAt = null;
    this.show(target, text, false, now);
  }

  escape(): void {
    this.dismiss();
  }

  advance(now: number, overlayActive?: boolean): void {
    const target = this.pending ?? this.current;
    if (target && !isOverlayScopeActive(target, overlayActive)) return this.dismiss();
    if (this.pending && this.showAt !== null && now >= this.showAt && this.pointerInside) {
      const target = this.pending;
      this.pending = null;
      this.showAt = null;
      this.show(target, resolveTooltipText(target), false, now);
    }
    if (this.hideAt !== null && now >= this.hideAt && !this.pointerInside) {
      this.isVisible = false;
      this.hideAt = null;
    }
    if (this.warmGroup && now > this.warmUntil) this.clearWarmth();
  }

  private show(target: TooltipTarget, text: string, instant: boolean, now: number): void {
    this.current = target;
    this.shownText = text;
    this.isVisible = true;
    this.instant = instant;
    this.warmGroup = target.groupId ?? target.id;
    this.warmUntil = now + TOOLTIP_WARM_WINDOW_MS;
  }

  private dismiss(): void {
    this.current = null;
    this.pending = null;
    this.shownText = '';
    this.isVisible = false;
    this.instant = false;
    this.pointerInside = false;
    this.showAt = null;
    this.hideAt = null;
    this.clearWarmth();
  }

  private clearWarmth(): void {
    this.warmGroup = null;
    this.warmUntil = 0;
  }
}

import { signal } from 'nsh';
import type { Signal } from 'nsh';
import { t } from '../../foundation/i18n';
import { pickTipKey } from './tips';
import type { TipKey } from './tips';

export const MIN_TIPS_INTERVAL_MINUTES = 1;
export const MAX_TIPS_INTERVAL_MINUTES = 120;
export const DEFAULT_TIPS_INTERVAL_MINUTES = 5;

/** Single-shot timer port: schedules one callback, returns its cancel function. */
export type TipSchedule = (callback: () => void, delayMs: number) => () => void;

export interface TipStoreOptions {
  /** Pseudo-random source; injectable for tests. */
  random?: () => number;
  /** Resolve `tips.<key>` in the current language; empty means skip this tip. */
  translate?: (key: string) => string;
  /** Fired when a tip is shown (original: notifyTip into the titlebar). */
  onTip?: (message: string, key: TipKey) => void;
  /** Original scheduler alias for onTip. */
  notify?: (message: string) => void;
  /** Timer port; defaults to one setTimeout per interval, never polling. */
  schedule?: TipSchedule;
}

export interface TipStore {
  current: Signal<TipKey | null>;
  message: Signal<string>;
  visible: Signal<boolean>;
  enabled: Signal<boolean>;
  intervalMinutes: Signal<number>;
  /** Apply settings: off stops, a changed interval restarts the countdown. */
  configure(enabled: boolean, intervalMinutes: number): void;
  stop(): void;
  /** Pick and show the next tip now; false when its copy is missing. */
  showNextTip(): boolean;
  dismissTip(): void;
}

export function clampTipIntervalMinutes(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_TIPS_INTERVAL_MINUTES;
  return Math.min(MAX_TIPS_INTERVAL_MINUTES, Math.max(MIN_TIPS_INTERVAL_MINUTES, Math.round(value)));
}

const defaultSchedule: TipSchedule = (callback, delayMs) => {
  const handle = setTimeout(callback, delayMs);
  return () => clearTimeout(handle);
};

/**
 * Tip store/scheduler port. The first tip waits a full interval after
 * configure(true, ...), re-configuring restarts the countdown, and a tip
 * never repeats the previous one. Rendering is TipBar's job.
 */
export function createTipStore(options: TipStoreOptions = {}): TipStore {
  const current = signal<TipKey | null>(null);
  const message = signal('');
  const visible = signal(false);
  const enabled = signal(false);
  const intervalMinutes = signal(DEFAULT_TIPS_INTERVAL_MINUTES);
  const translate = options.translate ?? ((key: string) => t(key));
  const schedule = options.schedule ?? defaultSchedule;
  let previous: TipKey | null = null;
  let cancel: (() => void) | null = null;

  function stop(): void {
    cancel?.();
    cancel = null;
  }

  function showNextTip(): boolean {
    previous = pickTipKey(previous, options.random);
    const text = translate(`tips.${previous}`);
    if (!text) return false;
    current.set(previous);
    message.set(text);
    visible.set(true);
    options.onTip?.(text, previous);
    options.notify?.(text);
    return true;
  }

  function arm(): void {
    stop();
    if (!enabled()) return;
    cancel = schedule(() => {
      cancel = null;
      showNextTip();
      arm();
    }, intervalMinutes() * 60_000);
  }

  return {
    current,
    message,
    visible,
    enabled,
    intervalMinutes,
    configure(on: boolean, minutes: number): void {
      enabled.set(on);
      intervalMinutes.set(clampTipIntervalMinutes(minutes));
      arm();
    },
    stop,
    showNextTip,
    dismissTip(): void {
      visible.set(false);
    },
  };
}

export interface TipScheduler {
  configure(enabled: boolean, intervalMinutes: number): void;
  stop(): void;
}

/** Original scheduler shape; returns the full store for TipBar wiring. */
export function createTipScheduler(options: TipStoreOptions = {}): TipStore & TipScheduler {
  return createTipStore(options);
}

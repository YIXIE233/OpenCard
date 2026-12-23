import { computed, signal } from 'nsh';
import type { Signal } from 'nsh';
import type { IconToken, IconTone } from '../../components/base/OcIcon';

export const MIN_NOTIFICATION_HISTORY_LIMIT = 1;
export const MAX_NOTIFICATION_HISTORY_LIMIT = 512;
export const DEFAULT_NOTIFICATION_HISTORY_LIMIT = 128;
/** Original titlebar notice fade delay; the toast auto-dismisses after it. */
export const DEFAULT_AUTO_DISMISS_MS = 2200;

export type NotificationSeverity = 'default' | 'success' | 'warning' | 'danger';

export interface NotificationAction {
  id: string;
  label: string;
  icon?: IconToken;
  onPress?: () => void;
}

export interface ShellNotification {
  id: number;
  severity: NotificationSeverity;
  tone?: IconTone;
  icon?: IconToken;
  message: string;
  actions: readonly NotificationAction[];
  autoDismissMs: number;
}

/** Original titlebar-notice name for the same record. */
export type TitleBarNotice = ShellNotification;

export interface AddNotificationInput {
  message: string;
  tone?: IconTone;
  severity?: NotificationSeverity;
  icon?: IconToken;
  actions?: readonly NotificationAction[];
  /** 0 disables auto-dismiss; omitted uses the store default. */
  autoDismissMs?: number;
}

export type NotificationSchedule = (callback: () => void, delayMs: number) => () => void;

export interface NotificationStoreOptions {
  historyLimit?: number;
  autoDismissMs?: number;
  schedule?: NotificationSchedule;
  /** Error reporting port (original: reportAppError); receives the code. */
  reportError?: (code: string, details?: unknown) => void;
  /** Localized meaning port (original: getAppErrorMeaning). */
  meaningForCode?: (code: string, locale: string) => string;
}

export interface NotificationStore {
  /** Retained history in chronological order, capped by the limit. */
  notices: Signal<readonly ShellNotification[]>;
  /** Notices not yet dismissed or auto-dismissed, chronological. */
  active: () => readonly ShellNotification[];
  /** Newest retained notice (original titlebar shows this one). */
  latest: () => ShellNotification | null;
  historyLimit: Signal<number>;
  add(input: AddNotificationInput): number;
  notifySuccess(message: string, icon?: IconToken, actions?: readonly NotificationAction[]): number;
  notifyWarning(message: string, icon?: IconToken, actions?: readonly NotificationAction[]): number;
  notifyTip(message: string, icon?: IconToken, actions?: readonly NotificationAction[]): number;
  notifyError(message: string, icon?: IconToken, actions?: readonly NotificationAction[]): number;
  notifyAppError(code: string, details?: unknown, locale?: string): number;
  dismiss(id: number): boolean;
  runAction(noticeId: number, actionId: string): boolean;
  setHistoryLimit(value: number): void;
  clear(): void;
}

const severities: readonly NotificationSeverity[] = ['default', 'success', 'warning', 'danger'];

export function clampHistoryLimit(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_NOTIFICATION_HISTORY_LIMIT;
  return Math.min(MAX_NOTIFICATION_HISTORY_LIMIT,
    Math.max(MIN_NOTIFICATION_HISTORY_LIMIT, Math.round(value)));
}

const defaultSchedule: NotificationSchedule = (callback, delayMs) => {
  const handle = setTimeout(callback, delayMs);
  return () => clearTimeout(handle);
};

export function createNotificationStore(options: NotificationStoreOptions = {}): NotificationStore {
  const notices = signal<readonly ShellNotification[]>([]);
  const dismissed = signal<readonly number[]>([]);
  const limit = signal(clampHistoryLimit(options.historyLimit ?? DEFAULT_NOTIFICATION_HISTORY_LIMIT));
  const defaultAutoDismiss = options.autoDismissMs ?? DEFAULT_AUTO_DISMISS_MS;
  const schedule = options.schedule ?? defaultSchedule;
  const timers = new Map<number, { cancel: () => void; ms: number }>();
  let nextId = 1;

  const active = computed(() => notices().filter(notice => !dismissed().includes(notice.id)));
  const latest = computed(() => notices()[notices().length - 1] ?? null);

  function cancelTimer(id: number): void {
    timers.get(id)?.cancel();
    timers.delete(id);
  }

  function armTimer(notice: ShellNotification): void {
    cancelTimer(notice.id);
    if (notice.autoDismissMs <= 0) return;
    const cancel = schedule(() => dismiss(notice.id), notice.autoDismissMs);
    timers.set(notice.id, { cancel, ms: notice.autoDismissMs });
  }

  function dismiss(id: number): boolean {
    if (!notices().some(notice => notice.id === id) || dismissed().includes(id)) return false;
    cancelTimer(id);
    dismissed.set([...dismissed(), id]);
    return true;
  }

  function normalize(input: AddNotificationInput, severity: NotificationSeverity,
    icon?: IconToken): ShellNotification {
    const tone = input.tone ?? (severity === 'default' ? undefined : severity);
    const resolved: NotificationSeverity = input.severity
      ?? (tone !== undefined && severities.includes(tone as NotificationSeverity)
        ? (tone as NotificationSeverity) : severity);
    return {
      id: nextId++,
      severity: resolved,
      tone,
      icon: input.icon ?? icon,
      message: input.message,
      actions: input.actions ?? [],
      autoDismissMs: input.autoDismissMs ?? defaultAutoDismiss,
    };
  }

  function add(input: AddNotificationInput): number {
    const notice = normalize(input, input.severity ?? 'default');
    const retainedLimit = limit();
    const retained = retainedLimit > 1 ? notices().slice(-(retainedLimit - 1)) : [];
    notices.set([...retained, notice]);
    const kept = new Set(retained.map(entry => entry.id));
    for (const id of [...timers.keys()]) if (!kept.has(id)) cancelTimer(id);
    dismissed.set(dismissed().filter(id => id === notice.id || kept.has(id)));
    armTimer(notice);
    return notice.id;
  }

  const bySeverity = (severity: NotificationSeverity, fallbackIcon: IconToken) => (
    message: string, icon: IconToken = fallbackIcon, actions?: readonly NotificationAction[],
  ): number => add({ message, severity, icon, actions });

  return {
    notices,
    active,
    latest,
    historyLimit: limit,
    add,
    notifySuccess: bySeverity('success', 'mdiCheck'),
    notifyWarning: bySeverity('warning', 'mdiAlertOutline'),
    notifyTip: bySeverity('warning', 'mdiLightbulbOnOutline'),
    notifyError: bySeverity('danger', 'mdiAlertCircleOutline'),
    notifyAppError(code: string, details?: unknown, locale?: string): number {
      options.reportError?.(code, details);
      const meaning = options.meaningForCode?.(code, locale ?? 'en-US') ?? code;
      return bySeverity('danger', 'mdiAlertCircleOutline')(meaning);
    },
    dismiss,
    runAction(noticeId: number, actionId: string): boolean {
      const notice = notices().find(entry => entry.id === noticeId);
      const action = notice?.actions.find(entry => entry.id === actionId);
      if (!notice || !action) return false;
      action.onPress?.();
      dismiss(noticeId);
      return true;
    },
    setHistoryLimit(value: number): void {
      const next = clampHistoryLimit(value);
      limit.set(next);
      if (notices().length > next) {
        const retained = notices().slice(-next);
        notices.set(retained);
        const kept = new Set(retained.map(entry => entry.id));
        for (const id of [...timers.keys()]) if (!kept.has(id)) cancelTimer(id);
        dismissed.set(dismissed().filter(id => kept.has(id)));
      }
    },
    clear(): void {
      notices.set([]);
      dismissed.set([]);
      for (const id of [...timers.keys()]) cancelTimer(id);
    },
  };
}

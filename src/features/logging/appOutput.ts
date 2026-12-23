import { signal } from 'nsh';
import type { Signal } from 'nsh';
import type { AppErrorCode } from './appErrorCatalog';

/** User-facing severities, matching the titlebar notification levels. */
export const APP_OUTPUT_SEVERITIES = ['info', 'success', 'warning', 'error'] as const;
export type AppOutputSeverity = (typeof APP_OUTPUT_SEVERITIES)[number];

export type AppOutputEntry = {
  id: number;
  severity: AppOutputSeverity;
  timestamp: number;
  /** User-visible message text. */
  message: string;
  /** Single-line detail when there is extra context. */
  detail?: string;
  /** Failure classification; only reportAppError entries carry it. */
  code?: AppErrorCode;
};

export type AppOutputInput = Omit<AppOutputEntry, 'id' | 'timestamp'>;

export const APP_OUTPUT_MAX_ENTRIES = 1000;

/**
 * Structured in-memory log buffer. Modules publish user-facing output here
 * instead of mirroring the console. Publishing trims the message, drops
 * empty messages, and caps the buffer (oldest entries fall off).
 */
export class AppOutputBuffer {
  readonly entries: Signal<readonly AppOutputEntry[]> = signal([]);
  private nextId = 1;

  publish(input: AppOutputInput): AppOutputEntry | null {
    const message = input.message.trim();
    if (!message) return null;
    const detail = input.detail?.trim();
    const entry: AppOutputEntry = {
      id: this.nextId,
      severity: input.severity,
      timestamp: Date.now(),
      message,
      ...(detail ? { detail } : {}),
      ...(input.code ? { code: input.code } : {}),
    };
    this.nextId += 1;
    const next = [...this.entries(), entry];
    this.entries.set(next.length > APP_OUTPUT_MAX_ENTRIES
      ? next.slice(next.length - APP_OUTPUT_MAX_ENTRIES)
      : next);
    return entry;
  }

  clear(): void {
    this.entries.set([]);
  }

  list(): readonly AppOutputEntry[] {
    return this.entries();
  }

  /** Entries restricted to the given severities, optionally filtered by text. */
  filter(severities: ReadonlySet<AppOutputSeverity>, query = ''): AppOutputEntry[] {
    const needle = query.trim().toLowerCase();
    return this.entries().filter(entry => {
      if (severities.size > 0 && !severities.has(entry.severity)) return false;
      if (!needle) return true;
      return entry.message.toLowerCase().includes(needle)
        || (entry.detail ?? '').toLowerCase().includes(needle)
        || (entry.code ?? '').toLowerCase().includes(needle);
    });
  }

  counts(): Record<AppOutputSeverity, number> {
    const result: Record<AppOutputSeverity, number> = {
      info: 0, success: 0, warning: 0, error: 0,
    };
    for (const entry of this.entries()) result[entry.severity] += 1;
    return result;
  }
}

/** Shared buffer the shell wires into the output panel. */
export const appOutputBuffer = new AppOutputBuffer();

export function publishAppOutput(input: AppOutputInput): AppOutputEntry | null {
  return appOutputBuffer.publish(input);
}

export function clearAppOutputEntries(): void {
  appOutputBuffer.clear();
}

export function appOutputEntries(): readonly AppOutputEntry[] {
  return appOutputBuffer.entries();
}

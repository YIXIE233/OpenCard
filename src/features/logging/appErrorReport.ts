import { APP_ERROR_CATALOG, getAppErrorMeaning } from './appErrorCatalog';
import type { AppErrorCode } from './appErrorCatalog';
import { publishAppOutput } from './appOutput';

export type AppErrorReport = Error & {
  readonly code: AppErrorCode;
  readonly details?: unknown;
};

export function createAppErrorReport(code: AppErrorCode, details?: unknown): AppErrorReport {
  return Object.assign(
    new Error('[' + code + '] ' + APP_ERROR_CATALOG[code].meaning['zh-CN']),
    { name: 'OpenCardError', code, details },
  );
}

export function formatAppErrorValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'bigint') return value.toString() + 'n';
  if (typeof value === 'symbol' || typeof value === 'function') return String(value);
  if (value instanceof Error) return value.stack || (value.name + ': ' + value.message);
  if (value === undefined) return 'undefined';
  try {
    const seen = new WeakSet<object>();
    const serialized = JSON.stringify(value, (_key, nested: unknown) => {
      if (typeof nested === 'bigint') return nested.toString() + 'n';
      if (nested instanceof Error) {
        return { name: nested.name, message: nested.message, stack: nested.stack };
      }
      if (nested && typeof nested === 'object') {
        if (seen.has(nested)) return '[Circular]';
        seen.add(nested);
      }
      return nested;
    }, 2);
    return serialized ?? String(value);
  } catch {
    return String(value);
  }
}

function compactValue(value: unknown): string {
  return formatAppErrorValue(value).replace(/\s*\n\s*/g, ' ');
}

/**
 * Publishes a classified error to the output buffer. The shell may also
 * pass an onConsole sink if it wants the report mirrored elsewhere.
 */
export function reportAppError(
  code: AppErrorCode,
  details?: unknown,
  options?: { onConsole?: (report: AppErrorReport) => void; locale?: string },
): AppErrorReport {
  const report = createAppErrorReport(code, details);
  const localized = '[' + code + '] '
    + getAppErrorMeaning(code, options?.locale ?? 'zh-CN');
  const diagnostic = localized;
  publishAppOutput({
    severity: 'error',
    code,
    message: details === undefined ? diagnostic : formatAppErrorValue(details) + '\n' + diagnostic,
    ...(details === undefined ? {} : { detail: compactValue(details) }),
  });
  options?.onConsole?.(report);
  return report;
}

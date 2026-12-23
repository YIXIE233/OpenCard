import { sanitizeDiagnosticText } from './feedback';
import type { FeedbackDiagnosticInput } from './feedback';

/** Shape of a host window-error event; the host supplies these fields. */
export interface FeedbackWindowErrorInfo {
  message?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  error?: unknown;
}

export function captureUnknownDiagnostic(
  value: unknown,
  fallbackMessage: string,
): FeedbackDiagnosticInput {
  if (value instanceof Error) {
    return {
      errorName: value.name || 'Error',
      errorMessage: sanitizeDiagnosticText(value.message || fallbackMessage),
      stack: value.stack ? sanitizeDiagnosticText(value.stack) : undefined,
    };
  }
  return {
    errorMessage: sanitizeDiagnosticText(typeof value === 'string' ? value : fallbackMessage),
  };
}

export function captureWindowErrorDiagnostic(
  info: FeedbackWindowErrorInfo,
): FeedbackDiagnosticInput {
  if (info.error !== undefined && info.error !== null) {
    return captureUnknownDiagnostic(info.error, info.message || 'Unhandled application error');
  }
  const location = info.filename
    ? info.filename + ':' + (info.lineno ?? 0) + ':' + (info.colno ?? 0)
    : undefined;
  return {
    errorName: 'Error',
    errorMessage: sanitizeDiagnosticText(info.message || 'Unhandled application error'),
    stack: location ? sanitizeDiagnosticText(location) : undefined,
  };
}

/**
 * Holder for the latest captured diagnostics. NSH has no window listeners:
 * the host wires global error hooks into captureWindowError/captureRejection
 * and passes latest() into the feedback dialog.
 */
export function createFeedbackDiagnostics() {
  let latestDiagnostic: FeedbackDiagnosticInput | undefined;

  const captureUnknown = (value: unknown, fallbackMessage: string): void => {
    latestDiagnostic = captureUnknownDiagnostic(value, fallbackMessage);
  };
  const captureWindowError = (info: FeedbackWindowErrorInfo): void => {
    latestDiagnostic = captureWindowErrorDiagnostic(info);
  };
  const captureRejection = (reason: unknown): void => {
    captureUnknown(reason, 'Unhandled promise rejection');
  };
  const latest = (): FeedbackDiagnosticInput => ({ ...(latestDiagnostic ?? {}) });
  const clear = (): void => {
    latestDiagnostic = undefined;
  };

  return { captureUnknown, captureWindowError, captureRejection, latest, clear };
}

export type FeedbackDiagnosticsHolder = ReturnType<typeof createFeedbackDiagnostics>;

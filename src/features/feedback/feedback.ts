export type FeedbackKind = 'bug' | 'suggestion';
export type FeedbackPage = 'submit' | 'history';

export interface FeedbackEnvironment {
  appVersion: string;
  locale: string;
  platform: string;
}

export interface FeedbackDraft {
  kind: FeedbackKind;
  message: string;
  reproduction?: string;
  expected?: string;
  actual?: string;
  contact?: string;
  includeDiagnostics: boolean;
}

export interface FeedbackDiagnosticInput {
  errorName?: string;
  errorMessage?: string;
  stack?: string;
  logs?: readonly string[];
}

export interface FeedbackDiagnostics {
  errorName?: string;
  errorMessage?: string;
  stack?: string;
  logs?: string[];
}

export interface FeedbackSubmission {
  schemaVersion: 1;
  reportId: string;
  submittedAt: string;
  kind: FeedbackKind;
  message: string;
  reproduction?: string;
  expected?: string;
  actual?: string;
  contact?: string;
  environment: FeedbackEnvironment;
  diagnostics?: FeedbackDiagnostics;
}

export const FEEDBACK_LIMITS = {
  message: 8000,
  detail: 6000,
  contact: 320,
  diagnostic: 12000,
  logLine: 1000,
  logLines: 50,
} as const;

const sensitiveQueryValue =
  /([?&](?:access_?token|api_?key|auth|key|password|secret|token)=)[^&#\s]*/gi;
const credentialedUrl = /(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi;
const windowsAbsolutePath = /\b[A-Za-z]:\\[^\r\n\t"'<>|]*/g;
const unixHomePath = /\/(?:Users|home)\/[^/\s]+(?:\/[^\r\n\t"'<>]*)?/g;
const emailAddress = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const disallowedControlCharacters = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function compactText(value: string, maxLength: number): string {
  return value
    .replace(disallowedControlCharacters, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, maxLength);
}

function optionalText(value: string | undefined, maxLength: number): string | undefined {
  if (!value) return undefined;
  const normalized = compactText(value, maxLength);
  return normalized || undefined;
}

/** Redacts credentials, secrets, local paths and emails from diagnostic text. */
export function sanitizeDiagnosticText(
  value: string,
  maxLength: number = FEEDBACK_LIMITS.diagnostic,
): string {
  return compactText(value, maxLength)
    .replace(credentialedUrl, '$1<credentials>@')
    .replace(sensitiveQueryValue, '$1<redacted>')
    .replace(windowsAbsolutePath, '<local-path>')
    .replace(unixHomePath, '<local-path>')
    .replace(emailAddress, '<email>');
}

export function buildFeedbackDiagnostics(
  input: FeedbackDiagnosticInput,
): FeedbackDiagnostics | undefined {
  const diagnostics: FeedbackDiagnostics = {
    errorName: optionalText(input.errorName, 200),
    errorMessage: input.errorMessage
      ? sanitizeDiagnosticText(input.errorMessage, FEEDBACK_LIMITS.diagnostic)
      : undefined,
    stack: input.stack
      ? sanitizeDiagnosticText(input.stack, FEEDBACK_LIMITS.diagnostic)
      : undefined,
    logs: input.logs
      ?.slice(-FEEDBACK_LIMITS.logLines)
      .map(line => sanitizeDiagnosticText(line, FEEDBACK_LIMITS.logLine))
      .filter(Boolean),
  };
  if (diagnostics.logs?.length === 0) delete diagnostics.logs;
  const hasAny = Object.values(diagnostics).some(value => value !== undefined);
  return hasAny ? diagnostics : undefined;
}

let feedbackSequence = 0;

function fallbackReportId(): string {
  feedbackSequence += 1;
  return 'fb-' + Date.now().toString(16) + '-' + feedbackSequence.toString(16);
}

export function createFeedbackSubmission(
  draft: FeedbackDraft,
  environment: FeedbackEnvironment,
  diagnosticsInput: FeedbackDiagnosticInput = {},
  options: { reportId?: string; submittedAt?: string } = {},
): FeedbackSubmission {
  const message = compactText(draft.message, FEEDBACK_LIMITS.message);
  if (!message) throw new Error('feedback message is required');
  return {
    schemaVersion: 1,
    reportId: options.reportId ?? fallbackReportId(),
    submittedAt: options.submittedAt ?? new Date().toISOString(),
    kind: draft.kind,
    message,
    reproduction: optionalText(draft.reproduction, FEEDBACK_LIMITS.detail),
    expected: optionalText(draft.expected, FEEDBACK_LIMITS.detail),
    actual: optionalText(draft.actual, FEEDBACK_LIMITS.detail),
    contact: optionalText(draft.contact, FEEDBACK_LIMITS.contact),
    environment: {
      appVersion: compactText(environment.appVersion, 64),
      locale: compactText(environment.locale, 32),
      platform: compactText(environment.platform, 160),
    },
    diagnostics: draft.includeDiagnostics
      ? buildFeedbackDiagnostics(diagnosticsInput)
      : undefined,
  };
}

export function isFeedbackKind(value: unknown): value is FeedbackKind {
  return value === 'bug' || value === 'suggestion';
}

export type FeedbackStatus = 'received' | 'answered' | 'closed';

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return value === 'received' || value === 'answered' || value === 'closed';
}

export interface FeedbackSubmitResult {
  reportId: string;
  receiptToken: string;
  status: 'received';
  submittedAt: string;
}

export interface FeedbackStatusResult {
  reportId: string;
  status: FeedbackStatus;
  submittedAt: string;
  updatedAt: string;
  officialResponse?: { text: string; updatedAt: string };
}

export type FeedbackServiceErrorCode = 'unavailable' | 'network' | 'rejected';

export class FeedbackServiceError extends Error {
  readonly code: FeedbackServiceErrorCode;
  readonly cause?: unknown;

  constructor(code: FeedbackServiceErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'FeedbackServiceError';
    this.code = code;
    this.cause = cause;
  }
}

/**
 * The service is configured only for an https endpoint, or plain http on
 * localhost (local development). Parsing is manual; NSH has no URL global.
 */
export function isFeedbackServiceConfigured(endpoint?: string): boolean {
  if (!endpoint) return false;
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i.exec(endpoint.trim());
  if (!match) return false;
  const protocol = (match[1] ?? '').toLowerCase();
  if (protocol === 'https') return true;
  if (protocol !== 'http') return false;
  const authority = match[2] ?? '';
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1);
  const hostname = hostPort.startsWith('[')
    ? hostPort.slice(0, hostPort.indexOf(']') + 1)
    : (hostPort.split(':')[0] ?? '');
  return hostname.toLowerCase() === 'localhost';
}

/** Batch status endpoint: the submit endpoint path with /status appended. */
export function feedbackBatchEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  const suffixAt = trimmed.search(/[?#]/);
  const base = suffixAt >= 0 ? trimmed.slice(0, suffixAt) : trimmed;
  const suffix = suffixAt >= 0 ? trimmed.slice(suffixAt) : '';
  return base.replace(/\/$/, '') + '/status' + suffix;
}

export function createFeedbackEnvironment(info: {
  appVersion?: string;
  locale: string;
  platform?: string;
}): FeedbackEnvironment {
  return {
    appVersion: info.appVersion ?? '',
    locale: info.locale,
    platform: info.platform || 'unknown',
  };
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new FeedbackServiceError('rejected', 'feedback service returned an invalid response');
  }
  return value as Record<string, unknown>;
}

export function parseFeedbackSubmitResult(value: unknown): FeedbackSubmitResult {
  const result = requireRecord(value);
  if (
    typeof result.reportId !== 'string'
    || typeof result.receiptToken !== 'string'
    || result.status !== 'received'
    || typeof result.submittedAt !== 'string'
  ) {
    throw new FeedbackServiceError('rejected', 'feedback service returned an invalid response');
  }
  return {
    reportId: result.reportId,
    receiptToken: result.receiptToken,
    status: 'received',
    submittedAt: result.submittedAt,
  };
}

export function parseFeedbackStatusResult(value: unknown): FeedbackStatusResult {
  const result = requireRecord(value);
  if (
    typeof result.reportId !== 'string'
    || !isFeedbackStatus(result.status)
    || typeof result.submittedAt !== 'string'
    || typeof result.updatedAt !== 'string'
  ) {
    throw new FeedbackServiceError('rejected', 'feedback service returned an invalid response');
  }
  let officialResponse: FeedbackStatusResult['officialResponse'];
  if (result.officialResponse !== undefined) {
    const response = requireRecord(result.officialResponse);
    if (typeof response.text !== 'string' || typeof response.updatedAt !== 'string') {
      throw new FeedbackServiceError('rejected', 'feedback service returned an invalid response');
    }
    officialResponse = { text: response.text, updatedAt: response.updatedAt };
  }
  return {
    reportId: result.reportId,
    status: result.status,
    submittedAt: result.submittedAt,
    updatedAt: result.updatedAt,
    ...(officialResponse ? { officialResponse } : {}),
  };
}

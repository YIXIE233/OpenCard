import { expect, open, test } from 'nsh/test';
import {
  createFeedbackSubmission,
  isFeedbackServiceConfigured,
  parseFeedbackStatusResult,
  parseFeedbackSubmitResult,
  sanitizeDiagnosticText,
} from './feedback';
import type { FeedbackSubmission } from './feedback';
import {
  applyFeedbackRefreshFailure,
  applyFeedbackStatus,
  countUnreadReceipts,
  createFeedbackReceiptStore,
  createReceiptRecord,
  dueReceipts,
  isReceiptUnread,
  MemoryFeedbackReceiptPersistence,
  parseFeedbackReceiptsDocument,
} from './feedbackReceipts';
import type { FeedbackReceiptRecord } from './feedbackReceipts';
import { captureUnknownDiagnostic, createFeedbackDiagnostics } from './feedbackDiagnostics';

const env = { appVersion: '0.5.0', locale: 'en-US', platform: 'test' };
const half = () => 0.5;

test('sanitizeDiagnosticText redacts credentials, tokens, paths and emails', () => {
  expect(sanitizeDiagnosticText('see https://user:pass@example.com/x?token=abc123'))
    .toBe('see https://<credentials>@example.com/x?token=<redacted>');
  expect(sanitizeDiagnosticText('open C:\\Users\\me\\secret.txt\nnow'))
    .toBe('open <local-path>\nnow');
  expect(sanitizeDiagnosticText('/Users/me/file.txt\n/home/me/a'))
    .toBe('<local-path>\n<local-path>');
  expect(sanitizeDiagnosticText('mail me@example.com please'))
    .toBe('mail <email> please');
  expect(sanitizeDiagnosticText('a\r\nb\rc')).toBe('a\nb\nc');
  expect(sanitizeDiagnosticText('x'.repeat(20), 5)).toBe('xxxxx');
});

test('submission builder gates diagnostics, trims logs and requires a message', () => {
  const draft = {
    kind: 'bug' as const,
    message: '  it broke  ',
    reproduction: ' steps ',
    contact: ' me@example.com ',
    includeDiagnostics: false,
  };
  const without = createFeedbackSubmission(draft, env, { errorMessage: 'boom' }, {
    reportId: 'r1',
    submittedAt: '2026-01-01T00:00:00.000Z',
  });
  expect(without.message).toBe('it broke');
  expect(without.reproduction).toBe('steps');
  expect(without.diagnostics).toBeUndefined();
  const logs = Array.from({ length: 60 }, (_, i) => 'line ' + i);
  const withDiag = createFeedbackSubmission(
    { ...draft, includeDiagnostics: true },
    env,
    { errorName: 'TypeError', logs },
    { reportId: 'r2', submittedAt: '2026-01-01T00:00:00.000Z' },
  );
  expect(withDiag.diagnostics?.errorName).toBe('TypeError');
  expect(withDiag.diagnostics?.logs).toHaveLength(50);
  expect(withDiag.diagnostics?.logs?.[0]).toBe('line 10');
  expect(() => createFeedbackSubmission({ ...draft, message: '  ' }, env)).toThrow();
});

test('service config accepts https and localhost http only; parsers are strict', () => {
  expect(isFeedbackServiceConfigured('https://feedback.example.com/collect')).toBe(true);
  expect(isFeedbackServiceConfigured('http://localhost:8787/fb')).toBe(true);
  expect(isFeedbackServiceConfigured('http://example.com/fb')).toBe(false);
  expect(isFeedbackServiceConfigured('not a url')).toBe(false);
  expect(isFeedbackServiceConfigured(undefined)).toBe(false);
  expect(parseFeedbackSubmitResult({
    reportId: 'r', receiptToken: 't', status: 'received', submittedAt: 's',
  }).reportId).toBe('r');
  expect(() => parseFeedbackSubmitResult({ reportId: 'r' })).toThrow();
  expect(parseFeedbackStatusResult({
    reportId: 'r',
    status: 'answered',
    submittedAt: 's',
    updatedAt: 'u',
    officialResponse: { text: 'hi', updatedAt: 'u2' },
  }).officialResponse?.text).toBe('hi');
  expect(() => parseFeedbackStatusResult({
    reportId: 'r', status: 'weird', submittedAt: 's', updatedAt: 'u',
  })).toThrow();
});

test('diagnostics capture handles errors, strings and fallbacks', () => {
  const holder = createFeedbackDiagnostics();
  holder.captureUnknown(new TypeError('bad https://u:p@h.co'), 'fallback');
  expect(holder.latest().errorName).toBe('TypeError');
  expect(holder.latest().errorMessage).toContain('<credentials>@');
  holder.captureRejection('nope');
  expect(holder.latest().errorMessage).toBe('nope');
  holder.captureWindowError({ message: 'boom', filename: 'app.ts', lineno: 3, colno: 7 });
  expect(holder.latest().stack).toContain('app.ts:3:7');
  expect(captureUnknownDiagnostic(42, 'fallback').errorMessage).toBe('fallback');
});

function fakeSubmission(message: string): FeedbackSubmission {
  return createFeedbackSubmission(
    { kind: 'suggestion', message, includeDiagnostics: false },
    env,
    {},
    { reportId: 'r-1', submittedAt: '2026-01-01T00:00:00.000Z' },
  );
}

test('receipt scheduling: initial 30m, status delays, failure backoff cap', () => {
  const submission = fakeSubmission('first line\nsecond line');
  const record = createReceiptRecord(submission, {
    reportId: 'r-1',
    receiptToken: 'tok',
    status: 'received',
    submittedAt: '2026-01-01T00:00:00.000Z',
  }, half);
  expect(record.summary).toBe('first line');
  expect(record.nextCheckAt).toBe('2026-01-01T00:30:00.000Z');

  const received = applyFeedbackStatus(record, {
    reportId: 'r-1',
    status: 'received',
    submittedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T01:00:00.000Z',
  }, '2026-01-01T01:00:00.000Z', half);
  expect(received.nextCheckAt).toBe('2026-01-01T07:00:00.000Z');

  const answered = applyFeedbackStatus(received, {
    reportId: 'r-1',
    status: 'answered',
    submittedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T01:00:00.000Z',
    officialResponse: { text: 'done', updatedAt: '2026-01-02T01:00:00.000Z' },
  }, '2026-01-02T01:00:00.000Z', half);
  expect(answered.nextCheckAt).toBe('2026-01-03T01:00:00.000Z');
  expect(isReceiptUnread(answered)).toBe(true);

  const closed = applyFeedbackStatus(answered, {
    reportId: 'r-1',
    status: 'closed',
    submittedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-05T01:00:00.000Z',
  }, '2026-01-05T01:00:00.000Z', half);
  expect(closed.nextCheckAt).toBeUndefined();

  let failing: FeedbackReceiptRecord = { ...record, nextCheckAt: undefined };
  const expectedDelays = [
    '2026-01-01T00:15:00.000Z',
    '2026-01-01T00:30:00.000Z',
    '2026-01-01T01:00:00.000Z',
    '2026-01-01T01:00:00.000Z',
  ];
  for (const expected of expectedDelays) {
    failing = applyFeedbackRefreshFailure(failing, '2026-01-01T00:00:00.000Z', half);
    expect(failing.nextCheckAt).toBe(expected);
  }
  expect(isReceiptUnread(closed)).toBe(false);
  expect(countUnreadReceipts([answered, closed])).toBe(1);
  expect(dueReceipts([answered], '2026-01-03T01:00:00.000Z')).toHaveLength(1);
  expect(dueReceipts([closed], '2026-01-03T01:00:00.000Z')).toHaveLength(0);
});

test('receipt document parsing drops invalid records and whole invalid docs', () => {
  const doc = parseFeedbackReceiptsDocument({
    schemaVersion: 1,
    records: [
      {
        reportId: 'ok',
        receiptToken: 't',
        kind: 'bug',
        summary: 'fine',
        submittedAt: 's',
        status: 'received',
        updatedAt: 'u',
        failureCount: 2,
      },
      { reportId: 'bad', kind: 'bug' },
      {
        reportId: 'bad2',
        receiptToken: 't',
        kind: 'bug',
        summary: 'x',
        submittedAt: 's',
        status: 'nope',
        updatedAt: 'u',
      },
    ],
  });
  expect(doc.records.map(record => record.reportId)).toEqual(['ok']);
  expect(doc.records[0]?.failureCount).toBe(2);
  expect(parseFeedbackReceiptsDocument('junk').records).toEqual([]);
  expect(parseFeedbackReceiptsDocument({ schemaVersion: 2, records: [] }).records)
    .toEqual([]);
});

test('store persists add/read/status/remove through injected persistence', async () => {
  const store = createFeedbackReceiptStore(new MemoryFeedbackReceiptPersistence());
  const submission = fakeSubmission('hello there');
  await store.add(submission, {
    reportId: 'r-1',
    receiptToken: 'tok',
    status: 'received',
    submittedAt: '2026-01-01T00:00:00.000Z',
  });
  let records = await store.list();
  expect(records).toHaveLength(1);
  expect(records[0]?.summary).toBe('hello there');
  const delayMs = Date.parse(records[0]?.nextCheckAt ?? '') - Date.parse('2026-01-01T00:00:00Z');
  expect(delayMs).toBeGreaterThan(24 * 60_000);
  expect(delayMs).toBeLessThan(36 * 60_000);
  await store.markResponseRead('r-1', 'nope');
  records = await store.list();
  expect(records[0]?.readResponseUpdatedAt).toBeUndefined();
  await store.remove('r-1');
  expect(await store.list()).toEqual([]);
});

test('dialog submits a typed message and shows the success receipt', async () => {
  const app = await open('./FeedbackTestApp.tsx', { width: 900, height: 700 });
  expect(app.shows('feedback-badge')).toBe(true);
  await app.press('Open feedback');
  await app.waitFor('feedback-dialog');
  expect(app.enabled('feedback-submit')).toBe(false);
  await app.type('feedback-message', 'It broke badly');
  expect(app.enabled('feedback-submit')).toBe(true);
  await app.press('feedback-submit');
  await app.waitFor('feedback-success');
  expect(app.texts('feedback-success')[0]).toContain('report-1');
  expect(app.texts('feedback-log')[0]).toContain('submitted:suggestion:It broke badly');
  expect(app.texts('feedback-record-count')[0]).toBe('3');
  await app.press('feedback-cancel');
  await app.waitFor('Open feedback');
  expect(app.shows('feedback-dialog')).toBe(false);
});

test('history lists records, shows responses, marks read and deletes', async () => {
  const app = await open('./FeedbackTestApp.tsx', { width: 900, height: 700 });
  await app.press('Open history');
  await app.waitFor('feedback-history');
  expect(app.shows('feedback-record-seed-answered')).toBe(true);
  expect(app.shows('feedback-record-seed-received')).toBe(true);
  await app.waitFor('feedback-response');
  expect(app.texts('feedback-response')[0]).toContain('planned');
  await app.waitFor('text:read:seed-answered');
  await app.press('role:button[Crash on save]');
  await app.waitFor('feedback-history-summary');
  expect(app.texts('feedback-history-summary')[0]).toBe('Crash on save');
  await app.press('feedback-history-delete');
  await app.waitFor('text:deleted:seed-received');
  expect(app.shows('feedback-record-seed-received')).toBe(false);
});

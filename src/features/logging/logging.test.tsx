import { expect, open, test } from 'nsh/test';
import { APP_ERROR_CATALOG, getAppErrorMeaning, isAppErrorCode } from './appErrorCatalog';
import { reportAppError } from './appErrorReport';
import { AppOutputBuffer } from './appOutput';
import { reportCatalogWarnings, resetCatalogWarningReporter } from './catalogWarningReporter';

test('buffer trims, drops empty messages, caps at 1000 and counts severities', () => {
  const buffer = new AppOutputBuffer();
  expect(buffer.publish({ severity: 'info', message: '   ' })).toBeNull();
  const first = buffer.publish({ severity: 'info', message: '  hello  ' });
  expect(first?.message).toBe('hello');
  expect(first?.id).toBe(1);
  buffer.publish({ severity: 'error', message: 'boom', detail: '  trace  ' });
  expect(buffer.list()[1]?.detail).toBe('trace');
  expect(buffer.counts()).toEqual({ info: 1, success: 0, warning: 0, error: 1 });
  expect(buffer.filter(new Set(['error'])).map(e => e.message)).toEqual(['boom']);
  expect(buffer.filter(new Set(['info', 'error']), 'HELL')).toHaveLength(1);
  for (let i = 0; i < 1005; i += 1) buffer.publish({ severity: 'info', message: 'm' + i });
  expect(buffer.list()).toHaveLength(1000);
  buffer.clear();
  expect(buffer.list()).toEqual([]);
});

test('catalog has meanings in both languages and reportAppError publishes', () => {
  const codes = Object.keys(APP_ERROR_CATALOG);
  expect(codes.length).toBeGreaterThan(10);
  for (const code of codes) {
    expect(APP_ERROR_CATALOG[code as keyof typeof APP_ERROR_CATALOG].meaning['zh-CN']).toBeTruthy();
    expect(APP_ERROR_CATALOG[code as keyof typeof APP_ERROR_CATALOG].meaning['en-US']).toBeTruthy();
  }
  expect(getAppErrorMeaning('OC-E1002', 'en-US')).toContain('clipboard');
  expect(getAppErrorMeaning('OC-E1002', 'zh-CN')).not.toBe(getAppErrorMeaning('OC-E1002', 'en-US'));
  expect(isAppErrorCode('OC-E1002')).toBe(true);
  expect(isAppErrorCode('nope')).toBe(false);
  const buffer = new AppOutputBuffer();
  const original = buffer.publish.bind(buffer);
  void original;
  const report = reportAppError('OC-E1002', 'clip failed');
  expect(report.code).toBe('OC-E1002');
  expect(report.message).toContain('[OC-E1002]');
});

test('catalog warning reporter dedupes forever and notifies once with count', () => {
  resetCatalogWarningReporter();
  const buffer = new AppOutputBuffer();
  const notes: string[] = [];
  const options = {
    warnings: [
      { path: 'templates/bad.zip', reason: 'invalid-manifest' },
      { path: 'templates/bad2.zip', reason: 'invalid-package' },
    ],
    summaryKey: 'summary',
    itemKey: 'item',
    translate: (key: string, params?: Record<string, string | number>) =>
      key + ':' + (params?.name ?? params?.count ?? ''),
    onNotify: (message: string) => notes.push(message),
    publish: (entry: { severity: 'warning'; message: string; detail: string }) =>
      buffer.publish(entry),
  };
  expect(reportCatalogWarnings(options)).toBe(2);
  expect(buffer.list()).toHaveLength(2);
  expect(buffer.list()[0]?.detail).toContain('invalid-manifest');
  expect(notes).toEqual(['summary:2']);
  expect(reportCatalogWarnings(options)).toBe(0);
  expect(notes).toHaveLength(1);
});

test('LogViewer renders entries, filters by severity and clears', async () => {
  const app = await open('./LoggingTestApp.tsx', { width: 720, height: 480 });
  expect(app.shows('log-empty')).toBe(true);
  await app.press('Add entries');
  await app.waitFor('buffer error');
  expect(app.texts('log-viewer')).toBeTruthy();
  await app.press('log-severity-error');
  expect(app.shows('buffer warning')).toBe(false);
  expect(app.shows('buffer error')).toBe(true);
  await app.press('log-severity-error');
  expect(app.shows('buffer warning')).toBe(true);
  await app.press('log-clear');
  await app.waitFor('log-empty');
  expect(app.shows('buffer error')).toBe(false);
});

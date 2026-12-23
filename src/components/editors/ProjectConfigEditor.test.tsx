import { expect, open, test } from 'nsh/test';
import {
  isValidAllowedHost, normalizeAllowedHost, normalizeRemoteHosts, parseDefaultDpi,
} from './ProjectConfigModel';

test('allowed hosts normalize ported rules', () => {
  expect(normalizeAllowedHost('*.Example.COM.')).toBe('*.example.com');
  expect(normalizeAllowedHost('  Example.com ')).toBe('example.com');
  expect(normalizeAllowedHost('bad host!')).toBeNull();
  expect(normalizeAllowedHost('')).toBeNull();
  expect(isValidAllowedHost('cdn.example.co.uk')).toBe(true);
  expect(normalizeRemoteHosts(['Example.com', 'example.COM'])).toEqual(['example.com']);
  expect(normalizeRemoteHosts(['example.com', 'bad host!'])).toBeNull();
});

test('default DPI parses empty as cleared and rejects out-of-range text', () => {
  expect(parseDefaultDpi('600')).toEqual({ ok: true, dpi: 600 });
  expect(parseDefaultDpi('')).toEqual({ ok: true, dpi: null });
  expect(parseDefaultDpi('abc')).toEqual({ ok: false });
  expect(parseDefaultDpi('0')).toEqual({ ok: false });
  expect(parseDefaultDpi('99999')).toEqual({ ok: false });
});

test('project config editor edits fields, cover, remote policy and DPI', async () => {
  const app = await open('./ProjectConfigEditorTestApp.tsx', { platform: 'windows', width: 1000, height: 720 });
  await app.waitFor('images/cover.png');
  await app.waitFor('Cover image is unavailable: images/cover.png');

  // Text fields commit one intent on Enter.
  await app.clear('Project name');
  await app.type('Project name', 'Renamed');
  await app.keyboard.press('enter');
  await app.waitFor('Renamed');
  expect(app.texts('last-intent')[0]).toContain('"type":"set-field"');
  expect(app.texts('last-intent')[0]).toContain('"field":"name"');

  // Removing the cover clears the path.
  await app.press('Remove cover');
  expect(app.texts('last-intent')[0]).toContain('"type":"set-cover"');
  expect(app.texts('last-intent')[0]).toContain('"relativePath":""');

  // Remote policy switch, then an allowlist host row.
  await app.press('Allowlist');
  await app.waitFor('Add host');
  expect(app.texts('last-intent')[0]).toContain('"type":"set-remote-mode"');
  await app.press('Add host');
  await app.type('Allowed host 1', 'Example.COM');
  await app.keyboard.press('enter');
  await app.waitFor('example.com');
  expect(app.texts('last-intent')[0]).toContain('"type":"set-remote-hosts"');
  expect(app.texts('last-intent')[0]).toContain('"example.com"');

  // Default DPI commits the parsed number.
  await app.clear('Default DPI');
  await app.type('Default DPI', '600');
  await app.keyboard.press('enter');
  await app.waitFor('600');
  expect(app.texts('last-intent')[0]).toContain('"type":"set-default-dpi"');
  expect(app.texts('last-intent')[0]).toContain('"dpi":600');
});

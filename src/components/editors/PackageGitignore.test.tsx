import { expect, open, test } from 'nsh/test';
import {
  comparePackageVersions, formatPackageCoordinate, normalizePackageManifest,
  normalizePackageVersion, parsePackageCoordinate,
} from './PackageModel';
import {
  formatGitignoreRule, ineffectiveKeepLines, parseGitignoreRule, readGitignoreRules,
} from './GitignoreModel';

test('package model: coordinate, semver and manifest normalization', () => {
  expect(normalizePackageVersion('v1.2.3')).toBe('1.2.3');
  expect(normalizePackageVersion('1.2')).toBe(null);
  expect(parsePackageCoordinate('acme/demo@1.0.0')).toEqual({
    author: 'acme', name: 'demo', version: '1.0.0',
  });
  expect(parsePackageCoordinate('Acme/demo@1.0.0')).toBe(null);
  expect(formatPackageCoordinate({ author: 'acme', name: 'demo', version: '1.0.0' }))
    .toBe('acme/demo@1.0.0');
  expect(comparePackageVersions('1.0.0-alpha', '1.0.0')).toBe(-1);
  expect(comparePackageVersions('1.0.0', '1.0.0-alpha')).toBe(1);
  expect(comparePackageVersions('2.0.0', '10.0.0')).toBe(-1);
  const manifest = normalizePackageManifest({
    type: 'opencard-resource-package', author: 'acme', name: 'demo', version: 'v1.0.0',
    title: '', public: { fonts: [{ key: 'f', title: '' }, { key: 'f', title: 'Dup' }] },
  });
  expect(manifest?.title).toBe('demo');
  expect(manifest?.public.fonts).toEqual([{ key: 'f', title: 'f' }]);
  expect(normalizePackageManifest({ type: 'other' })).toBe(null);
});

test('gitignore model: parse, format round-trip and ineffective keeps', () => {
  expect(parseGitignoreRule('*.tmp')).toEqual({
    keep: false, match: 'extension', value: 'tmp', scope: '', deep: false,
  });
  expect(parseGitignoreRule('dist/')?.match).toBe('folder');
  expect(parseGitignoreRule('# comment')).toBe(null);
  const deep = parseGitignoreRule('/src/**/gen.ts');
  expect(deep).toEqual({ keep: false, match: 'name', value: 'gen.ts', scope: 'src', deep: true });
  expect(deep ? formatGitignoreRule(deep) : '').toBe('/src/**/gen.ts');
  const entries = readGitignoreRules(['*.tmp', 'node_modules/', '!node_modules/keep.txt']);
  expect(entries.map(e => e.line)).toEqual([0, 1, 2]);
  expect([...ineffectiveKeepLines(entries)]).toEqual([2]);
  expect(parseGitignoreRule('build/**')?.match).toBe('custom');
});

test('package manager lists duplicates, unreadable files and emits intents', async () => {
  const app = await open('./PackageEditorsTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  expect(app.shows('a.ocpack')).toBe(true);
  expect(app.shows('b.ocpack')).toBe(true);
  expect(app.shows('bad.ocpack')).toBe(true);
  // Inspector follows the selection: first card shows the Demo manifest.
  expect(app.shows('Demo')).toBe(true);
  expect(app.shows('fp-1')).toBe(true);
  expect(app.shows('Demo Font')).toBe(true);
  await app.press('bad.ocpack');
  await app.waitFor('corrupt header');
  await app.press('b.ocpack');
  await app.waitFor('Demo B');
  expect(app.shows('Demo B')).toBe(true);
  await app.press('添加包…');
  await app.waitFor('add-package');
  expect([...app.texts('intent')]).toEqual(['add-package']);
});

test('install sends the inspected fingerprint, surfaces failures and clears busy state', async () => {
  const app = await open('./PackageEditorsTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  await app.press('package-install');
  await app.waitFor('text:installed:C:/pkgs/a.ocpack:fp-1');
  await app.press('b.ocpack');
  await app.press('package-install');
  await app.waitFor('Archive changed');
  expect(app.enabled('package-install')).toBe(true);
});

test('package manager confirm-remove only trashes after confirmation', async () => {
  const app = await open('./PackageEditorsTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  await app.press('package-remove');
  await app.waitFor('将 a.ocpack 移到回收站');
  expect(app.texts('intent')).toEqual(['']);
  await app.press('package-remove');
  expect([...app.texts('intent')]).toEqual(['trash-file:C:/pkgs/a.ocpack']);
});

test('builder restores remembered selection; picker cancel keeps the dialog', async () => {
  const app = await open('./PackageEditorsTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  await app.press('open-builder');
  await app.waitFor('package-builder');
  expect(app.shows('Font A')).toBe(true);
  expect(app.shows('Blocks A')).toBe(true);
  // Blocks A was not remembered: its toggle offers joining, Font A offers leaving.
  expect(app.shows('加入包')).toBe(true);
  expect(app.shows('移出包')).toBe(true);
  await app.press('id:tree-row:blocks-a >> 加入包');
  await app.press('build-package');
  expect(app.texts('remembered')[0]).toContain('blocks-a');
  // First pickSavePath cancels: dialog stays open and nothing was built.
  expect(app.shows('package-builder')).toBe(true);
  expect(app.texts('build-request')).toEqual(['']);
  await app.press('build-package');
  await app.waitFor('text:built:fp-built');
  expect(app.texts('build-request')[0]).toContain('build:C:/out/demo.ocpack:acme/demo@1.0.0');
  expect(app.texts('built')).toEqual(['built:fp-built']);
});

test('gitignore editor: add/common patterns and ineffective keep', async () => {
  const app = await open('./PackageEditorsTestApp.tsx', { platform: 'windows', width: 1100, height: 760 });
  await app.press('show-gitignore');
  await app.waitFor('tmp 格式的文件');
  expect(app.shows('不生效')).toBe(true);
  await app.press('.env');
  expect(app.texts('intent')).toEqual(['add-rule:.env']);
  expect(app.shows('文件名是 .env 的文件')).toBe(true);
  await app.press('新规则');
  expect(app.texts('intent')).toEqual(['add-rule:*.tmp']);
});

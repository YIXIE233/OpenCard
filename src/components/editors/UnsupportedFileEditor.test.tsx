import { expect, open, test } from 'nsh/test';
import {
  formatUnsupportedDescription, resolveUnsupportedAbsolutePath, resolveUnsupportedDisplayName,
  resolveUnsupportedFilePresentation, unsupportedFileEditorPresentation,
  DEFAULT_UNSUPPORTED_FILE_LABELS,
} from './UnsupportedFileModel';

test('pure model helpers keep Vue parity for names, paths and presentation', () => {
  expect(resolveUnsupportedAbsolutePath('assets/a.bin', 'D:/project')).toBe('D:/project/assets/a.bin');
  expect(resolveUnsupportedAbsolutePath('assets/a.bin', 'D:/project///')).toBe('D:/project/assets/a.bin');
  expect(resolveUnsupportedAbsolutePath('D:/outside/a.bin', 'D:/project')).toBe('D:/outside/a.bin');
  expect(resolveUnsupportedAbsolutePath('C:\\outside\\a.bin', 'D:/project')).toBe('C:\\outside\\a.bin');
  expect(resolveUnsupportedAbsolutePath('/posix/a.bin', 'D:/project')).toBe('/posix/a.bin');
  expect(resolveUnsupportedAbsolutePath('assets/a.bin')).toBe('assets/a.bin');
  expect(resolveUnsupportedDisplayName('My Name', 'assets/a.bin')).toBe('My Name');
  expect(resolveUnsupportedDisplayName(undefined, 'assets/a.bin')).toBe('a.bin');
  expect(resolveUnsupportedDisplayName(undefined, 'D:\\dir\\a.bin')).toBe('a.bin');
  expect(resolveUnsupportedDisplayName(undefined, 'draft://42')).toBe('42');
  expect(formatUnsupportedDescription('Open “{name}” now', 'a.bin')).toBe('Open “a.bin” now');
  expect(resolveUnsupportedFilePresentation('notes.md')).toEqual({
    id: 'markdown', icon: 'mdiLanguageMarkdownOutline', tone: 'file-markdown',
  });
  expect(resolveUnsupportedFilePresentation('blob.bin')).toEqual({
    id: 'unsupported', icon: 'mdiFileOutline', tone: 'muted',
  });
  expect(resolveUnsupportedFilePresentation('CARD.OCDOCUMENT').icon).toBe('mdiCardsOutline');
  expect(unsupportedFileEditorPresentation({
    displayName: 'a.bin',
    labels: DEFAULT_UNSUPPORTED_FILE_LABELS,
    filePresentation: resolveUnsupportedFilePresentation('a.bin'),
  })).toEqual({
    title: 'a.bin',
    description: 'This file cannot be opened with a built-in editor',
    icon: 'mdiFileOutline',
    iconTone: 'muted',
  });
});

test('prompt reads only on the read-only action and joins relative paths under the root', async () => {
  const app = await open('./UnsupportedFileTestApp.tsx', { platform: 'windows', width: 640, height: 900 });
  expect(app.texts('calls')).toEqual(['none']);
  expect(app.shows('This file cannot be opened with a built-in editor')).toBe(true);
  await app.press('ok-editor-read');
  await app.waitFor('readonly content');
  expect(app.texts('calls')).toEqual(['read:D:/project/assets/reference.bin']);
});

test('system open never reads and leaves the prompt in place', async () => {
  const app = await open('./UnsupportedFileTestApp.tsx', { platform: 'windows', width: 640, height: 900 });
  await app.press('outside-editor-system');
  await app.waitFor('text:open:D:/outside/reference.bin');
  expect(app.texts('calls')).toEqual(['open:D:/outside/reference.bin']);
  expect(app.shows('This file cannot be opened with a built-in editor')).toBe(true);
});

test('a failed read surfaces the readFailed message and stays on the prompt', async () => {
  const app = await open('./UnsupportedFileTestApp.tsx', { platform: 'windows', width: 640, height: 900 });
  await app.press('broken-editor-read');
  await app.waitFor('This file could not be read as text.');
  expect(app.texts('calls')).toEqual(['read:D:/project/assets/broken.bin']);
  expect(app.shows('View as Read-Only Text')).toBe(true);
});

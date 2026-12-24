import { expect, open, test } from 'nsh/test';
import {
  parseProjectTemplateManifest,
  resolveProjectTemplateName,
  validateProjectName,
  validateTemplateDescription,
} from './projectTemplate';
import {
  BUILTIN_TEMPLATES,
  STANDARD_TEMPLATE_KEY,
  TUTORIAL_TEMPLATE_KEY,
  groupTemplates,
  safeTemplateFileName,
  targetPreview,
  toggleExportPathIncluded,
} from './templateCatalog';
import type { ProjectTemplate } from './projectTemplate';

test('builtin catalog has standard with entry and tutorial without, keys prefixed', () => {
  expect(BUILTIN_TEMPLATES.map(tpl => tpl.key)).toEqual([STANDARD_TEMPLATE_KEY, TUTORIAL_TEMPLATE_KEY]);
  expect(BUILTIN_TEMPLATES[0]?.entry).toBe('Card 1.ocdocument');
  expect(BUILTIN_TEMPLATES[1]?.entry).toBeUndefined();
  expect(resolveProjectTemplateName(BUILTIN_TEMPLATES[0]!, 'zh-CN')).toBeTruthy();
  expect(resolveProjectTemplateName(BUILTIN_TEMPLATES[0]!, 'en-US')).toBe('Standard Project');
});

test('groupTemplates sorts user templates by localized name', () => {
  const mk = (id: string, name: string): ProjectTemplate => ({
    schemaVersion: 1, id, name, description: '', key: 'user:' + id, source: 'user',
    rootPath: '', contentPath: '', coverPaths: [],
  });
  const groups = groupTemplates([...BUILTIN_TEMPLATES, mk('b', 'Beta'), mk('a', 'Alpha')], 'en-US');
  expect(groups.builtin.map(tpl => tpl.id)).toEqual(['standard', 'tutorial']);
  expect(groups.user.map(tpl => tpl.id)).toEqual(['a', 'b']);
});

test('manifest parsing enforces schema, safe paths, entry in entries, covers', () => {
  const base = { schemaVersion: 1, id: 'deck', name: 'Deck', description: 'd' };
  expect(parseProjectTemplateManifest({ ...base, entry: 'a.ocdocument', entries: ['a.ocdocument'] })?.id).toBe('deck');
  expect(parseProjectTemplateManifest({ ...base, schemaVersion: 2 })).toBeNull();
  expect(parseProjectTemplateManifest({ ...base, id: 'Bad_Id' })).toBeNull();
  expect(parseProjectTemplateManifest({ ...base, entry: '../evil.ocdocument' })).toBeNull();
  expect(parseProjectTemplateManifest({ ...base, entry: 'a.ocdocument', entries: ['b.ocdocument'] })).toBeNull();
  expect(parseProjectTemplateManifest({ ...base, covers: ['x.txt'] })).toBeNull();
  expect(parseProjectTemplateManifest({ ...base, covers: ['cover.PNG'] })?.covers).toEqual(['cover.PNG']);
});

test('name validation follows Windows rules and previews keep separator style', () => {
  expect(validateProjectName('My Project')).toBeNull();
  expect(validateProjectName('con')).toBe('invalid-project-name');
  expect(validateProjectName('bad/name')).toBe('invalid-project-name');
  expect(validateProjectName('trailing ')).toBe('invalid-project-name');
  expect(validateProjectName('')).toBe('invalid-project-name');
  expect(validateTemplateDescription('x'.repeat(201))).toBe('description-too-long');
  const bs = String.fromCharCode(92);
  expect(targetPreview('D:' + bs + 'Projects' + bs, 'Deck')).toBe('D:' + bs + 'Projects' + bs + 'Deck');
  expect(targetPreview('/home/me', 'Deck')).toBe('/home/me/Deck');
});

test('export toggles protect files, drop dependents, and sanitize file names', () => {
  const state = { entries: ['dir/card.ocdocument'], covers: ['dir/cover.png'], excludedPaths: [] };
  const excluded = toggleExportPathIncluded(state, 'dir');
  expect(excluded.excludedPaths).toEqual(['dir']);
  expect(excluded.entries).toEqual([]);
  expect(excluded.covers).toEqual([]);
  expect(toggleExportPathIncluded(state, 'project.json')).toBe(state);
  expect(toggleExportPathIncluded(excluded, 'dir/card.ocdocument').excludedPaths).toEqual([]);
  expect(safeTemplateFileName('My <Deck>: 2026')).toBe('My -Deck-- 2026');
  expect(safeTemplateFileName('   ')).toBe('template');
});

test('dialog: template selection by click and keyboard, import, delete, create gating', async () => {
  const app = await open('./TemplatesTestApp.tsx', { platform: 'windows', width: 1080, height: 900 });
  await app.press('Open new project');
  await app.waitFor('template-selector');
  expect(app.enabled('new-project-create')).toBe(true);
  await app.press('template-import');
  await app.waitFor('selected');
  expect(app.texts('selected')[0]).toBe('user:mine');
  await app.press('template-option-builtin-tutorial');
  expect(app.texts('selected')[0]).toBe('builtin:tutorial');
  expect(app.shows('template-delete-builtin-tutorial')).toBe(false);
  await app.press('template-option-builtin-standard');
  expect(app.texts('selected')[0]).toBe('builtin:standard');
  await app.keyboard.press('down');
  expect(app.texts('selected')[0]).toBe('builtin:tutorial');
  await app.keyboard.press('up');
  expect(app.texts('selected')[0]).toBe('builtin:standard');
  await app.keyboard.press('End');
  expect(app.texts('selected')[0]).toBe('user:mine');
  await app.press('template-delete-user-mine');
  await app.press('id:confirm-delete-template');
  await app.waitFor('text:deleted:user:mine');
  expect(app.shows('template-option-user-mine')).toBe(false);
  expect(app.texts('selected')[0]).toBe('builtin:standard');
});

test('creation uses the selected tutorial and chosen package, not the initial template', async () => {
  const app = await open('./TemplatesTestApp.tsx', { platform: 'windows', width: 1080, height: 900 });
  await app.press('Open new project');
  await app.press('template-option-builtin-tutorial');
  await app.press('Starter Icons');
  await app.clear('new-project-name');
  expect(app.enabled('new-project-create')).toBe(false);
  await app.type('new-project-name', 'Example');
  await app.press('new-project-create');
  await app.waitFor('text:created:D:/Projects/Example');
  expect(app.texts('created-from')).toEqual(['builtin:tutorial,starter']);
  expect(app.shows('new-project-dialog')).toBe(false);
});

test('failed creation keeps the form open, reports the error and releases the busy gate', async () => {
  const app = await open('./TemplatesTestApp.tsx', { platform: 'windows', width: 1080, height: 900 });
  await app.press('Open new project');
  await app.clear('new-project-name');
  await app.type('new-project-name', 'Force failure');
  await app.press('new-project-create');
  await app.wait(250);
  expect(app.texts('log')[0]).toContain('creation failed');
  expect(app.shows('new-project-dialog')).toBe(true);
  expect(app.enabled('new-project-create')).toBe(true);
});

test('created project whose activation fails keeps the form open for recovery', async () => {
  const app = await open('./TemplatesTestApp.tsx', { platform: 'windows', width: 1080, height: 900 });
  await app.press('Open new project');
  await app.clear('new-project-name');
  await app.type('new-project-name', 'Fail activation');
  await app.press('new-project-create');
  expect(app.texts('created-from')).toEqual(['builtin:standard']);
  expect(app.shows('new-project-dialog')).toBe(true);
  expect(app.enabled('new-project-create')).toBe(true);
});

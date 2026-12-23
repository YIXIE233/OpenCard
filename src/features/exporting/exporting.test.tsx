import { expect, open, test } from 'nsh/test';
import {
  applyRuleKind,
  createExportProfile,
  facesOf,
  matchDpiPreset,
  matchExportDocuments,
  parseExportProfile,
  serializeExportProfile,
  toExportIntent,
  validateExportDraft,
  PDF_EXPORT_DPI,
} from './index';
import type { ExportObjectsIntent, ExportPdfIntent, ExportProfile } from './index';
import { pageRange, pageWheel } from './ExportPreview';

const start = () => open('./ExportStudioTestApp.tsx', {
  platform: 'windows', width: 1100, height: 900,
});

async function openExport(app: Awaited<ReturnType<typeof start>>) {
  await app.press('Open export');
  await app.waitFor('Weekly images');
}

test('page mode loads the real tutorial session read-only and turns isolated preview pages', async () => {
  const app = await start();
  await app.press('Open page');
  await app.waitFor('export-summary');
  await app.waitFor('painted-front');
  expect(app.texts('export-page-label')).toEqual(['1 / 2']);
  expect(Math.abs(app.layout('export-sheet')!.width - 357)).toBeLessThan(2);
  await app.press('export-next');
  await app.waitFor('painted-back');
  expect(app.texts('export-page-label')).toEqual(['2 / 2']);
  await app.press('export-edit');
  await app.waitFor('save-profile');
  await app.press('export-discard');
  await app.waitFor('export-summary');
  await app.press('export-duplicate');
  await app.waitFor('id:export-profile:profile-new-1');
  await app.press('export-delete');
  await app.waitFor('Profile deleted');
  expect(app.shows('id:export-profile:profile-new-1')).toBe(false);
  await app.press('start-export');
  await app.waitFor('cancel-export');
  await app.press('cancel-export');
  await app.waitFor('Export cancelled');
  await app.press('close-export-page');
  expect(app.shows('export-page')).toBe(false);
});

test('wheel threshold and cooldown advance one spread; objects count pairs, PDF handles trailing pages', () => {
  const moves: number[] = [];
  const wheel = pageWheel(d => moves.push(d));
  wheel(0, 39, 0);
  wheel(0, 1, 1);
  wheel(-60, 0, 180);
  wheel(-60, 0, 181);
  expect(moves).toEqual([1, -1]);
  expect(pageRange(3, 6, 'objects', false).label).toEqual({ current: 2, total: 3 });
  expect(pageRange(3, 5, 'pdf', true).label).toEqual({ current: '3–4', total: 5 });
  expect(pageRange(4, 5, 'pdf', true).label).toEqual({ current: 5, total: 5 });
});

test('export profile defaults, serialization and intent forcing are stable', () => {
  const base = createExportProfile('Sample', 'profile-sample');
  expect(base.rule.kind).toBe('images');
  expect(base.documents).toEqual(['**/*.ocdocument']);
  expect(matchDpiPreset(150)).toBe('draft');
  expect(matchDpiPreset(300)).toBe('standard');
  expect(matchDpiPreset(600)).toBe('print');
  expect(matchDpiPreset(999)).toBe('custom');
  expect(facesOf('both')).toEqual(['front', 'back']);

  const serialized = serializeExportProfile(base);
  expect(serialized.endsWith('\n')).toBe(true);
  expect(serialized.includes('"id"')).toBe(false);
  const parsed = parseExportProfile(JSON.parse(serialized), 'profile-sample');
  expect(parsed.name).toBe('Sample');
  expect(parsed.id).toBe('profile-sample');
  expect(parsed.rule.kind).toBe('images');

  const bad: ExportProfile = {
    ...base,
    rule: { ...base.rule, fileName: '{{bogus}}' },
  };
  const codes = validateExportDraft(bad).map(issue => issue.code);
  expect(codes).toContain('unknown-variable');

  const pdfIntent = toExportIntent(applyRuleKind(base, 'pdf')) as ExportPdfIntent;
  expect(pdfIntent.kind).toBe('pdf');
  expect(pdfIntent.dpi).toBe(PDF_EXPORT_DPI);
  expect(pdfIntent.paper.size).toBe('a4');

  const objectsIntent = toExportIntent(
    applyRuleKind(base, 'objects'),
  ) as ExportObjectsIntent;
  expect(objectsIntent.kind).toBe('objects');
  expect(objectsIntent.faces).toBe('both');
  expect(objectsIntent.bleedOverrideMm).toBe(0);
});

test('export dialog switches between images, PDF and objects modes', async () => {
  const app = await start();
  await openExport(app);
  await app.waitFor('Bleed (mm)');
  expect(app.shows('Crop marks')).toBe(false);

  await app.press('PDF');
  await app.waitFor('Crop marks');
  await app.waitFor('300 DPI (imposed PDF)');
  expect(app.shows('Use amount')).toBe(true);
  expect(app.shows('A4 (210 \u00d7 297 mm)')).toBe(true);
  expect(app.shows('Duplex')).toBe(true);

  await app.press('Objects');
  await app.waitFor('Both faces (front + back)');
  expect(app.shows('Crop marks')).toBe(false);
  expect(app.shows('Bleed is forced to 0 mm for objects.')).toBe(true);

  await app.press('Images');
  await app.waitFor('Bleed (mm)');
  expect(app.shows('Format')).toBe(true);
});

test('export dialog switches profiles and persists through the ports', async () => {
  const app = await start();
  await openExport(app);

  await app.press('Print PDF');
  await app.waitFor('300 DPI (imposed PDF)');
  await app.press('Save profile');
  await app.waitFor('text:save:profile-print');
  expect(app.texts('port-log')).toEqual(['save:profile-print']);
  expect(app.texts('export-status')).toEqual(['Profile saved']);

  await app.press('Weekly images');
  await app.waitFor('Bleed (mm)');
  await app.press('Save profile');
  await app.waitFor('text:save:profile-weekly');
  expect(app.texts('port-log')).toEqual(['save:profile-weekly']);

  await app.press('New profile');
  await app.waitFor('text:save:profile-new-1');
  await app.press('Delete profile');
  await app.waitFor('text:delete:profile-new-1');
  expect(app.texts('export-status')).toContain('Profile deleted');
});

test('export dialog shows live progress and can cancel the running job', async () => {
  const app = await start();
  await openExport(app);
  await app.waitFor('export-plan-summary');
  expect(app.texts('export-plan-summary')[0]).toContain('Documents: 2');

  await app.press('start-export');
  await app.waitFor('1 / 4');
  expect(app.shows('Rendering')).toBe(true);
  expect(app.texts('export-plan-summary')[0]).toContain('Files: 4');

  await app.press('Cancel export');
  await app.waitFor('Cancelled');
  expect(app.texts('export-status')).toEqual(['Export cancelled']);
});

test('template validation distinguishes filename and page variables, paths match on directory boundaries', () => {
  const pdf = applyRuleKind(createExportProfile('Deck', 'deck'), 'pdf');
  const rule = pdf.rule;
  if (rule.kind !== 'pdf') throw new Error('expected PDF rule');
  rule.paper.regions.lt = { content: '{{page}} / {{pages}}', textAlign: 'start', verticalAlign: 'top' };
  expect(validateExportDraft(pdf)).toEqual([]);
  rule.fileName = '{{page}}';
  expect(validateExportDraft(pdf)[0]?.code).toBe('unknown-variable');
  expect(matchExportDocuments(['cards/**/hero.ocdocument'], [
    'cards/hero.ocdocument', 'cards/deck/hero.ocdocument', 'cards/superhero.ocdocument',
  ])).toEqual(['cards/hero.ocdocument', 'cards/deck/hero.ocdocument']);
});

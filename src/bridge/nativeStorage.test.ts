import { expect, test } from 'nsh/test';
import { createAppStateStore } from '../features/app-state';
import { patchSettings } from '../features/settings/model';
import { OPEN_CARD_VERSION } from '../features/settings/releaseNotes';
import { nativeStorage } from './nativeStorage';

function fixture() {
  const writes: { path: string; key: string; value: string }[] = [];
  const values = new Map<string, unknown>([
    ['app-state', { projects: { recent: ['C:/Cards'] } }],
    ['app-settings', {
      version: 1, tutorials: { seen: ['workbench'] }, identity: { publisherKey: 'cards' },
      appearance: {
        theme: 'light', locale: 'zh-CN', micaBackground: false,
        themes: { dark: { fontFamily: 'Mono' }, light: { fontFamily: 'Sans' } },
      },
      workspace: { hideDotFiles: false, cdeDotGridSpacingMm: 2.5 },
    }],
    ['update-state', { pending: null, current: { version: OPEN_CARD_VERSION, body: 'notes', publishedAt: null, seenAt: 'seen' } }],
  ]);
  const host = {
    appStorageLoad(_path: string, key: string) {
      if (values.get(key) === 'broken') throw new Error('corrupt-json');
      return JSON.stringify({ value: values.get(key) ?? null });
    },
    appStorageSave(path: string, key: string, value: string) {
      writes.push({ path, key, value });
      values.set(key, JSON.parse(value));
    },
  };
  const storage = nativeStorage(host, 'C:/test', 'bundled', false);
  return { storage, store: createAppStateStore(storage.persistence), values, writes };
}

test('app storage: preserve both themes and map workspace settings and tutorials to the original LazyStore key', async () => {
  const { store, storage, writes } = fixture();
  await store.initialize();
  expect(store.recent()[0]?.path).toBe('C:/Cards');
  expect(store.state().settings.seenReleaseNotesVersion).toBe(OPEN_CARD_VERSION);
  expect(store.state().settings.cdeDotGridSpacingMm).toBe(2.5);
  expect(store.state().seenTutorials).toEqual(['workbench']);
  expect(writes).toHaveLength(0);
  store.updateLayout({ sidebarWidth: 350 });
  store.markTutorialSeen('export');
  store.updateSettings(patchSettings(store.state().settings, { hideDotFiles: true }));
  await store.flush();
  expect(writes.map(w => w.key)).toEqual(['app-state', 'app-settings', 'app-settings']);
  expect(writes[2]!.path).toBe('C:/test/settings.json');
  const settings = JSON.parse(writes[2]!.value);
  expect(settings.appearance.themes.dark.fontFamily).toBe('Mono');
  expect(settings.appearance.themes.light.fontFamily).toBe('Sans');
  expect(settings.workspace.hideDotFiles).toBe(true);
  expect(settings.tutorials.seen).toEqual(['workbench', 'export']);
  expect('settings' in JSON.parse(writes[0]!.value)).toBe(false);
  expect('theme' in settings).toBe(false);
  const restored = createAppStateStore(storage.persistence);
  await restored.initialize();
  expect(restored.state().layout.sidebarWidth).toBe(350);
  expect(restored.state().settings.hideDotFiles).toBe(true);
});

test('app storage: a resize after a failed read does not overwrite either file', async () => {
  const { store, values, writes } = fixture();
  values.set('app-settings', 'broken');
  await store.initialize();
  expect(store.error()).toContain('corrupt-json');
  store.updateLayout({ sidebarWidth: 360 });
  let failed = false;
  try { await store.flush(); } catch { failed = true; }
  expect(failed).toBe(true);
  expect(writes).toHaveLength(0);
});

test('app storage: corrupt release notes do not block settings or overwrite the damaged file', async () => {
  const { store, values, writes } = fixture();
  values.set('update-state', 'broken');
  await store.initialize();
  expect(store.error()).toBe(null);
  expect(store.state().settings.theme).toBe('light');
  store.updateSettings(patchSettings(store.state().settings, { hideDotFiles: true, seenReleaseNotesVersion: OPEN_CARD_VERSION }));
  await store.flush();
  expect(writes.map(w => w.key)).toEqual(['app-settings']);
  expect(values.get('update-state')).toBe('broken');
});

test('app storage: the generated publisher identity survives a restart without a settings change', async () => {
  const { store, storage, values, writes } = fixture();
  values.delete('app-settings');
  await store.initialize();
  const publisher = store.state().settings.publisherKey;
  expect(!!publisher).toBe(true);
  const restored = createAppStateStore(storage.persistence);
  await restored.initialize();
  expect(restored.state().settings.publisherKey).toBe(publisher);
  expect(writes.map(w => w.key)).toEqual(['app-settings']);
});

test('app storage: promote a pending release once, mark it seen without touching the settings file', async () => {
  const { store, storage, values, writes } = fixture();
  values.set('update-state', { current: null, pending: { version: OPEN_CARD_VERSION, body: 'fresh' } });
  await store.initialize();
  expect(storage.releaseNotes()).toBe('fresh');
  expect(store.state().settings.seenReleaseNotesVersion).toBe('');
  expect(JSON.parse(writes[0]!.value).pending).toBe(null);
  store.updateSettings({ ...store.state().settings, seenReleaseNotesVersion: OPEN_CARD_VERSION });
  await store.flush();
  expect(writes.map(w => w.key)).toEqual(['update-state', 'update-state']);
  expect(typeof JSON.parse(writes[1]!.value).current.seenAt).toBe('string');
  await storage.feedback.save({ schemaVersion: 1, records: [] });
  expect(writes[2]!.path).toBe('C:/test/feedback-receipts.json');
  expect(writes[2]!.key).toBe('feedback-receipts');
});

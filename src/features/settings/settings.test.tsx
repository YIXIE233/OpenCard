import { expect, open, test } from 'nsh/test';
import {
  defaultSettings, deletePreset, normalizeHost, normalizeSettings, patchSettings, resolveCommitterIdentity, savePreset,
} from './model';
import { importedPreset } from './presets';

const start = () => open('./SettingsTestApp.tsx', { platform: 'windows', width: 1100, height: 800 });
const startPage = (width = 1440, platform: 'windows' | 'linux' = 'windows') => open('./SettingsTestApp.tsx', {
  platform, width, height: 900, host: { params: { fullPage: true } },
});

const has = (texts: string[], needle: string) => expect(texts.some((x) => x.includes(needle))).toBe(true);

test('normalizeSettings clamps flat fields and maps the original nested shape', () => {
  const d = defaultSettings();
  expect(/^publisher-[0-9a-f]{6}$/.test(d.publisherKey)).toBe(true);
  expect(d.theme).toBe('system');
  expect(d.glassIntensity).toBe(60);
  expect(d.baseFontSize).toBe(13);
  expect(d.networkMode).toBe('deny');
  const clamped = normalizeSettings({ glassIntensity: 999, baseFontSize: 99, accentNeighborAngle: -999 });
  expect(clamped.glassIntensity).toBe(100);
  expect(clamped.baseFontSize).toBe(19);
  expect(clamped.accentNeighborAngle).toBe(-180);
  const nested = normalizeSettings({
    appearance: { theme: 'light', locale: 'en-US', glassIntensity: 30, baseFontSize: 15, transitionSpeed: '2x', micaBackground: true },
    workspace: { autoSave: false, autoSaveIntervalSeconds: 45 },
    network: { mode: 'allowlist', allowedHosts: ['EXAMPLE.com.', '*.cdn.Example.com', 'bad host', 'example.com'] },
    identity: { publisherKey: 'Publisher-One' },
  });
  expect(nested.theme).toBe('light');
  expect(nested.language).toBe('en-US');
  expect(nested.speed).toBe('2x');
  expect(nested.backdrop).toBe(true);
  expect(nested.autoSave).toBe(false);
  expect(nested.publisherKey).toContain('publisher');
  expect(nested.allowedHosts).toEqual(['example.com', '*.cdn.example.com']);
  expect(normalizeHost(' *.Example.COM. ')).toBe('*.example.com');
  expect(normalizeHost('not a host')).toBeNull();
  const patched = patchSettings(nested, { glassIntensity: 500 });
  expect(patched.glassIntensity).toBe(100);
  expect(patched.publisherKey).toBe(nested.publisherKey);
});

test('nested themes persist independently, including user presets and locale filenames', () => {
  const initial = normalizeSettings({ appearance: { locale: 'Français.json', theme: 'light', themes: {
    dark: { colors: { '--oc-accent': '#010203' } }, light: { colors: { '--oc-accent': '#AABBCC' } },
  } } });
  expect(initial.language).toBe('Français.json');
  expect(normalizeSettings({ language: '../x.json' }).language).toBe('system');
  const dark = savePreset(initial.themes.dark, ' Midnight ');
  const state = patchSettings(initial, { themes: { ...initial.themes, dark } });
  expect(state.overrides['--oc-accent']).toBe('#AABBCC');
  const reloaded = normalizeSettings({ appearance: { themes: state.themes, theme: 'dark' } });
  expect(reloaded.overrides['--oc-accent']).toBe('#010203');
  expect(reloaded.presetId).toBe('user:Midnight');
  const renamed = savePreset(reloaded.themes.dark, 'Night');
  expect(renamed.presets.map(p => p.name)).toEqual(['Night']);
  expect(deletePreset(renamed).presets.length).toBe(0);
  expect(normalizeSettings({ themes: { dark: { presetId: 'user:missing' } } }).themes.dark.presetId).toBe('');
  const duplicate = importedPreset('dark', dark, dark.presets, 'Midnight');
  expect(duplicate.presets.length).toBe(1);
  const another = importedPreset('dark', { ...dark, fontFamily: 'Mono' }, dark.presets, 'midnight');
  expect(another.presetId).toBe('user:midnight 2');
  expect(patchSettings(reloaded, { theme: 'light' }).overrides['--oc-accent']).toBe('#AABBCC');
});

test('collaboration keeps the default author stable and normalizes nested commit settings', () => {
  const fallback = defaultSettings().publisherKey;
  for (const publisherKey of ['', 'two words', 'two--dashes', '.leading', 'trailing-']) {
    expect(normalizeSettings({ identity: { publisherKey } }).publisherKey).toBe(fallback);
  }
  const state = normalizeSettings({
    identity: { publisherKey: ' Author.One ' },
    versionControl: { committerName: ' René <A>\n B ', createInitialCommit: false },
  });
  expect(state.publisherKey).toBe('author.one');
  expect(state.createInitialCommit).toBe(false);
  expect(resolveCommitterIdentity(state)).toEqual({ name: 'René A B', email: 'rene-a-b@noreply.example' });
  expect(resolveCommitterIdentity(patchSettings(state, { committerName: '' })))
    .toEqual({ name: 'author.one', email: 'author.one@noreply.example' });
});

test('full-page category focus moves independently from selection, with the reference header and field sizes', async () => {
  // The pinned headless runner only sends raw View key events on simulated Linux.
  const app = await startPage(1440, 'linux');
  const first = 'id:settings-tab-general';
  const last = 'id:settings-tab-versionControl';
  const toggle = app.layout('id:settings-list-toggle')!;
  expect(toggle.height).toBe(22);
  expect(app.layout(first)!.y - toggle.y - toggle.height).toBe(4);
  expect(app.layout(last)!.y - app.layout(first)!.y).toBe(3 * 32);
  await app.press(first);
  await app.keyboard.press('End');
  expect(app.accessibility(first)?.selected).toBe(true);
  await app.keyboard.press('Enter');
  await app.waitFor('id:settings-vc-project');
  expect(app.accessibility(last)?.selected).toBe(true);
  const card = app.layout('id:settings-vc-identity')!;
  const field = app.layout('id:settings-input-publisherKey')!;
  expect(card.width).toBe(720 - 2 * 16);
  expect(field.width).toBe(220);
  expect(field.height).toBe(28);
  expect(field.x + field.width).toBe(card.x + card.width - 8);
  expect(app.layout('id:settings-save')!.width).toBe(22);
});

test('collaboration stacks editors on narrow windows and aligns them with the label inset', async () => {
  const app = await startPage(680);
  await app.press('id:settings-tab-versionControl');
  const card = app.layout('id:settings-vc-identity')!;
  const field = app.layout('id:settings-input-publisherKey')!;
  expect(card.x - app.layout('id:settings-page')!.x).toBe(12);
  expect(field.x - card.x).toBe(8);
  expect(field.width).toBe(220);
  expect(card.height - app.layout('id:settings-vc-project')!.height).toBeGreaterThan(54);
});

test('collaboration cancels drafts on Escape and keeps committed edits dirty across category changes until Save', async () => {
  const app = await startPage(1440, 'linux');
  const save = 'id:settings-save';
  const name = 'id:settings-input-committerName';
  await app.press('id:settings-tab-versionControl');
  await app.clear(name);
  await app.type(name, 'Discard');
  expect(app.value(name)).toBe('Discard');
  expect(app.enabled(save)).toBe(false);
  await app.keyboard.press('Escape');
  expect(app.value(name)).toBe('');
  expect(app.enabled(save)).toBe(false);
  await app.type(name, 'Sam');
  await app.submit(name);
  await app.press('id:settings-tab-general');
  await app.press('id:settings-tab-versionControl');
  expect(app.value(name)).toBe('Sam');
  expect(app.enabled(save)).toBe(true);
  await app.press(save);
  await app.waitUntil(() => app.accessibility(save)?.disabled === true);
  expect(app.texts('id:saved-committer')).toEqual(['Sam']);
  expect(app.value(name)).toBe('Sam');
});

test('collaboration edits author on commit and owns both identity and project actions', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[设置]');
  await app.press('工作区');
  expect(app.shows('settings-vc-project')).toBe(false);
  expect(app.layout('role:adjustable[自动保存间隔]')!.width).toBe(220);
  await app.press('协作');
  await app.waitFor('settings-vc-project');
  // Subtract the header-only card: reference rows are 54px each, with 4px only between rows.
  const frame = app.layout('settings-vc-project')!.height;
  expect(app.layout('settings-vc-identity')!.height - frame).toBe(54);
  expect(app.layout('settings-vc-committer')!.height - frame).toBe(3 * 54 + 2 * 4);
  await app.clear('作者 ID');
  await app.type('作者 ID', 'Author.One');
  has(await app.texts('state'), 'key=publisher-test01');
  await app.submit('作者 ID');
  has(await app.texts('state'), 'key=author.one');
  await app.press('重新生成作者 ID');
  has(await app.texts('state'), 'key=publisher-regenerated');
});

test('dialog opens, sidebar switches pages and Escape closes it', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[设置]');
  expect(app.shows('语言')).toBe(true);
  await app.press('外观');
  await app.waitFor('settings-appearance-theme');
  expect(app.shows('窗口材质')).toBe(true);
  await app.keyboard.press('escape');
  await app.waitFor('Open settings');
  expect(app.shows('role:dialog[设置]')).toBe(false);
});

test('switches commit: tips toggle and backdrop toggle reach parent state', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[设置]');
  await app.press('role:switch[显示小贴士]');
  has(await app.texts('state'), 'tips=0');
  await app.press('外观');
  await app.waitFor('settings-appearance-theme');
  await app.press('role:switch[窗口材质]');
  has(await app.texts('state'), 'backdrop=1');
});

test('language select switches zh-CN/en-US immediately through setLocale', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[设置]');
  await app.press('role:combobox[跟随系统]');
  await app.waitFor('English (en-US)');
  await app.press('English (en-US)');
  has(await app.texts('state'), 'lang=en-US');
  await app.waitFor('Appearance');
  await app.press('Appearance');
  await app.waitFor('Window material');
});

test('glass slider drag commits 100 and theme option group commits light', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[设置]');
  await app.press('外观');
  await app.waitFor('settings-appearance-theme');
  await app.press('浅色');
  has(await app.texts('state'), 'theme=light');
  const slider = 'role:adjustable[玻璃效果强度]';
  await app.drag(slider, { x: app.layout(slider)!.width + 40, y: 0 });
  has(await app.texts('state'), 'glass=100');
});

test('search jumps to the appearance page and pulses the glass row', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[设置]');
  await app.type('搜索设置', '玻璃');
  await app.waitFor('玻璃效果强度');
  await app.press('玻璃效果强度');
  await app.waitFor('settings-appearance-theme');
  expect(app.shows('role:adjustable[玻璃效果强度]')).toBe(true);
});

test('network allowlist adds a normalized host and removes it again', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[设置]');
  expect(app.shows('settings-tab-network')).toBe(false);
  await app.waitFor('settings-network');
  await app.press('仅白名单');
  await app.type('允许的主机', ' *.Example.com. ');
  await app.press('添加主机');
  has(await app.texts('state'), 'hosts=*.example.com');
  await app.press('移除 *.example.com');
  has(await app.texts('state'), 'hosts= ');
});

test('storage and release notes live in General without extra categories', async () => {
  const app = await start();
  await app.press('Open settings');
  await app.waitFor('role:dialog[设置]');
  expect(app.shows('settings-tab-storage')).toBe(false);
  await app.waitFor('settings-storage');
  await app.press('清理缓存');
  has(await app.texts('ports'), 'cleared:1');
  expect(app.shows('settings-tab-updates')).toBe(false);
  expect(app.shows('settings-general-updates')).toBe(true);
});

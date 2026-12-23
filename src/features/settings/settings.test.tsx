import { expect, open, test } from 'nsh/test';
import { defaultSettings, deletePreset, normalizeHost, normalizeSettings, patchSettings, savePreset } from './model';
import { importedPreset } from './presets';

const start = () => open('./SettingsTestApp.tsx', { platform: 'windows', width: 1100, height: 800 });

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

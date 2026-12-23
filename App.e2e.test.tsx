import { expect, open, test } from 'nsh/test';

test('Windows desktop: tutorial, editing, print export, settings and version control', async () => {
  const app = await open('./App.tsx', { width: 1440, height: 900,
    host: { params: { temporaryWorkspace: true } } });
  const press = (id: string) => app.press('id:' + id);
  const ready = async (id: string, timeout = 10000) => {
    try { await app.waitFor('id:' + id, { timeout }); }
    catch (error) { console.error(app.texts().join(' ').slice(-900)); throw error; }
  };
  const capture = async (name: string) => {
    await app.wait(650);
    const bytes = await app.screenshot('artifacts/qa/' + name + '.png');
    expect(bytes.length).toBeGreaterThan(10000);
    console.log(name, bytes.length);
  };
  await ready('welcome');
  await ready('welcome-covers');
  await ready('welcome-gravity');
  await app.wait(2400);
  await capture('01-welcome-dark');
  await press('toggle-theme');
  await app.wait(1200);
  await capture('02-welcome-light');
  await press('welcome-tutorial');
  await ready('card-design-editor');
  expect(app.texts().join(' ')).toContain('四色数字牌');
  await ready('stage-visible');
  expect(app.count('id:oc-card-stage-unavailable')).toBe(0);
  await capture('03-card-designer');
  await press('cde-table');
  await ready('grid-corner');
  await capture('04-transposed-grid');
  await press('cde-table');
  await press('cde-text');
  await ready('markup-editor');
  await press('richtext-mode-source');
  const text = '\n@style(b,color=#4276fa,stroke=#173479 0.2mm,shadow=#889aba 1mm 1mm 1mm){OpenCard} {{card.name}}';
  await app.paste('id:richtext-source', { text });
  await press('richtext-mode-rich');
  await ready('richtext-canvas');
  await capture('05-richtext-editor');
  await press('rich-cancel');
  await press('cde-export');
  await ready('save-profile');
  await press('save-profile');
  await press('start-export');
  await ready('pdf-raster', 120000);
  await capture('06-pdf-preview');
  await press('open-settings');
  await press('settings-tab-appearance');
  await ready('settings-appearance-theme');
  await ready('settings-preview-waterfall');
  await ready('settings-appearance-motion');
  await capture('07-settings-appearance');
  await press('settings-close');
  await app.wait(400);
  await press('toggle-theme');
  await app.wait(1200);
  await press('open-profile');
  await ready('native-code');
  await ready('oc-code-minimap-frame');
  await press('toggle-git');
  await ready('git-workbench');
  await ready('git-name');
  await app.paste('id:git-name', { text: 'OpenCard QA' });
  await app.paste('id:git-email', { text: 'qa@example.invalid' });
  await press('git-save-identity');
  await ready('git-changes');
  await capture('08-code-minimap-git');
  expect(app.count('id:git-error')).toBe(0);
  await ready('idle-0-0-backdrop-4-dxc-true');
}, 300000);

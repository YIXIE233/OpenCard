// Original Vue app in Edge. Only the Tauri file/window boundary is simulated.
// Run from opencard-nsh with playwright-core on NODE_PATH. No writes to the original checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2] ?? '../main/opencard-app');
const out = resolve('artifacts/qa');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const commit = git('rev-parse', 'HEAD');
assert.equal(commit, 'f5b7b65fd3e76040e5a2c6621ae9fd2442dda6b2');
assert.equal(git('status', '--porcelain', '--', 'src', 'src-tauri/resources/templates'), '');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const dep = file => import(pathToFileURL(resolve(root, 'node_modules', file)).href);
const { build } = await dep('vite/dist/node/index.js');
const { default: vue } = await dep('@vitejs/plugin-vue/dist/index.mjs');
const expose = [
  "import { useAppPages } from './features/shell/composables/useAppPages'",
  "import { useProjectStore } from './features/workspace/store/projectStore'",
  'window.qa = { useAppPages, useProjectStore, useAppSettingsStore }',
].join('\n');
const bundle = await build({
  root, configFile: false, logLevel: 'error', cacheDir: resolve(out, 'preview-vite-cache'),
  plugins: [vue(), {
    name: 'tutorial-entry', enforce: 'pre',
    transform(src, id) { if (id.endsWith('/src/main.ts')) return src + '\n' + expose; },
  }],
  build: { write: false, minify: false, reportCompressedSize: false },
});
const files = new Map(bundle.output.map(x => ['/' + x.fileName, x.type === 'chunk' ? x.code : x.source]));
const doc = '四色数字牌.ocdocument', project = 'D:/Fixture/新手教程';
files.set('/card.json', await readFile(resolve(root, 'src-tauri/resources/templates/tutorial/content', doc)));
files.set('/locale.json', await readFile('assets/resources/templates/tutorial/content/.opencard/locale.json'));
files.set('/project.json', JSON.stringify({ name: '新手教程', version: '1.0.0', openCardVersion: '0.5.0' }));
const viewport = { width: 1440, height: 900 }, dpr = 1.5;
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--force-device-scale-factor=' + dpr] });
const frames = [];
try {
  const page = await browser.newPage({ viewport, deviceScaleFactor: dpr, locale: 'zh-CN', colorScheme: 'light' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== 'https://opencard.example' || !files.has(pathname)) return route.abort();
    const ext = pathname.split('.').pop();
    const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml' };
    return route.fulfill({ body: files.get(pathname), contentType: mime[ext] ?? 'application/octet-stream' });
  });
  await page.addInitScript(({ project, doc }) => {
    const path = p => String(p ?? '').replaceAll('\\', '/').replace(/\/+$/, '');
    const data = new Map([[project + '/' + doc, '/card.json'], [project + '/.opencard/project.json', '/project.json'],
      [project + '/.opencard/locale.json', '/locale.json']]);
    const entries = p => (p === project ? [doc, '.opencard'] : p === project + '/.opencard' ? ['project.json'] : [])
      .map(name => ({ name, isDirectory: name === '.opencard', isFile: name !== '.opencard', isSymlink: false }));
    const exists = p => data.has(p) || p === project || p === project + '/.opencard';
    let id = 0;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      plugins: { path: { sep: '\\', delimiter: ';' } }, transformCallback: () => ++id, unregisterCallback() {},
      convertFileSrc: p => location.origin + (data.get(path(p)) ?? '/missing'),
      async invoke(cmd, a = {}) {
        const p = path(a.path);
        switch (cmd) {
          case 'plugin:app|version': return '0.5.0';
          case 'plugin:app|name': return 'OpenCard';
          case 'plugin:event|listen': return ++id;
          case 'plugin:window|is_maximized': case 'plugin:window|is_fullscreen': return false;
          case 'plugin:window|scale_factor': return devicePixelRatio;
          case 'plugin:path|resolve_directory': return 'D:/Fixture' + (p ? '/' + p : '');
          case 'plugin:path|basename': return p.split('/').pop();
          case 'plugin:path|resolve': case 'plugin:path|join': return path(a.paths.join('/'));
          case 'plugin:path|dirname': return p.split('/').slice(0, -1).join('/');
          case 'plugin:fs|exists': return exists(p);
          case 'plugin:fs|read_file': case 'plugin:fs|read_text_file':
            if (!data.has(p)) throw Error('No fixture: ' + p);
            return (await fetch(data.get(p))).arrayBuffer();
          case 'plugin:fs|stat': case 'plugin:fs|lstat':
            return { isFile: data.has(p), isDirectory: !data.has(p), isSymlink: false, size: 0, mtime: null };
          case 'plugin:fs|read_dir': return entries(p);
          case 'read_project_directory': return { entries: entries(p), done: true };
          case 'watch_directory': return 'fixture-watch';
          case 'measure_directories_bytes': return a.directories.map(() => 0);
          default: return /^(list_|get_pending|take_|scan_)/.test(cmd) ? [] : null;
        }
      },
    };
  }, { project, doc });
  await page.goto('https://opencard.example/index.html');
  await page.waitForSelector('.shell-root');
  await page.evaluate(async ({ project, doc }) => {
    const settings = window.qa.useAppSettingsStore();
    await settings.updateSetting('appearance.theme', 'light');
    await settings.updateSetting('appearance.transitionSpeed', 'off');
    await settings.updateSetting('tutorials.seen', ['overview', 'workbench', 'blueprint']);
    await window.qa.useProjectStore().setProjectPath(project);
    const { application } = window.qa.useAppPages();
    await application.lifecycle.ensureProjectTreeLoaded();
    await application.handleExternalOpenPaths([project + '/' + doc]);
  }, { project, doc });
  const selector = '.card-design-editor__transform-preview-';
  const host = page.locator(selector + 'host'), frame = page.locator(selector + 'frame');
  const button = name => page.getByRole('button', { name, exact: true });
  await host.waitFor();
  await button('暂时跳过').click();
  await page.locator('.oc-tutorial-layer').waitFor({ state: 'hidden' });
  await button('知道了').click();
  await page.locator('.oc-dialog__backdrop').waitFor({ state: 'hidden' });
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]), [viewport.width, viewport.height, dpr]);
  const sample = async (name, capture = false) => {
    const state = await page.evaluate(selector => {
      const bounds = e => {
        if (!e) return null;
        const { x, y, width, height } = e.getBoundingClientRect();
        return [x, y, width, height];
      };
      const frame = document.querySelector(selector + 'frame');
      const main = document.querySelector('.card-viewport');
      return {
        zoom: [...document.querySelectorAll('input')].find(input => input.value.endsWith('%'))?.value,
        stage: bounds(main.querySelector('.card-viewport-stage')),
        main: bounds(main), client: [main.clientWidth, main.clientHeight],
        info: bounds(document.querySelector('.card-viewport-bottom-info')),
        panel: bounds(frame.closest('.oc-card')),
        next: frame.closest('.oc-card').querySelector('button[aria-label]').ariaLabel,
        host: bounds(document.querySelector(selector + 'host')), face: bounds(document.querySelector(selector + 'viewport')),
        rect: bounds(frame), opacity: getComputedStyle(frame).opacity, focused: document.activeElement === frame,
        hidden: frame.getAttribute('aria-hidden'), tabIndex: frame.tabIndex,
      };
    }, selector);
    console.log(name, JSON.stringify(state));
    if (capture) {
      const path = resolve(out, 'original-designer-preview-' + name + '.png');
      state.sha256 = createHash('sha256').update(await page.screenshot({ path })).digest('hex');
    }
    const record = { name, ...state };
    frames.push(record);
    return record;
  };
  await mkdir(out, { recursive: true });
  await page.waitForTimeout(700);
  const controls = await page.locator('.card-design-editor__face-tools').evaluate(el => {
    return [el, ...el.querySelectorAll('button,input,[role="separator"]')].map(control => {
      const { x, y, width, height } = control.getBoundingClientRect();
      return { name: control.ariaLabel, bounds: [x, y, width, height] };
    });
  });
  console.log('controls', JSON.stringify(controls));
  await sample('fit', true);
  await button('切换到纯白背景').click();
  await sample('white');
  await button('切换到纯黑背景').click();
  await button('切换到数据表视图').click();
  await button('切换到设计视图').click();
  await button('切换到棋盘格背景').waitFor();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(1000);
  await sample('black', true);
  await button('切换到棋盘格背景').click();
  await host.hover();
  for (const name of ['wheel', 'zoom']) {
    await host.evaluate(element => {
      const stage = document.querySelector('.card-viewport-stage');
      const changes = [];
      let wheel;
      element.addEventListener('wheel', e => {
        wheel = [e.clientX, e.clientY, e.deltaY, e.deltaMode];
      }, { once: true });
      const observer = new MutationObserver(() => {
        const { x, y, width } = stage.getBoundingClientRect();
        const zoom = [...document.querySelectorAll('input')].find(input => input.value.endsWith('%'))?.value;
        const handle = element.querySelector('.card-design-editor__transform-preview-frame');
        const box = handle.getBoundingClientRect();
        changes.push([performance.now(), x, y, width, zoom, handle.tabIndex, box.x, box.y, box.width, box.height]);
      });
      observer.observe(stage, { attributes: true, attributeFilter: ['style'] });
      window.endTrace = () => { observer.disconnect(); return { wheel, motion: changes }; };
    });
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(1000);
    const state = await sample(name, name === 'zoom');
    Object.assign(state, await page.evaluate(() => window.endTrace()));
    console.log(name, state.wheel, state.motion.length, 'frames', state.motion.map(row => row[4]).join(' '));
  }
  const box = await frame.boundingBox();
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y - 16, { steps: 6 });
  await page.mouse.up();
  await sample('drag');
  await page.keyboard.press('ArrowRight');
  await sample('right');
  await page.keyboard.press('Shift+ArrowDown');
  await sample('down');
  await page.getByRole('button', { name: /^适应窗口/ }).click();
  await page.waitForTimeout(1000);
  await sample('reset');
  assert.deepEqual(errors, []);
  const [fit, white, black, wheel, zoom, drag, right, down, reset] = frames;
  assert.deepEqual([fit.next, white.next, black.next], ['切换到纯白背景', '切换到纯黑背景', '切换到棋盘格背景']);
  assert.equal(zoom.next, fit.next);
  assert.deepEqual([fit.zoom, wheel.zoom, zoom.zoom, reset.zoom], ['194%', '279%', '399%', '194%']);
  for (const [from, to, count] of [[black, wheel, 30], [wheel, zoom, 31]]) {
    assert.deepEqual(to.wheel, [486, 706, -240, 0]);
    assert.equal(to.motion.length, count);
    const width = from.stage[2] + (to.stage[2] - from.stage[2]) * 0.25;
    assert.equal(Math.round(to.motion[0][3] * dpr), Math.round(width * dpr));
  }
  assert.deepEqual(reset.rect, fit.rect);
  assert.deepEqual(black.stage, fit.stage);
  for (const state of frames) {
    const visible = [zoom, drag, right, down].includes(state);
    assert.equal(state.opacity, visible ? '1' : '0');
    assert.equal(state.tabIndex, visible ? 0 : -1);
    assert.equal(state.hidden, visible ? null : 'true');
    assert.equal(state.focused, [drag, right, down].includes(state));
    assert.equal(!!state.info, [fit, white, black, reset].includes(state));
  }
  const scale = fit.face[3] / 88;
  const moved = (a, b, dx, dy) => {
    assert(Math.abs(b.rect[0] - a.rect[0] - dx) < 0.001);
    assert(Math.abs(b.rect[1] - a.rect[1] - dy) < 0.001);
  };
  moved(zoom, drag, 12, -16);
  moved(drag, right, 10 * scale, 0);
  moved(right, down, 0, 40 * scale);
  await writeFile(resolve(out, 'original-designer-preview.json'), JSON.stringify({ commit, viewport, dpr, controls, frames }, null, 2));
} finally {
  await browser.close();
}

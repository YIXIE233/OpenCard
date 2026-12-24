// Run from opencard-nsh with playwright-core on NODE_PATH and Edge installed.
// Vite builds the original component in memory. No dev server, Tauri IPC or original-tree writes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2] ?? '../main/opencard-app');
const output = resolve('artifacts/qa');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const commit = git('rev-parse', 'HEAD');
assert.equal(commit, 'f5b7b65fd3e76040e5a2c6621ae9fd2442dda6b2');
assert.equal(git('status', '--porcelain', '--', 'src'), '', 'original source must be clean');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const dep = file => import(pathToFileURL(resolve(root, 'node_modules', file)).href);
const { build } = await dep('vite/dist/node/index.js');
const { default: vue } = await dep('@vitejs/plugin-vue/dist/index.mjs');

// Match TreeTestApp.DragTrees. All hit testing, drop planning and animation belong to the original tree.
const entry = resolve(root, 'src/qa-tree-entry.js').replaceAll('\\', '/');
const fixture = `
  import { createApp, h, ref } from 'vue';
  import OcTree from './components/standard/OcTree.vue';
  import OcText from './components/base/OcText.vue';
  import { setOcTheme, setOcTransitionSpeed } from './shared/ui/foundation/theme';
  import './features/shell/shell.css';
  import './styles.css';
  setOcTheme('dark');
  setOcTransitionSpeed('1x');
  const rootKeys = ['First', 'Pressed', 'Target', 'Blocked'];
  const items = new Map(rootKeys.map(label => [label, { label, draggable: true }]));
  const data = { rootKeys, items, children: new Map() };
  const moved = ref('none');
  const tree = id => h(OcTree, {
    id, data, selectedKeys: ['First', 'Pressed'], selectionMode: 'multiple',
    dropRule: ({ targetKey }) => targetKey === 'Blocked' ? { denied: 'Refused' } : { label: 'Move here' },
    onMove: event => { moved.value = [id, event.keys.join(','), event.targetKey, event.position].join(':'); },
  });
  const app = createApp({ render: () => h('div', {
    style: { padding: '40px', display: 'flex', flexDirection: 'column' },
  }, [h(OcText, { id: 'result' }, () => moved.value), tree('source'), tree('other')]) });
  app.config.globalProperties.$t = key => key;
  app.mount('#app');
`;
const bundle = await build({
  root, configFile: false, logLevel: 'warn', cacheDir: resolve(output, 'tree-vite-cache'),
  plugins: [vue(), {
    name: 'tree-fixture',
    resolveId: id => id === entry ? entry : null,
    load: id => id === entry ? fixture : null,
  }],
  build: {
    write: false, cssCodeSplit: false, assetsInlineLimit: Infinity,
    rollupOptions: { input: entry, output: { format: 'iife', inlineDynamicImports: true } },
  },
});
const script = bundle.output.find(asset => asset.type === 'chunk' && asset.isEntry);
const css = bundle.output.find(asset => asset.fileName.endsWith('.css'));
const reset = (await readFile(resolve(root, 'src/App.vue'), 'utf8')).match(/<style>([\s\S]*?)<\/style>/)?.[1];
assert.ok(reset, 'App.vue global reset not found');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const viewport = { width: 500, height: 480 };
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1.5, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.abort());
  const start = Date.UTC(2025, 0, 1);
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1000);
  await page.setContent('<!doctype html><html><body><div id="app"></div></body></html>');
  await page.addStyleTag({ content: reset });
  await page.addStyleTag({ content: css.source });
  await page.addScriptTag({ content: script.code });
  // NSH paints through +100 ms at the +110 ms capture (6 x 16.667 ms). Start the
  // gesture 4 ms before a Playwright frame so its 16 ms clock paints through +100 too.
  await page.clock.runFor(500);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  assert.deepEqual(errors, []);
  const row = key => page.locator('#source [data-oc-tree-key="' + key + '"] .oc-tree__row');
  const pressed = await row('Pressed').boundingBox({ timeout: 3000 });
  assert.deepEqual(pressed, { x: 40, y: 89, width: 420, height: 28 });
  const point = { x: pressed.x + pressed.width / 2, y: pressed.y + pressed.height / 2 };
  const trace = { commit, browser: browser.version(), viewport, dpr: 1.5, pressed, point, frames: [] };
  await mkdir(output, { recursive: true });
  async function capture(name, elapsed, hold) {
    const frame = await page.evaluate(({ elapsed, hold }) => {
      const drag = document.querySelector('.oc-tree-drag');
      const card = drag.querySelector('.oc-tree-drag__node');
      // Playwright's JS clock drives the original rAF curve but not CSS. Seek the live
      // transitions using their own easing, rather than sampling at screenshot wall time.
      const animations = drag.getAnimations({ subtree: true }).map(a => {
        a.pause();
        a.currentTime = a instanceof CSSAnimation || elapsed === null ? hold + (elapsed ?? 0) : elapsed;
        return [a.animationName ?? a.transitionProperty, a.currentTime];
      });
      const rect = card.getBoundingClientRect();
      return {
        now: performance.now(), animations, closing: drag.classList.contains('is-closing'),
        tip: drag.querySelector('.oc-tree-drag__head').getAttribute('transform'),
        line: drag.querySelector('.oc-tree-drag__line').getAttribute('d'),
        card: { text: card.textContent, rect: rect.toJSON(), opacity: getComputedStyle(card).opacity },
        hint: drag.querySelector('.oc-tree-drag__label')?.textContent,
      };
    }, { elapsed, hold });
    const png = await page.screenshot({ path: resolve(output, 'original-tree-drag-' + name + '.png') });
    trace.frames.push({ name, hold, elapsed, ...frame, sha256: createHash('sha256').update(png).digest('hex') });
    return frame;
  }
  // The Windows test agent can freeze the whole drag, but not hold it. Keep the
  // nonzero-hold reference as independent evidence; never compare it as the frozen gesture.
  for (const hold of [0, 208]) {
    const prefix = hold ? 'held-' : '';
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 130, point.y + 64, { steps: 14 });
    if (hold) {
      await page.clock.runFor(hold);
      const held = await capture('held', null, hold);
      assert.equal(held.hint, 'Refused');
      assert.equal(held.card.text, 'Pressed2');
    }
    await page.evaluate(() => {
      const start = performance.now();
      window.treeFrames = [];
      function sample(now) {
        if (now - start > 110) return;
        window.treeFrames.push(now - start);
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    await page.mouse.up();
    const released = await capture(prefix + 'release', 0, hold);
    assert.ok(released.closing);
    assert.equal(released.card.text, 'Pressed2');
    await page.clock.runFor(110);
    const returning = await capture(prefix + 'return', 110, hold);
    const elapsed = await page.evaluate(() => window.treeFrames);
    trace.frames.at(-1).raf = elapsed;
    console.log('Original rAF through +110 ms', elapsed);
    assert.equal(elapsed.at(-1), 100, 'Reference frame clock changed, do not compare different curve samples');
    assert.ok(returning.card.rect.x < released.card.rect.x);
    await page.clock.runFor(162);
    assert.equal(await page.locator('.oc-tree-drag').count(), 0);
    assert.equal(await page.locator('#result').textContent(), 'none');
  }
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'original-tree-drag.json'), JSON.stringify(trace, null, 2) + '\n');
  console.log('Original tree: denied, returned and closed without a move.', trace.frames.map(f => f.tip));
} finally {
  await browser.close();
}

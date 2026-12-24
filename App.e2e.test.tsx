import { expect, open, test } from 'nsh/test';

test('Tree motion: capture the release and return of a denied multi-drag', async () => {
  const app = await open('./src/components/standard/TreeTestApp.tsx', {
    width: 500, height: 480, clock: {}, host: { params: { drag: true, trace: true } },
  });
  const source = 'id:source >> id:tree-row:Pressed >> role:treeitem';
  const pressed = app.layout(source)!;
  expect(Math.round(pressed.x + pressed.width / 2)).toBe(250);
  expect(Math.round(pressed.y + pressed.height / 2)).toBe(103);
  // Windows has no dragAndHold. Freeze the native clock around release, not a constructed preview.
  app.clock!.pause();
  await app.drag(source, { x: 130, y: 64 });
  expect(app.texts('id:move-result')).toEqual(['none']);
  const released = app.layout('id:tree-drag-card')!;
  expect(released.width).toBeGreaterThan(48);
  expect(Math.round(released.x)).toBe(392);
  expect(Math.round(released.y)).toBe(179);
  await app.screenshot('artifacts/qa/tree-drag-release.png');
  await app.clock!.runFor(110);
  const returning = app.layout('id:tree-drag-card')!;
  console.log('Tree release / +110 ms (DIP)', JSON.stringify([released, returning].map(b => [b.x, b.y, b.width, b.height])));
  expect(returning.x).toBeLessThan(released.x - 65);
  expect(returning.x).toBeGreaterThan(released.x - 130);
  await app.screenshot('artifacts/qa/tree-drag-return.png');
  await app.clock!.runFor(150);
  expect(app.shows('id:tree-drag-curve')).toBe(false);
  expect(app.texts('id:move-result')).toEqual(['none']);
});

async function tutorial(staticSample = false, attachIcons = true, clock = false) {
  const app = await open('./App.tsx', { width: 1440, height: 900,
    clock: clock ? {} : undefined,
    host: { params: { temporaryWorkspace: true, reduceMotion: staticSample } } });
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
  const labels = (...expected: string[]) => {
    const screen = app.texts().join(' ');
    for (const label of expected) expect(screen).toContain(label);
  };
  await ready('welcome');
  await ready('welcome-covers');
  await ready('welcome-gravity');
  if (!staticSample) {
    await app.wait(2400);
    await capture('01-welcome-dark');
  }
  await press('rail-settings');
  await press('settings-tab-appearance');
  await app.press('浅色');
  await app.wait(1200);
  await press('rail-welcome');
  if (!staticSample) await capture('02-welcome-light');
  await press('welcome-new');
  await press('template:builtin:tutorial');
  await app.clear('id:new-project-name');
  await app.paste('id:new-project-name', { text: '新手教程' });
  await press('new-project-browse');
  if (attachIcons) await app.press('Game Icons');
  if (!staticSample) await capture('create');
  await press('new-project-create');
  await ready('card-design-editor');
  await app.waitFor('结束引导');
  await app.press('结束引导');
  expect(app.texts().join(' ')).toContain('四色数字牌');
  await ready('stage-visible');
  labels('属性', '常规', '名称', '注释', '尺寸', '宽度', '高度');
  expect(app.count('id:oc-card-stage-unavailable')).toBe(0);
  return { app, press, ready, labels, capture };
}

test('Draft: standalone empty card, consecutive names, save and switch back', async () => {
  const app = await open('./App.tsx', { width: 1440, height: 900, host: { params: { temporaryWorkspace: true } } });
  await app.waitFor('id:welcome', { timeout: 15000 });
  await app.keyboard.press('mod+shift+n');
  await app.waitFor('id:card-design-editor', { timeout: 15000 });
  await app.waitFor('id:stage-visible');
  await app.waitFor('[草稿] UNTITLED');
  expect(app.count('id:oc-card-stage-unavailable')).toBe(0);
  expect(app.texts().join(' ').includes('四色数字牌')).toBe(false);
  await app.keyboard.press('mod+shift+n');
  await app.waitFor('[草稿] UNTITLED-2');
  await app.keyboard.press('mod+s');
  await app.waitFor('[外部] UNTITLED-2');
  await app.press('[草稿] UNTITLED');
  await app.waitFor('id:stage-visible');
  await app.keyboard.press('mod+w');
  await app.waitFor('id:review-changes');
  await app.waitFor('此草稿尚未保存到本地。');
  await app.press('id:cancel-close');
  await app.waitFor('[草稿] UNTITLED');
  await app.press('[外部] UNTITLED-2');
  await app.waitFor('id:stage-visible');
  expect(app.count('id:oc-card-stage-unavailable')).toBe(0);
}, 90000);

// On X11 use --foreground: NSH's background text injector inserts at the caret instead of replacing a selection.
test('Tree creation: localized blank cards persist without preview, then rename only the stem', async () => {
  const { app, ready } = await tutorial(true);
  const ids = (prefix: string) => {
    const nodes = app.layoutTree();
    const result: string[] = [];
    for (const node of nodes) {
      if (node.testID?.startsWith(prefix)) result.push(node.testID);
      nodes.push(...node.children);
    }
    return result;
  };
  const editors = () => ids('opened:');
  const before = editors();
  expect(before).toEqual(['opened:四色数字牌.ocdocument']);
  const input = 'id:tree-rename';
  const fileAction = async (label: string) => {
    if (!app.count('id:list-project-files >> ' + label)) await app.press('id:list-project-files >> 更多操作');
    await app.press(label);
  };
  const selected = (name: string) => {
    const row = ids('tree-row:').find(id => id.endsWith('/' + name));
    return row && app.accessibility('id:' + row + ' >> role:treeitem')?.selected;
  };
  const renaming = async (name: string) => {
    await ready('tree-rename');
    await app.waitUntil(() => app.value(input) === name);
    expect(app.value(input)).toBe(name);
    expect(selected(name)).toBe(true);
  };
  const create = async (name: string) => {
    await fileAction('新建文件');
    await app.press('OpenCard 文档 (.ocdocument)');
    await renaming(name);
    expect(editors()).toEqual(before);
  };
  await create('未命名.ocdocument');
  await app.keyboard.press('Escape');
  await app.waitFor('未命名.ocdocument');
  await create('未命名 2.ocdocument');
  await app.keyboard.press('k');
  expect(app.value(input)).toBe('k.ocdocument');
  await app.keyboard.press('Enter');
  await app.waitFor('k.ocdocument');
  expect(selected('k.ocdocument')).toBe(true);
  expect(selected('未命名.ocdocument')).toBe(false);
  expect(editors()).toEqual(before);
  await app.press('k.ocdocument');
  await ready('opened:k.ocdocument');
  expect(app.accessibility('id:activate:0:k.ocdocument')?.selected).toBe(true);
  await app.waitFor('未命名 · 1.0.0');
  await ready('stage-visible');
  expect(app.count('id:oc-card-stage-unavailable')).toBe(0);
  await app.keyboard.press('F2');
  await renaming('k.ocdocument');
  await app.keyboard.press('r');
  expect(app.value(input)).toBe('r.ocdocument');
  await app.keyboard.press('Enter');
  await ready('opened:r.ocdocument');
  await ready('stage-visible');
  expect(app.accessibility('id:activate:0:r.ocdocument')?.selected).toBe(true);
  expect(app.count('id:opened:k.ocdocument')).toBe(0);
  expect(selected('k.ocdocument')).toBe(undefined);
  expect(selected('r.ocdocument')).toBe(true);
  await app.press('id:project-tree >> r.ocdocument');
  expect(editors().filter(id => id === 'opened:r.ocdocument')).toHaveLength(1);
  const opened = editors();
  await app.press('id:explorer-filter-open');
  await app.type('id:explorer-filter', 'r.ocdocument');
  await fileAction('新建文件夹');
  await renaming('新建文件夹');
  await app.waitUntil(() => app.count('role:menuitem[新建文件夹]') === 0);
  await app.keyboard.press('Escape');
  await app.waitUntil(() => app.count(input) === 0);
  expect(selected('新建文件夹')).toBe(true);
  await app.press('id:section-project-files');
  await app.waitUntil(() => app.count('id:project-tree') === 0);
  await fileAction('新建文件');
  await app.press('Markdown 文档 (.md)');
  await renaming('未命名.md');
  await app.keyboard.press('m');
  expect(app.value(input)).toBe('m.md');
  await app.keyboard.press('Enter');
  await app.waitFor('m.md');
  expect(selected('新建文件夹/m.md')).toBe(true);
  expect(editors()).toEqual(opened);
}, 120000);

// Geometry only: orig-initial.json precedes the layer selection in orig-designer.json.
test('Explorer geometry: tutorial at 1440 x 900 with no attached packages', async () => {
  const { app, capture } = await tutorial(true, false);
  await app.waitFor('id:project-management-tree');
  await capture('explorer-tutorial-light');
  expect(app.texts().join(' ').includes('is not initialized')).toBe(false);
  const bounds = (id: string) => {
    const { x, y, width, height } = app.layout(id)!;
    return [x, y, width, height];
  };
  const boxes = ['shell-sidebar', 'new-open-card', 'list-opened-editors', 'list-project-management', 'list-project-files']
    .map(bounds);
  console.log('Explorer reference boxes (DIP)', JSON.stringify(boxes));
  expect(boxes.slice(0, 2)).toEqual([[48, 40, 292, 860], [56, 48, 276, 28]]);
  // The reference applies a 1.5 device scale; compare all four edges on that pixel grid.
  expect(boxes.slice(2).map(([x, y, w, h]) => [x, y, x + w, y + h].map(dip => Math.round(dip * 1.5)))).toEqual([
    [84, 123, 498, 521], [84, 527, 498, 925], [84, 931, 498, 1329],
  ]);
}, 90000);

test('Designer preview: cycle backgrounds, return from the table and navigate the main viewport', async () => {
  const { app, press, ready, capture } = await tutorial(true, false, true);
  const preview = 'id:cde-miniature', frame = 'id:cde-preview-viewport';
  const next = () => app.accessibility('id:cde-background')?.label;
  const clean = () => expect(app.count('id:dirty:0:四色数字牌.ocdocument')).toBe(0);
  const opacity = () => app.viewStyle(frame)?.opacity;
  const box = () => app.layout(frame)!;
  const zoom = () => app.value('id:cde-zoom');
  // The two nodes share the same dock transform. Compare all four physical
  // edges relative to the panel, not rounded widths or untransformed page x.
  const edges = () => {
    const panel = app.layout('id:cde-preview-panel')!;
    const { x, y, width, height } = box();
    const l = x - panel.x, t = y - panel.y;
    return [l, t, l + width, t + height].map(v => Math.round(v * 1.5));
  };
  await ready('cde-background');
  expect(next()).toBe('切换到纯白背景');
  expect(opacity()).toBe(0);
  await press('cde-background');
  expect(next()).toBe('切换到纯黑背景');
  await press('cde-background');
  expect(next()).toBe('切换到棋盘格背景');
  await press('cde-table');
  await ready('grid-column:red-3');
  await press('cde-table');
  await ready('cde-background');
  expect(next()).toBe('切换到棋盘格背景');
  await capture('designer-preview-black');
  await press('cde-background');
  expect(next()).toBe('切换到纯白背景');
  clean();
  const initial = zoom();
  const fitEdges = [-251, -23, 671, 672];
  expect(edges()).toEqual(fitEdges);
  expect(initial).toBe('194%');
  expect(app.count('id:cde-info')).toBe(1);
  app.clock!.pause();
  // Original Vue in Edge, recorded by tools/preview_reference.mjs. Advance
  // exactly one pending rAF each time, independent of the clock's frame phase.
  const motion = async (percent: number[], showOn: number) => {
    await app.wheel(preview, { y: -240 });
    for (let i = 0; i < percent.length; i++) {
      await app.clock!.fastForward(17);
      expect(zoom()).toBe(percent[i] + '%');
      expect(opacity()).toBe(i + 1 >= showOn ? 1 : 0);
    }
    clean();
  };
  await motion([216, 231, 243, 252, 259, 264, 267, 270, 272, 274, 275, 276, 277, 277, 278,
    278, 278, 278, 278, 278, 279, 279, 279, 279, 279, 279, 279, 279, 279, 279], Infinity);
  expect(edges()).toEqual([-112, 82, 532, 567]);
  expect(app.count('id:cde-info')).toBe(0);
  await motion([309, 332, 349, 361, 371, 378, 383, 387, 390, 393, 394, 396, 397, 397, 398,
    398, 399, 399, 399, 399, 399, 399, 399, 399, 399, 399, 399, 399, 399, 399, 399], 4);
  expect(edges()).toEqual([-15, 155, 434, 493]);
  app.clock!.resume();
  await capture('designer-preview-zoom');
  await app.drag(frame, { x: 12, y: -16 });
  expect(edges()).toEqual([3, 131, 452, 469]);
  await app.keyboard.press('ArrowRight');
  expect(edges()).toEqual([65, 131, 514, 469]);
  await app.keyboard.press('shift+down');
  expect(edges()).toEqual([65, 378, 514, 716]);
  await press('cde-fit');
  await app.waitUntil(() => zoom() === initial);
  expect(opacity()).toBe(0);
  expect(edges()).toEqual(fitEdges);
  expect(app.count('id:cde-info')).toBe(1);
  clean();
}, 90000);

test('Designer cards: tutorial master, raw rename, duplicate, delete, undo and create', async () => {
  const { app, press, capture } = await tutorial(true, false);
  const tree = 'id:cde-instances >> ';
  const master = tree + 'id:tree-row:__blueprint__ >> ';
  const count = () => app.count(tree + 'role:option');
  expect(count()).toBe(9);
  expect(app.accessibility(master + 'role:option')?.selected).toBe(true);
  expect(app.enabled('id:cde-duplicate')).toBe(false);
  await app.press(master + 'id:tree-icon');
  expect(count()).toBe(1);
  await app.press(master + 'id:tree-icon');
  expect(count()).toBe(9);
  await app.press(tree + '红色 3');
  expect(app.enabled('id:cde-duplicate')).toBe(true);
  await app.keyboard.press('F2');
  await app.waitFor('id:tree-rename');
  expect(app.value('id:tree-rename')).toBe('{{dictionary:color.red}} 3');
  await app.keyboard.press('Escape');
  await app.waitFor(tree + '红色 3');
  await press('cde-duplicate');
  await app.waitFor(tree + '红色 3 副本');
  expect(count()).toBe(10);
  await press('cde-delete');
  expect(count()).toBe(9);
  expect(app.count(tree + '红色 3 副本')).toBe(0);
  expect(app.accessibility(tree + 'id:tree-row:red-7 >> role:option')?.selected).toBe(true);
  await app.keyboard.press('mod+z');
  await app.waitFor(tree + '红色 3 副本');
  expect(count()).toBe(10);
  await press('cde-add-card');
  await app.waitFor(tree + '新卡牌 10');
  expect(count()).toBe(11);
  await capture('designer-card-create');
}, 90000);

test('Designer cards: drop into a card, visit its parent, undo inheritance, move to the start', async () => {
  const { app, capture } = await tutorial(true, false);
  const tree = 'id:cde-instances >> ';
  const row = (id: string) => tree + 'id:tree-row:' + id + ' >> role:option';
  const red = row('red-3'), seven = row('red-7');
  const parent = row('red-7\u0000red-3');
  await app.drag(red, seven);
  await app.waitFor(parent);
  expect(app.count(tree + '红色 3')).toBe(2);
  await capture('designer-card-inherit');
  await app.press(parent);
  expect(app.accessibility(red)?.selected).toBe(true);
  await app.keyboard.press('mod+z');
  await app.waitUntil(() => app.count(parent) === 0);
  expect(app.count(tree + '红色 3')).toBe(1);
  await app.drag(seven, row('__blueprint__'));
  await app.waitUntil(() => app.layout(seven)!.y < app.layout(red)!.y);
  expect(app.accessibility(seven)?.selected).toBe(true);
  await app.keyboard.press('mod+z');
  await app.waitUntil(() => app.layout(seven)!.y > app.layout(red)!.y);
}, 90000);

test('Designer cards: keyboard range, inline export toggle, duplicate batch and single undo', async () => {
  const { app, press, capture } = await tutorial(true, false);
  const tree = 'id:cde-instances >> ';
  const row = (id: string) => tree + 'id:tree-row:' + id + ' >> ';
  const first = row('red-3'), second = row('red-7');
  await app.press(first + 'role:option');
  await app.keyboard.press('ArrowDown');
  await app.keyboard.press('shift+enter');
  const both = () => [first, second].map(r => app.accessibility(r + 'role:option')?.selected);
  expect(both()).toEqual([true, true]);
  expect(app.count(tree + '不参与导出')).toBe(2);
  await app.press(second + '不参与导出');
  await app.waitFor(second + '参与导出');
  expect(both()).toEqual([true, true]);
  expect(app.count(tree + '参与导出')).toBe(2);
  await capture('designer-card-export');
  await app.keyboard.press('mod+z');
  await app.waitUntil(() => app.count(tree + '不参与导出') === 2);
  await press('cde-duplicate');
  await app.waitFor(tree + '红色 7 副本');
  expect(app.count(tree + '红色 3 副本')).toBe(1);
  expect(app.count(tree + 'role:option')).toBe(11);
  await app.keyboard.press('mod+z');
  await app.waitUntil(() => app.count(tree + 'role:option') === 9);
  expect(app.count(tree + '红色 3 副本')).toBe(0);
  expect(app.count(tree + '红色 7 副本')).toBe(0);
  const master = row('__blueprint__') + 'role:option';
  expect(app.accessibility(master)?.selected).toBe(true);
  await app.keyboard.press('mod+shift+z');
  await app.waitFor(tree + '红色 7 副本');
  expect(app.accessibility(master)?.selected).toBe(true);
  expect(app.enabled('id:cde-delete')).toBe(false);
}, 90000);

test('Designer cards: batch delete chooses the following card, undo restores both, export flags survive reopen', async () => {
  const { app, press, ready } = await tutorial(true, false);
  const tree = 'id:cde-instances >> ';
  const row = (id: string) => tree + 'id:tree-row:' + id + ' >> ';
  const selectReds = async () => {
    await app.press(row('red-3') + 'role:option');
    await app.keyboard.press('ArrowDown');
    await app.keyboard.press('shift+enter');
  };
  await selectReds();
  await press('cde-delete');
  await app.waitUntil(() => app.count(tree + 'role:option') === 7);
  expect(app.count(tree + '红色 3')).toBe(0);
  expect(app.count(tree + '红色 7')).toBe(0);
  expect(app.accessibility(row('yellow-1') + 'role:option')?.selected).toBe(true);
  await app.keyboard.press('mod+z');
  await app.waitFor(tree + '红色 7');
  expect(app.count(tree + '红色 3')).toBe(1);
  await selectReds();
  expect(app.count(tree + '不参与导出')).toBe(2);
  await app.press(row('red-7') + '不参与导出');
  expect(app.count(tree + '参与导出')).toBe(2);
  await ready('dirty:0:四色数字牌.ocdocument');
  await app.keyboard.press('mod+s');
  await app.waitUntil(() => !app.count('id:dirty:0:四色数字牌.ocdocument'));
  await app.keyboard.press('mod+w');
  await app.waitUntil(() => !app.count('id:card-design-editor'));
  await app.press('四色数字牌.ocdocument');
  await ready('stage-visible');
  await selectReds();
  expect(app.count(tree + '参与导出')).toBe(2);
  expect(app.count('id:dirty:0:四色数字牌.ocdocument')).toBe(0);
}, 90000);

test('Designer cards: switching to the table keeps the raw rename token and batch selection', async () => {
  const { app, press, ready } = await tutorial(true, false);
  const tree = 'id:cde-instances >> ';
  await app.press(tree + '红色 3');
  await app.keyboard.press('ArrowDown');
  await app.keyboard.press('shift+enter');
  await press('cde-table');
  await ready('grid-column:red-3');
  const buttons = 'id:grid-actions:red-3 >> ';
  await app.press(buttons + '重命名卡牌');
  await ready('grid-rename');
  expect(app.value('id:grid-rename')).toBe('{{dictionary:color.red}} 3');
  await app.keyboard.press('Escape');
  await app.waitUntil(() => app.count('id:grid-rename') === 0);
  expect(app.count('id:dirty:0:四色数字牌.ocdocument')).toBe(0);
  await app.press(buttons + '创建卡牌副本');
  await ready('dirty:0:四色数字牌.ocdocument');
  await press('cde-table');
  await app.waitFor(tree + '红色 3 副本');
  expect(app.count(tree + '红色 7 副本')).toBe(1);
  expect(app.count(tree + 'role:option')).toBe(11);
}, 90000);

// Static diagnostic only. The separate live-motion test below remains mandatory.
test('Repeatability: reduced motion grid and collaboration from the tutorial', async () => {
  const { app, press, ready, capture } = await tutorial(true);
  await press('cde-table');
  await ready('grid-configure:face:back');
  expect(app.count('id:grid-row:block:base')).toBe(0);
  await capture('static-grid');
  await capture('static-grid-repeat');
  await press('rail-settings');
  await press('settings-tab-versionControl');
  await app.waitFor('作者身份');
  await app.clear('作者 ID');
  await app.type('作者 ID', 'publisher-123abc');
  await app.submit('作者 ID');
  await press('settings-tab-general');
  await press('settings-tab-versionControl');
  await app.waitFor('作者身份');
  // The reference is already saved. Exercise the real action before capturing its disabled state.
  await press('settings-save');
  await capture('static-collaboration');
  await capture('static-collaboration-repeat');
}, 180000);

test('Desktop: tutorial, editing, print export, settings and version control', async () => {
  const { app, press, ready, labels, capture } = await tutorial();
  await capture('03-card-designer');
  await press('cde-table');
  await ready('grid-corner');
  labels('母版');
  await ready('grid-configure:face:front');
  await ready('grid-configure:face:back');
  expect(app.count('id:grid-row:block:base')).toBe(0);
  expect(app.count('id:grid-configure:block:number')).toBe(0);
  await capture('04-transposed-grid');
  await capture('04-transposed-grid-repeat');
  await press('cde-table');
  await app.press('数字');
  await ready('rich-edit:content');
  labels('内容', '文字样式', '字号', '字重');
  await press('rich-edit:content');
  await ready('markup-editor');
  await capture('05-richtext-editor');
  await press('richtext-mode-source');
  await capture('source');
  const text = '\n@style(b,color=#4276fa,stroke=#173479 0.2mm,shadow=#889aba 1mm 1mm 1mm){OpenCard} {{card.name}}';
  await app.paste('id:richtext-source', { text });
  await press('richtext-mode-rich');
  await ready('richtext-canvas');
  await ready('rich-apply');
  await ready('rich-properties');
  await capture('richtext-edited');
  await press('rich-cancel');
  await press('rail-export');
  await press('export-new');
  await ready('export-sheet');
  await press('export-edit');
  await app.press('PDF');
  await ready('export-sheet');
  await ready('save-profile');
  await press('save-profile');
  await capture('export');
  await press('start-export');
  await ready('pdf-raster', 120000);
  await ready('pdf-fit-width');
  await ready('pdf-fit-page');
  await ready('pdf-find');
  expect(app.texts('id:pdf-page-label').join('')).toBe('1 / 2');
  await capture('06-pdf-preview');
  await press('pdf-next');
  await app.waitUntil(() => app.texts('id:pdf-page-label').join('') === '2 / 2');
  await press('pdf-prev');
  await press('pdf-find');
  await ready('pdf-search-input');
  await press('pdf-search-close');
  await press('rail-settings');
  await press('settings-tab-appearance');
  await ready('settings-appearance-theme');
  await ready('settings-preview-seven-clubs');
  await capture('07-settings-appearance');
  for (const key of ['general', 'workspace', 'versionControl']) {
    await press('settings-tab-' + key);
    await capture('settings-' + key);
    if (key === 'versionControl') await capture('settings-' + key + '-repeat');
  }
  await press('rail-workbench');
  await app.wait(400);
  await app.press('文件');
  await app.waitFor('role:menuitem[打开文件]');
  await app.press('role:menuitem[打开文件]');
  await ready('native-code');
  await ready('oc-code-minimap-frame');
  await press('rail-collaboration');
  await ready('git-workbench');
  await ready('git-name');
  await app.paste('id:git-name', { text: 'OpenCard QA' });
  await app.paste('id:git-email', { text: 'qa@example.invalid' });
  await press('git-save-identity');
  await ready('git-changes');
  await ready('git-ignore');
  await ready('tree-row:.opencard/');
  expect(app.count('id:tree-row:.opencard/')).toBe(1);
  expect(app.count('role:button[取消勾选]')).toBeGreaterThan(0);
  await capture('08-code-minimap-git');
  expect(app.count('id:git-error')).toBe(0);
  await press('rail-settings');
  await press('settings-tab-appearance');
  await app.press('深色');
  await press('rail-workbench');
  await app.wait(1200);
  await ready('oc-code-minimap-frame');
  await press('activate:0:四色数字牌.ocdocument');
  await ready('stage-visible');
  await press('cde-table');
  await ready('grid-corner');
  labels('四色数字牌', '母版');
  await ready('grid-configure:face:front');
  expect(app.count('id:grid-configure:block:number')).toBe(0);
  await capture('10-card-designer-dark');
  await press('grid-configure:face:front');
  await app.press('底色');
  await ready('grid-row:block:base');
  expect(app.count('id:grid-row:4:baseshape')).toBe(0);
  for (const [category, field, key] of [
    ['尺寸', '宽度', 'width'], ['尺寸', '高度', 'height'], ['内容', '形状', 'shape'], ['图形样式', '填充颜色', 'fill'],
  ]) {
    await press('grid-configure:block:base');
    const categoryItem = `role:menuitem[${category}]`;
    const fieldItem = `id:grid-menu/sub:choice:field:${key}`;
    await app.waitFor(categoryItem);
    await app.hover(categoryItem);
    await app.waitFor(fieldItem);
    expect(app.accessibility(fieldItem)?.label).toBe(field);
    await app.press(fieldItem);
    await ready('grid-row:4:base' + key);
    // A departing GTK overlay can still be in the backend's hit-test tree.
    await app.waitUntil(() => app.count(categoryItem) === 0 && app.count(fieldItem) === 0);
  }
  labels('宽度', '高度', '形状', '填充颜色', '矩形');
  await app.keyboard.press('mod+z');
  await app.waitUntil(() => !app.count('id:grid-row:4:basefill'));
  await app.keyboard.press('mod+shift+z');
  await ready('grid-row:4:basefill');
  await ready('dirty:0:四色数字牌.ocdocument');
  await app.keyboard.press('mod+s');
  await app.waitUntil(() => !app.count('id:dirty:0:四色数字牌.ocdocument'));
  await capture('11-grid-selected');
  // The Windows development host can run without the release DXC sidecars.
  // Still require a parked startup sample and the expected native backdrop.
  await app.waitUntil(() => ['headless', 'backdrop-1-dxc-true', 'backdrop-1-dxc-false']
    .some(mode => !!app.count('id:idle-0-0-' + mode)));
}, 600000);

test('Images: switching tabs restores the fitted transform without dirtying either file', async () => {
  const app = await open('./src/bridge/ImageSessionTestApp.tsx', { width: 1440, height: 900 });
  const activate = (name: string) => app.press('id:activate:0:' + name);
  const label = () => app.value('id:image-zoom-label');
  await app.waitFor('id:activate:0:B.svg', { timeout: 20000 });
  await app.waitUntil(() => (app.layout('id:image-image')?.width ?? 0) > 200);
  const fit = label();
  expect(app.count('id:image-error-image')).toBe(0);
  await app.press('id:image-zoom-in');
  const fittedWidth = (app.layout('id:image-bed')!.width - 32) / 400;
  const fittedHeight = (app.layout('id:image-bed')!.height - 32) / 300;
  const width = Math.min(fittedWidth, fittedHeight) * 400 * 1.25;
  await app.waitUntil(() => Math.abs(app.layout('id:image-image')!.width - width) < 1);
  const centered = app.layout('id:image-image')!;
  await app.drag('id:image-bed', { x: 42, y: 30 });
  await app.waitUntil(() => app.layout('id:image-image')!.x > centered.x && app.layout('id:image-image')!.y > centered.y);
  const zoomed = app.layout('id:image-image')!;
  const zoom = label();
  expect(zoom).not.toBe(fit);
  await activate('A 100%.svg');
  await app.waitUntil(() => label() === fit);
  expect(app.count('id:image-error-image')).toBe(0);
  await activate('B.svg');
  await app.waitUntil(() => label() === zoom);
  const restored = app.layout('id:image-image')!;
  expect(restored.x).toBe(zoomed.x);
  expect(restored.y).toBe(zoomed.y);
  expect(app.count('id:dirty:0:B.svg')).toBe(0);
  expect(app.count('id:dirty:0:A 100%.svg')).toBe(0);
  await app.press('id:image-fit');
  await app.waitUntil(() => label() === fit);
}, 90000);

test('Windows desktop: two physical Microsoft YaHei faces in a live diff tab', async () => {
  const app = await open('./src/bridge/FontDiffE2eApp.tsx', { width: 1440, height: 900 });
  await app.waitFor('id:native-font-comparison', { timeout: 20000 });
  const caption = (side: string) => app.texts('id:side-' + side + '-caption').join(' ');
  const before = caption('before');
  const after = caption('after');
  expect(before).not.toBe(after);
  await app.waitFor('id:physical-pair:56');
  await app.wait(650);
  const bytes = await app.screenshot('artifacts/qa/09-font-diff.png');
  expect(bytes.length).toBeGreaterThan(10000);
  console.log('09-font-diff', bytes.length, before, after);
  expect(app.count('id:font-larger')).toBe(0);
  expect(app.count('id:swap')).toBe(0);
  expect(caption('before')).toBe(before);
  expect(caption('after')).toBe(after);
}, 60000);

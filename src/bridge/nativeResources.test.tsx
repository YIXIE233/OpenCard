import { expect, test } from 'nsh/test';
import { deriveFileIcons, deriveSpriteIcons } from '../components/editors/ProjectIconModel';
import { importProjectFonts, systemFontSources } from './nativeResourcesFonts';
import { nativeIconPorts } from './nativeResourcesIcons';

const root = 'D:/Cards';
const collection = 'C:/Fonts/Brand.ttc';
const font = (inputPath: string, collectionIndex: number, weightClass: number, style: string, source: string) => ({
  inputPath, family: 'Brand', collectionIndex, faceIndex: 0, weightClass, style, source: '.opencard/fonts/' + source,
  weight: weightClass <= 350 ? 'light' : weightClass >= 600 ? 'bold' : 'normal',
});
const faces = [
  font(collection, 0, 400, 'upright', 'Brand-1.ttf'),
  font(collection, 1, 700, 'italic', 'Brand-2.ttf'),
  font(collection, 2, 300, 'italic', 'Brand-3.ttf'),
];

test('project fonts: unassigned picks keep all files and map native TTC faces by weight and posture', async () => {
  const other = 'D:/Inbox/Light.otf';
  const result = await importProjectFonts({
    async importProjectFontFiles(project, files) {
      expect(project).toBe(root);
      expect(JSON.parse(files)).toEqual([{ path: collection }, { path: other }]);
      return JSON.stringify([...faces, font(other, 0, 360, 'upright', 'Light-2.otf')]);
    },
  }, root, { compositions: [{ key: 'brand', name: 'Brand', members: [] }] }, {
    families: [{ key: 'picked', name: 'Picked', slots: {}, autoSources: [collection, other], useFamilyName: true, generateKey: true }],
  });
  expect(result.families).toEqual([{ key: 'brand-2', name: 'Brand', files: {
    light: { upright: '.opencard/fonts/Light-2.otf', italic: faces[2]!.source },
    normal: { upright: faces[0]!.source }, bold: { italic: faces[1]!.source },
  } }]);
  expect(JSON.stringify(result).includes(':/')).toBe(false);
});

test('project fonts: system slots choose closest weight and send the physical collection index, including zero', async () => {
  const [family] = systemFontSources([500, 700, 400].map((weight, i) => ({
    family: 'Brand', weight, index: [3, 1, 0][i]!, path: collection, italic: weight === 700,
  })));
  const next = await importProjectFonts({
    async importProjectFontFiles(_root, files) {
      expect(JSON.parse(files)).toEqual([{ path: collection, collectionIndex: 0 }, { path: collection, collectionIndex: 1 }]);
      return JSON.stringify([faces[1], faces[0]]);
    },
  }, root, {}, { families: [{ ...family!, key: 'brand' }] });
  expect(next.families?.[0]?.files).toEqual({ normal: { upright: faces[0]!.source }, bold: { italic: faces[1]!.source } });
});

const original = {
  families: [{ key: 'old', name: 'Old', files: { normal: { upright: '.opencard/fonts/Old.ttf' } } },
    { key: 'other', name: 'Other', files: {} }],
  compositions: [{ key: 'combo', name: 'Combo', members: [{ fontKey: 'OLD', ranges: [{ start: 65, end: 90 }] }] }],
};
const edit = {
  originalKey: 'old', key: 'new', name: 'New', slots: {
    'normal.upright': { sourcePath: '.opencard/fonts/Old.ttf', originalSource: '.opencard/fonts/Old.ttf' },
    'light.italic': { sourcePath: collection },
  },
};

test('project fonts: manual TTC slot chooses nearest matching face; rename updates references in place without recopy', async () => {
  const next = await importProjectFonts({
    async importProjectFontFiles(_root, files) {
      expect(JSON.parse(files)).toEqual([{ path: collection }]);
      return JSON.stringify(faces);
    },
  }, root, original, { families: [edit] });
  expect(next.families?.map(f => f.key)).toEqual(['new', 'other']);
  expect(next.families?.[0]?.files).toEqual({ ...original.families[0]!.files, light: { italic: faces[2]!.source } });
  expect(next.compositions?.[0]?.members).toEqual([{ fontKey: 'new', ranges: [{ start: 65, end: 90 }] }]);
  expect(original.compositions[0]!.members[0]!.fontKey).toBe('OLD');
});

test('project fonts: conflicts fail before copying; incomplete or absolute responses never become registry sources', async () => {
  let calls = 0;
  const ws = { async importProjectFontFiles() { ++calls; return '[]'; } };
  for (const key of ['other', 'combo']) {
    await expect(importProjectFonts(ws, root, original, { families: [{ ...edit, key }] })).rejects.toThrow('Key already exists');
  }
  expect(calls).toBe(0);
  await expect(importProjectFonts(ws, root, original, { families: [edit] })).rejects.toThrow('Invalid imported font');
  await expect(importProjectFonts({
    async importProjectFontFiles() { return JSON.stringify([{ ...faces[0], source: collection }]); },
  }, root, original, { families: [edit] })).rejects.toThrow('Invalid imported font');
  expect(original.families[0]!.key).toBe('old');
});

const prefix = '.opencard/icons/ui/';
const star = { key: 'star', name: 'Star', source: prefix + 'star.svg', tint: 'context' };
const existing = { key: 'ui', name: 'UI', icons: [star] };
const noop = () => {};
function iconFixture(initial: unknown, single = false) {
  let text = JSON.stringify(initial);
  let updates = 0;
  const host = {
    fileKind: (path: string) => path.startsWith('C:/') ? 'file' : '',
    files: () => '[]',
    readFile: () => '<svg><path fill="red"/><path fill="blue"/></svg>',
    async importProjectIconFiles(project: string, key: string, files: string) {
      expect(project).toBe(root);
      expect(key).toBe('ui');
      const paths: string[] = JSON.parse(files);
      return JSON.stringify(paths.map((inputPath, i) => ({ inputPath, source: prefix + (i ? 'star-3.png' : 'star-2.svg') })));
    },
  };
  const doc = {
    absolute: root + '/.opencard/icons' + (single ? '/ui/icon-set.json' : ''), text: () => text,
    update: (value: string) => { ++updates; text = value; }, command: async () => true,
  };
  const { registryPort, session } = nativeIconPorts(host, root, doc, {
    resolveAssetSrc: path => path, loadRasterDimensions: async () => ({ width: 64, height: 32 }),
  }, noop);
  return { host, doc, registryPort, session, updates: () => updates, value: () => JSON.parse(text) };
}

test('project icons: append uses native relative names, avoids duplicate keys, keeps SVG colors and raster sizing', async () => {
  const fixture = iconFixture({ iconSeries: [existing] });
  const icons = deriveFileIcons(['C:/a/star.svg', 'C:/b/star.png'], [{ iconKey: 'star' }]);
  await fixture.registryPort.register({ ...existing, icons }, true, noop);
  expect(fixture.updates()).toBe(1);
  expect(fixture.value().iconSeries[0].icons).toEqual([
    star, { key: 'star-2', name: 'star', source: prefix + 'star-2.svg', tint: 'original' },
    { key: 'star-3', name: 'star', source: prefix + 'star-3.png', pixelated: true },
  ]);
  expect(fixture.session.readRegistry()?.iconSeries?.[0]?.icons.map(i => i.iconKey)).toEqual(['star', 'star-2', 'star-3']);
});

test('project icons: create a set from a sprite, copy once and share the returned source between crops', async () => {
  const fixture = iconFixture({ iconSeries: [] });
  const path = 'C:/art/sheet.png';
  const icons = deriveSpriteIcons(path, { width: 64, height: 32 }, { width: 32, height: 32 }, []);
  fixture.host.importProjectIconFiles = async (_project, _key, files) => {
    expect(JSON.parse(files)).toEqual([path]);
    return JSON.stringify([{ inputPath: path, source: prefix + 'sheet.png' }]);
  };
  await fixture.registryPort.register({ ...existing, icons }, false, noop);
  const saved = fixture.value().iconSeries[0].icons;
  expect(saved.map((icon: typeof star) => icon.source)).toEqual([prefix + 'sheet.png', prefix + 'sheet.png']);
  expect(saved[1].crop).toEqual({ x: 32, y: 0, w: 32, h: 32 });
  expect(saved[1].pixelated).toBe(true);
});

test('project icons: physical icon-set.json round-trips set-relative paths and derives the folder key', async () => {
  const fixture = iconFixture({ name: 'UI', icons: [{ ...star, source: 'star.svg' }] }, true);
  expect(fixture.session.readRegistry()?.iconSeries?.[0]?.icons[0]?.source).toBe(star.source);
  const icons = deriveFileIcons(['C:/a/star.svg'], []);
  await fixture.registryPort.register({ ...existing, icons }, true, noop);
  expect(fixture.value()).toEqual({ name: 'UI', icons: [{ ...star, source: 'star.svg' },
    { key: 'star-2', name: 'star', source: 'star-2.svg', tint: 'original' }] });
});

test('project icons: occupied folders, partial replies, stale target and failed copy leave originals intact', async () => {
  const req = { ...existing, icons: deriveFileIcons(['C:/a/star.svg'], []) };
  const fresh = iconFixture({});
  fresh.host.fileKind = () => 'file';
  await expect(fresh.registryPort.register(req, false, noop)).rejects.toThrow('occupied');
  expect(fresh.updates()).toBe(0);
  const fixture = iconFixture({ iconSeries: [existing] });
  fixture.host.importProjectIconFiles = async () => '[]';
  await expect(fixture.registryPort.register(req, true, noop)).rejects.toThrow('Incomplete icon import');
  fixture.host.importProjectIconFiles = async () => { throw new Error('Disk full'); };
  await expect(fixture.registryPort.register(req, true, noop)).rejects.toThrow('Disk full');
  expect(fixture.updates()).toBe(0);
  expect(fixture.value()).toEqual({ iconSeries: [existing] });
  fixture.host.importProjectIconFiles = async () => {
    fixture.doc.update('{"iconSeries":[]}');
    return JSON.stringify([{ inputPath: 'C:/a/star.svg', source: prefix + 'star-2.svg' }]);
  };
  await expect(fixture.registryPort.register(req, true, noop)).rejects.toThrow('Icon set changed');
  expect(fixture.value()).toEqual({ iconSeries: [] });
});

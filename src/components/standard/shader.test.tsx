import { expect, open, test } from 'nsh/test';
import { buildPhasePalette, packPhasePalette } from './phaseImage';

test('WGSL hosts mount with all declared uniforms, including the packed 256-color palette', async () => {
  const bytes = buildPhasePalette('#0ABFA4FF', '#9045F9FF')!;
  const packed = packPhasePalette(bytes);
  expect(packed).toHaveLength(192);
  expect(packed.flat().map(v => Math.round(v * 255))).toEqual(bytes);
  const app = await open('./ShaderTestApp.tsx');
  for (const id of ['gravity', 'waterfall', 'dots', 'alpha', 'mask', 'glass', 'phase']) {
    expect(app.layout(id)?.width).toBe(72);
  }
  expect(app.shows('shader-error')).toBe(false);
});

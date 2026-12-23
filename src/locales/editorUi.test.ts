import { expect, test } from 'nsh/test';
import { flattenMessageKeys } from '../foundation/i18n';
import english from './en-US';
import chinese from './zh-CN';

test('the two built-in catalogs expose matching keys and PDF toolbar actions', () => {
  const keys = flattenMessageKeys(english).sort();
  expect(keys).toEqual(flattenMessageKeys(chinese).sort());
  for (const action of ['thumbnails', 'zoomIn', 'zoomOut', 'previous', 'next', 'rotate', 'print', 'saveAs']) {
    expect(keys.includes('editorUi.pdf.' + action)).toBe(true);
  }
  expect(keys.includes('editorUi.checkpoint')).toBe(true);
  expect(keys.includes('editorUi.editIgnore')).toBe(true);
});

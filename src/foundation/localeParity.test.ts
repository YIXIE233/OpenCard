import enUS from '../locales/en-US';
import zhCN from '../locales/zh-CN';
import { expect, test } from 'nsh/test';
import { flattenMessageKeys } from './i18n';

test('all built-in locale translation paths have exact parity', () => {
  const english = flattenMessageKeys(enUS);
  const chinese = flattenMessageKeys(zhCN);
  expect([...english].sort()).toEqual([...chinese].sort());
  expect(english.filter(key => !key.startsWith('editorUi.')).length).toBe(1822);
  expect(english.filter(key => key.startsWith('editorUi.')).length).toBe(98);
});

import { expect, open, test } from 'nsh/test';
import {
  formatMarkdownProjectIconReference, isSafeMarkdownLink, markdownCssLengthToSize,
  markdownDocumentToPlainText, parseMarkdownProjectIconReference, sanitizeMarkdownDocument,
} from './MarkdownModel';
import type { MarkdownDocumentProjection } from './MarkdownModel';

test('project icon references parse and format with web parity', () => {
  expect(parseMarkdownProjectIconReference('icon:shapes/star')).toEqual({
    packageKey: null, seriesKey: 'shapes', iconKey: 'star',
  });
  expect(parseMarkdownProjectIconReference('shapes/star')).toEqual({
    packageKey: null, seriesKey: 'shapes', iconKey: 'star',
  });
  expect(parseMarkdownProjectIconReference('#icon:shapes/star')).toEqual({
    packageKey: '', seriesKey: 'shapes', iconKey: 'star',
  });
  expect(parseMarkdownProjectIconReference('alice/cards@v1.2.0#icon:shapes/star')).toEqual({
    packageKey: 'alice/cards@1.2.0', seriesKey: 'shapes', iconKey: 'star',
  });
  expect(parseMarkdownProjectIconReference('alice/cards@icon:shapes/star')).toBeNull();
  expect(parseMarkdownProjectIconReference('icon:no-slash')).toBeNull();
  expect(parseMarkdownProjectIconReference('icon:UPPER/star')).toBeNull();
  const parsed = parseMarkdownProjectIconReference('alice/cards@1.2.0#icon:shapes/star');
  expect(parsed && formatMarkdownProjectIconReference(parsed))
    .toBe('alice/cards@1.2.0#icon:shapes/star');
});

test('link safety and CSS lengths follow the renderer policy', () => {
  for (const safe of ['https://example.com/a', 'http://example.com', 'mailto:a@b.c',
    '#anchor', './rel.md', '../up.md', '/abs/path', 'page.md']) {
    expect(isSafeMarkdownLink(safe)).toBe(true);
  }
  for (const unsafe of ['', ' ', 'a b', '//evil.example/x', 'javascript:alert(1)',
    'data:text/html;base64,x', 'vbscript:msgbox(1)']) {
    expect(isSafeMarkdownLink(unsafe)).toBe(false);
  }
  expect(markdownCssLengthToSize('120px')).toBe(120);
  expect(markdownCssLengthToSize('50%')).toBe('50%');
  expect(markdownCssLengthToSize('2em')).toBeUndefined();
  expect(markdownCssLengthToSize('auto')).toBeUndefined();
});

test('sanitize neutralizes html, unsafe links and bad image attributes', () => {
  const doc: MarkdownDocumentProjection = {
    rev: 'r1',
    blocks: [
      { type: 'htmlBlock', text: '<p>raw</p>' },
      {
        type: 'paragraph',
        inline: [
          {
            type: 'link', destination: 'javascript:alert(1)',
            children: [{ type: 'text', value: 'evil text' }],
          },
          { type: 'html', value: '<b>inline</b>' },
          { type: 'image', source: 'a.png', alt: 'A', fit: 'bogus' as never, width: '10px' },
        ],
      },
    ],
  };
  const clean = sanitizeMarkdownDocument(doc);
  expect(clean.blocks[0]).toEqual({
    type: 'paragraph', inline: [{ type: 'text', value: '<p>raw</p>' }],
  });
  const paragraph = clean.blocks[1];
  expect(paragraph?.type).toBe('paragraph');
  if (paragraph?.type !== 'paragraph') throw new Error('expected paragraph');
  expect(paragraph.inline[0]).toEqual({ type: 'text', value: 'evil text' });
  expect(paragraph.inline[1]).toEqual({ type: 'text', value: '<b>inline</b>' });
  const image = paragraph.inline[2];
  expect(image?.type).toBe('image');
  if (image?.type !== 'image') throw new Error('expected image');
  expect(image.fit).toBeUndefined();
  expect(image.width).toBe('10px');
  expect(markdownDocumentToPlainText(clean)).toContain('evil text');
});

test('native preview renders blocks, icons, lists and tables, and reports link presses', async () => {
  const app = await open('./MarkdownTestApp.tsx', { platform: 'windows', width: 640, height: 900 });
  expect(app.shows('Markdown Title')).toBe(true);
  expect(app.shows('bold words')).toBe(true);
  expect(app.shows('italic words')).toBe(true);
  expect(app.shows('gone words')).toBe(true);
  expect(app.shows('second line')).toBe(true);
  expect(app.shows('x = 1')).toBe(true);
  expect(app.shows('Safe link')).toBe(true);
  expect(app.shows('Click evil')).toBe(true);
  expect(app.shows('text:javascript:alert(1)')).toBe(false);
  expect(app.shows('<div>hi</div>')).toBe(true);
  expect(app.shows('const answer = 42;')).toBe(true);
  expect(app.shows('First item')).toBe(true);
  expect(app.shows('Third numbered')).toBe(true);
  expect(app.shows('Done task')).toBe(true);
  expect(app.shows('Quoted words')).toBe(true);
  expect(app.shows('Name')).toBe(true);
  expect(app.shows('Owner')).toBe(true);
  expect(app.shows('Ada')).toBe(true);
  expect(app.layout('markdown-project-icon')?.width).toBe(20);
  expect(app.texts('link-state')).toEqual(['none']);
  await app.press('Safe link');
  await app.waitFor('text:external:https://example.com/docs');
  expect(app.texts('link-state')).toEqual(['external:https://example.com/docs']);
});

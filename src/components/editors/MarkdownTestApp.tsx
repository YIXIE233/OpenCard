import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { MarkdownPreviewEditor } from './MarkdownPreviewEditor';
import type { MarkdownDocumentProjection } from './MarkdownModel';

const FIXTURE: MarkdownDocumentProjection = {
  rev: 'fixture-1',
  blocks: [
    { type: 'heading', level: 1, inline: [{ type: 'text', value: 'Markdown Title' }] },
    {
      type: 'paragraph',
      inline: [
        { type: 'text', value: 'Hello ' },
        { type: 'strong', children: [{ type: 'text', value: 'bold words' }] },
        { type: 'text', value: ' and ' },
        { type: 'emphasis', children: [{ type: 'text', value: 'italic words' }] },
        { type: 'text', value: ' and ' },
        { type: 'strikethrough', children: [{ type: 'text', value: 'gone words' }] },
        { type: 'softBreak' },
        { type: 'text', value: 'second line' },
        { type: 'text', value: ' ' },
        { type: 'code', value: 'x = 1' },
      ],
    },
    {
      type: 'paragraph',
      inline: [
        {
          type: 'link', destination: 'https://example.com/docs',
          children: [{ type: 'text', value: 'Safe link' }],
        },
        { type: 'text', value: ' ' },
        {
          type: 'link', destination: 'javascript:alert(1)',
          children: [{ type: 'text', value: 'Click evil' }],
        },
      ],
    },
    {
      type: 'paragraph',
      inline: [
        { type: 'text', value: 'Icon ' },
        {
          type: 'projectIcon', reference: 'icon:shapes/star',
          icon: { name: 'Wide Star', src: 'asset://star', width: 20, height: 20 },
        },
        { type: 'text', value: ' and ' },
        {
          type: 'projectIcon', reference: 'icon:shapes/missing-star',
          icon: { name: 'Missing Star' },
        },
        { type: 'text', value: ' end' },
      ],
    },
    {
      type: 'paragraph',
      inline: [
        {
          type: 'image', source: 'assets/pic.png', alt: 'Picture alt',
          width: '120px', height: '80px', fit: 'cover',
        },
      ],
    },
    {
      type: 'list', ordered: false, start: 1, tight: true,
      items: [
        { checked: null, blocks: [{ type: 'paragraph', inline: [{ type: 'text', value: 'First item' }] }] },
        { checked: null, blocks: [{ type: 'paragraph', inline: [{ type: 'text', value: 'Second item' }] }] },
      ],
    },
    {
      type: 'list', ordered: true, start: 3, tight: true,
      items: [
        { checked: null, blocks: [{ type: 'paragraph', inline: [{ type: 'text', value: 'Third numbered' }] }] },
      ],
    },
    {
      type: 'list', ordered: false, start: 1, tight: true,
      items: [
        { checked: true, blocks: [{ type: 'paragraph', inline: [{ type: 'text', value: 'Done task' }] }] },
        { checked: false, blocks: [{ type: 'paragraph', inline: [{ type: 'text', value: 'Open task' }] }] },
      ],
    },
    {
      type: 'table', alignments: ['left', 'center', 'right'],
      header: [
        [{ type: 'text', value: 'Name' }],
        [{ type: 'text', value: 'Size' }],
        [{ type: 'text', value: 'Owner' }],
      ],
      rows: [
        [
          [{ type: 'text', value: 'Ada' }],
          [{ type: 'text', value: '10' }],
          [{ type: 'text', value: 'Team' }],
        ],
      ],
    },
    { type: 'codeBlock', language: 'ts', text: 'const answer = 42;' },
    {
      type: 'blockquote',
      blocks: [{ type: 'paragraph', inline: [{ type: 'text', value: 'Quoted words' }] }],
    },
    { type: 'htmlBlock', text: '<div>hi</div>' },
    { type: 'thematicBreak' },
  ],
};

export function MarkdownTestApp() {
  const linkState = signal('none');
  return (
    <ThemeProvider>
      <View style={{ flex: 1, minHeight: 0 }}>
        <MarkdownPreviewEditor
          testID="markdown-preview"
          document={FIXTURE}
          resolveImageSrc={(source) => (source === 'assets/pic.png' ? 'asset://pic.png' : null)}
          onLinkPress={(destination) => linkState.set('pressed:' + destination)}
          onExternalUrl={(destination) => linkState.set('external:' + destination)}
        />
        <OcText testID="link-state">{linkState()}</OcText>
      </View>
    </ThemeProvider>
  );
}
mount(MarkdownTestApp);

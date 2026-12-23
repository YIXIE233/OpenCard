import { OpenCardNative } from 'opencard-native';
import { sanitizeMarkdownDocument } from '../components/editors/MarkdownModel';
import type { MarkdownBlock, MarkdownInlineNode, MarkdownProjectIconAttachment } from '../components/editors/MarkdownModel';

interface Node {
  type: string;
  children?: Node[];
  text: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  url: string;
  title: string;
  key: string;
  start?: number;
  checked: boolean;
  align?: string[];
}

export function markdown(source: string, rev: string, icon: (key: string) => MarkdownProjectIconAttachment | null) {
  const inline = (nodes: Node[]): MarkdownInlineNode[] => nodes.map(n => {
    const children = n.children ?? [];
    switch (n.type) {
      case 'code': case 'text': return { type: n.type, value: n.text };
      case 'strong': case 'emphasis': return { type: n.type, children: inline(children) };
      case 'strike': return { type: 'strikethrough', children: inline(children) };
      case 'link': return { type: 'link', destination: n.url, title: n.title, children: inline(children) };
      case 'image': return { type: 'image', source: n.url, title: n.title, alt: children.map(c => c.text).join('') };
      case 'icon': return { type: 'projectIcon', reference: 'icon:' + n.key, icon: icon(n.key) };
      case 'task': return { type: 'text', value: n.checked ? '☑ ' : '☐ ' };
      default: return { type: 'hardBreak' };
    }
  });
  const blocks = (nodes: Node[]): MarkdownBlock[] => nodes.map(n => {
    const children = n.children ?? [];
    const row = (r: Node) => (r.children ?? []).map(cell => inline(cell.children ?? []));
    switch (n.type) {
      case 'heading': return { type: 'heading', level: n.level, inline: inline(children) };
      case 'blockquote': return { type: 'blockquote', blocks: blocks(children) };
      case 'codeBlock': return { type: 'codeBlock', text: children.map(c => c.text).join('') };
      case 'rule': return { type: 'thematicBreak' };
      case 'list': return { type: 'list', ordered: n.start != null, start: n.start ?? 1, tight: true,
        items: children.map(item => {
          const values = item.children ?? [];
          return { blocks: values.some(c => c.type === 'paragraph') ? blocks(values) :
            [{ type: 'paragraph' as const, inline: inline(values) }] };
        }) };
      case 'table': return { type: 'table', alignments: (n.align ?? []).map(a => a.toLowerCase() as 'none' | 'right' | 'left' | 'center'),
        header: children[0] ? row(children[0]) : [], rows: children.slice(1).map(row) };
      default: return { type: 'paragraph', inline: inline(children.length ? children : [n]) };
    }
  });
  return sanitizeMarkdownDocument({ rev, blocks: blocks(JSON.parse(OpenCardNative.markdownAst(source))) });
}

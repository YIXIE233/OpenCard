import { Image, Scroll, Text, View } from 'nsh';
import type { JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcEmpty } from '../base/OcEmpty';
import { OcText } from '../base/OcText';
import {
  markdownCssLengthToSize, markdownInlineToPlainText, readMarkdownDocument,
  sanitizeMarkdownDocument,
} from './MarkdownModel';
import type {
  MarkdownBlock, MarkdownDocumentAccessor, MarkdownInlineNode, MarkdownListItem,
} from './MarkdownModel';

export type {
  MarkdownBlock, MarkdownDocumentAccessor, MarkdownDocumentProjection, MarkdownInlineNode,
  MarkdownListItem, MarkdownProjectionPort, MarkdownProjectIconAttachment,
  MarkdownProjectIconReference,
} from './MarkdownModel';

export interface MarkdownPreviewEditorProps extends OcViewProps {
  /** Lane-1 read-only projection (or accessor). The Rust host owns parsing. */
  document: MarkdownDocumentAccessor;
  /** Shown when the projection has no blocks. */
  emptyLabel?: string;
  /** aria-label for unresolved project icon placeholders. */
  missingIconLabel?: string;
  /** Maps a Markdown image source to a native asset src; null/'' = alt text only. */
  resolveImageSrc?: (source: string) => string | null | undefined;
  /** Host owns navigation; the preview never opens URLs itself. */
  onLinkPress?: (destination: string, title?: string) => void;
  onExternalUrl?: (url: string) => void;
  onImageError?: (source: string) => void;
}

interface InlineStyle {
  strong: boolean;
  emphasis: boolean;
  strike: boolean;
  underline: boolean;
  fontSize?: number;
}

const BASE_STYLE: InlineStyle = { strong: false, emphasis: false, strike: false, underline: false };

// Native Markdown preview: renders the sanitized Rust pulldown-cmark block
// projection as native NSH views. Raw HTML is shown as literal text, unsafe
// link destinations were already neutralized by the model, and unresolved
// images degrade to their alt text (web renderer parity).
export function MarkdownPreviewEditor(props: MarkdownPreviewEditorProps) {
  const theme = useOcTheme();
  const gap = () => theme.number('space-sm');
  const pad = () => theme.number('space-lg');

  const decoration = (style: InlineStyle) => {
    if (style.strike && style.underline) return 'underline line-through' as const;
    if (style.strike) return 'line-through' as const;
    return style.underline ? 'underline' as const : undefined;
  };

  const leafText = (value: string, style: InlineStyle, key: string) => (
    <Text style={{
      fontFamily: style.strong || style.emphasis ? undefined : theme.token('font-sans'),
      fontWeight: style.strong ? 'bold' : undefined,
      fontStyle: style.emphasis ? 'italic' : undefined,
      fontSize: style.fontSize,
      textDecorationLine: decoration(style),
    }}>{value}</Text>
  );

  const renderInline = (nodes: MarkdownInlineNode[], style: InlineStyle): JSX.Element[] => {
    const out: JSX.Element[] = [];
    nodes.forEach((node, index) => {
      const key = 'i' + index;
      if (node.type === 'text' || node.type === 'html') {
        out.push(leafText(node.value, style, key));
      } else if (node.type === 'softBreak' || node.type === 'hardBreak') {
        out.push(<Text>{'\n'}</Text>);
      } else if (node.type === 'code') {
        out.push(
          <Text style={{
            fontFamily: theme.token('font-mono'), backgroundColor: theme.color('bg-hover'),
            borderRadius: theme.number('radius-control'),
            fontSize: style.fontSize,
            textDecorationLine: decoration(style),
          }}>{node.value}</Text>,
        );
      } else if (node.type === 'emphasis') {
        out.push(...renderInline(node.children, { ...style, emphasis: true }));
      } else if (node.type === 'strong') {
        out.push(...renderInline(node.children, { ...style, strong: true }));
      } else if (node.type === 'strikethrough') {
        out.push(...renderInline(node.children, { ...style, strike: true }));
      } else if (node.type === 'link') {
        const linkStyle = { ...style, underline: true };
        const children = renderInline(node.children, linkStyle);
        const open = /^(https?:\/\/|mailto:)/i.test(node.destination) ? props.onExternalUrl : props.onLinkPress;
        if (open) {
          out.push(
            <Text role="link" accessibilityLabel={markdownInlineToPlainText(node.children)}
              onPress={() => open(node.destination, node.title)}
              style={{ color: theme.color('fg-accent'), textDecorationLine: 'underline' }}>
              {children}
            </Text>,
          );
        } else {
          out.push(...children);
        }
      } else if (node.type === 'image') {
        out.push(imageNode(node, key));
      } else if (node.type === 'projectIcon') {
        out.push(projectIconNode(node, key));
      }
    });
    return out;
  };

  const inlineRow = (nodes: MarkdownInlineNode[], key?: string) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
      {renderInline(nodes, BASE_STYLE)}
    </View>
  );

  const imageNode = (node: Extract<MarkdownInlineNode, { type: 'image' }>, key: string) => {
    let src = '';
    try {
      src = props.resolveImageSrc?.(node.source) ?? '';
    } catch {
      src = '';
    }
    if (!src) return <Text>{node.alt}</Text>;
    const image = (
      <Image testID="markdown-image" accessibilityLabel={node.alt || node.title} src={src}
        onError={() => props.onImageError?.(node.source)}
        style={{
          width: node.width ? markdownCssLengthToSize(node.width) : undefined,
          height: node.height ? markdownCssLengthToSize(node.height) : undefined,
          objectFit: node.fit ?? 'contain',
        }} />
    );
    if (!node.align) return image;
    const alignItems = node.align === 'start' ? 'flex-start' : node.align === 'end' ? 'flex-end' : 'center';
    return <View style={{ width: '100%', alignItems }}>{image}</View>;
  };

  const projectIconNode = (node: Extract<MarkdownInlineNode, { type: 'projectIcon' }>, key: string) => {
    const icon = node.icon;
    if (icon?.src) {
      return (
        <Image testID="markdown-project-icon" accessibilityLabel={icon.name} src={icon.src}
          style={{
            width: icon.width ?? 16, height: icon.height ?? 16,
            imageRendering: icon.pixelated ? 'pixelated' : 'auto',
            objectFit: 'contain',
          }} />
      );
    }
    return (
      <View testID="markdown-project-icon-missing"
        accessibilityLabel={props.missingIconLabel ?? 'Project icon unavailable'}
        style={{
          width: icon?.width ?? 16, height: icon?.height ?? 16, flexShrink: 0,
          borderRadius: theme.number('radius-control'), backgroundColor: theme.color('bg-hover'),
        }} />
    );
  };

  const renderBlock = (block: MarkdownBlock, key: string): JSX.Element => {
    if (block.type === 'heading') {
      const size = block.level <= 2 ? 'text-xl' : block.level === 3 ? 'text-lg' : 'text-base';
      return (
        <View style={{ marginTop: gap() }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
            {renderInline(block.inline, { ...BASE_STYLE, strong: true, fontSize: theme.number(size) })}
          </View>
        </View>
      );
    }
    if (block.type === 'codeBlock') {
      return (
        <View style={{
          padding: theme.number('space-md'), borderRadius: theme.number('radius-control'),
          backgroundColor: theme.color('bg-hover'), gap: theme.number('space-2xs'),
        }}>
          {block.language ? <OcText size="xs" tone="muted" mono>{block.language}</OcText> : null}
          <OcText size="sm" mono>{block.text}</OcText>
        </View>
      );
    }
    if (block.type === 'blockquote') {
      return (
        <View style={{
          borderLeftWidth: 3, borderColor: theme.color('border-default'),
          paddingLeft: theme.number('space-md'), gap: gap(),
        }}>
          {block.blocks.map((child, i) => renderBlock(child, key + 'q' + i))}
        </View>
      );
    }
    if (block.type === 'thematicBreak') {
      return <View style={{
        height: hairline(), backgroundColor: theme.color('border-default'), marginVertical: gap(),
      }} />;
    }
    if (block.type === 'list') return renderList(block, key);
    if (block.type === 'table') return renderTable(block, key);
    if (block.type === 'htmlBlock') return <OcText>{block.text}</OcText>;
    return <View>{inlineRow(block.inline)}</View>;
  };

  const renderList = (block: Extract<MarkdownBlock, { type: 'list' }>, key: string) => (
    <View style={{ gap: theme.number('space-2xs') }}>
      {block.items.map((item, i) => listItem(item, block.ordered ? String(block.start + i) + '.' : '•', key + 'l' + i))}
    </View>
  );

  const listItem = (item: MarkdownListItem, marker: string, key: string) => {
    const task = item.checked !== null && item.checked !== undefined;
    const glyph = task ? (item.checked ? ' [x]' : ' [ ]') : '';
    return (
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.number('space-xs') }}>
        <OcText size="sm" mono tone="muted">{marker + glyph}</OcText>
        <View style={{ flex: 1, minWidth: 0, gap: theme.number('space-2xs') }}>
          {item.blocks.map((child, i) => renderBlock(child, key + 'b' + i))}
        </View>
      </View>
    );
  };

  const cellAlign = (align: string) =>
    (align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start') as
      'center' | 'flex-end' | 'flex-start';

  const tableRow = (cells: MarkdownInlineNode[][], aligns: string[], rowKey: string, header: boolean) => (
    <View style={{
      flexDirection: 'row', backgroundColor: header ? theme.color('bg-hover') : undefined,
      borderBottomWidth: hairline(), borderColor: theme.color('border-muted'),
    }}>
      {cells.map((cell, i) => (
        <View style={{
          flex: 1, minWidth: 0, padding: theme.number('space-xs'), alignItems: cellAlign(aligns[i] ?? 'none'),
        }}>
          {header
            ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
                {renderInline(cell, { ...BASE_STYLE, strong: true, fontSize: theme.number('text-sm') })}
              </View>
            : inlineRow(cell)}
        </View>
      ))}
    </View>
  );

  const renderTable = (block: Extract<MarkdownBlock, { type: 'table' }>, key: string) => (
    <View style={{
      borderWidth: hairline(), borderColor: theme.color('border-muted'),
      borderRadius: theme.number('radius-control'), overflow: 'hidden',
    }}>
      {tableRow(block.header, block.alignments, key + 'h', true)}
      {block.rows.map((row, i) => tableRow(row, block.alignments, key + 'r' + i, false))}
    </View>
  );

  const blocks = () => sanitizeMarkdownDocument(readMarkdownDocument(props.document)).blocks;

  const content = () => {
    const list2 = blocks();
    if (list2.length === 0) {
      return <OcEmpty testID="markdown-empty" icon="mdiLanguageMarkdownOutline"
        label={props.emptyLabel ?? ''} />;
    }
    return list2.map((block, i) => renderBlock(block, 'b' + i));
  };

  return (
    <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
      style={[{ flex: 1, minHeight: 0, backgroundColor: theme.color('bg-base') }, props.style]}>
      <Scroll style={{ flex: 1, minHeight: 0 }}>
        <View style={{ padding: pad(), gap: gap() }}>{content()}</View>
      </Scroll>
    </View>
  );
}

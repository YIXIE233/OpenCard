import { iconPaths } from '../base/iconPaths';

export type InlineMarkupNode =
  | { type: 'text'; value: string } | { type: 'strong'; value: string }
  | { type: 'emphasis'; value: string } | { type: 'code'; value: string }
  | { type: 'key'; value: string } | { type: 'break' } | { type: 'icon'; reference: string };
const PATTERN = /\[icon:([^\]\r\n]+)\]|\[(b|i|code|key)\]([^\[\]\r\n]+)\[\/\2\]|\[br\]/gi;
export function parseInlineMarkup(source: string, isKnownIcon?: (name: string) => boolean): readonly InlineMarkupNode[] {
  const nodes: InlineMarkupNode[] = []; let cursor = 0;
  for (const match of source.matchAll(PATTERN)) {
    const index = match.index ?? 0; const value = match[1]?.trim() ?? '';
    const tag = match[2]?.toLocaleLowerCase(); const tagged = match[3] ?? '';
    const iconOk = match[1] !== undefined && (
      !isKnownIcon ? Object.prototype.hasOwnProperty.call(iconPaths, value) : isKnownIcon(value)
    );
    const legacy = match[1] !== undefined && (source[index - 1] === '[' || source[index + match[0].length] === ']');
    if (legacy || (match[1] !== undefined && !iconOk)) continue;
    if (index > cursor) nodes.push({ type: 'text', value: source.slice(cursor, index) });
    if (match[0].toLocaleLowerCase() === '[br]') nodes.push({ type: 'break' });
    else if (match[1] !== undefined && iconOk) nodes.push({ type: 'icon', reference: value });
    else if (tag === 'b') nodes.push({ type: 'strong', value: tagged });
    else if (tag === 'i') nodes.push({ type: 'emphasis', value: tagged });
    else if (tag === 'code') nodes.push({ type: 'code', value: tagged });
    else if (tag === 'key') nodes.push({ type: 'key', value: tagged });
    cursor = index + match[0].length;
  }
  if (cursor < source.length) nodes.push({ type: 'text', value: source.slice(cursor) });
  return nodes;
}
export function inlineMarkupToText(source: string, isKnownIcon?: (name: string) => boolean): string {
  return parseInlineMarkup(source, isKnownIcon).map(n => n.type === 'break' ? ' ' : n.type === 'icon' ? '' : n.value)
    .join('').replace(/\s+/g, ' ').trim();
}

/**
 * Markdown projection model for the native (NSH) preview editor.
 *
 * The Rust host owns Markdown parsing: pulldown-cmark runs with html=false,
 * GFM tables/strikethrough enabled, with literal task markers and soft breaks,
 * after a pre-scan of [[icon:...]] project icon references (FINAL_ARCHITECTURE
 * section 3.8). This module is the typed contract for that projection plus the
 * pure TS sanitizers/parsers the preview needs: project icon reference
 * spelling (port of shared/rich-text/projectIconReference + packageCoordinate),
 * link safety, CSS length handling and HTML neutralization.
 *
 * Nothing here touches the filesystem, the DOM or a WebView.
 */

export interface MarkdownProjectIconReference {
  /** null = current scope, '' = host project (#icon:...), else author/name@semver. */
  packageKey: string | null;
  seriesKey: string;
  iconKey: string;
}

export interface MarkdownProjectIconAttachment {
  name: string;
  src?: string;
  width?: number;
  height?: number;
  tint?: 'context' | 'original';
  pixelated?: boolean;
}

export type MarkdownImageFit = 'contain' | 'cover' | 'fill';
export type MarkdownImageAlign = 'start' | 'center' | 'end';
export type MarkdownTableAlignment = 'none' | 'left' | 'center' | 'right';

export type MarkdownInlineNode =
  | { type: 'text'; value: string }
  | { type: 'softBreak' }
  | { type: 'hardBreak' }
  | { type: 'code'; value: string }
  | { type: 'emphasis' | 'strong' | 'strikethrough'; children: MarkdownInlineNode[] }
  | { type: 'link'; destination: string; title?: string; children: MarkdownInlineNode[] }
  | {
      type: 'image';
      source: string;
      title?: string;
      alt: string;
      width?: string;
      height?: string;
      fit?: MarkdownImageFit;
      align?: MarkdownImageAlign;
    }
  | {
      type: 'projectIcon';
      reference: string;
      icon?: MarkdownProjectIconAttachment | null;
    }
  | { type: 'html'; value: string };

export interface MarkdownListItem {
  checked?: boolean | null;
  blocks: MarkdownBlock[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inline: MarkdownInlineNode[] }
  | { type: 'paragraph'; inline: MarkdownInlineNode[] }
  | { type: 'blockquote'; blocks: MarkdownBlock[] }
  | { type: 'codeBlock'; language?: string; text: string }
  | {
      type: 'list';
      ordered: boolean;
      start: number;
      tight: boolean;
      items: MarkdownListItem[];
    }
  | {
      type: 'table';
      alignments: MarkdownTableAlignment[];
      header: MarkdownInlineNode[][];
      rows: MarkdownInlineNode[][][];
    }
  | { type: 'thematicBreak' }
  | { type: 'htmlBlock'; text: string };

export interface MarkdownDocumentProjection {
  rev: string;
  blocks: MarkdownBlock[];
}

export type MarkdownDocumentAccessor =
  | MarkdownDocumentProjection
  | (() => MarkdownDocumentProjection);

/**
 * Typed port the Rust host implements: source text in, native block
 * projection out. The TSX preview only ever renders projections, so a new
 * rev from the host is the only update signal (no polling, no mirrors).
 */
export interface MarkdownProjectionPort {
  project(source: string): MarkdownDocumentProjection | Promise<MarkdownDocumentProjection>;
}

export const EMPTY_MARKDOWN_DOCUMENT: MarkdownDocumentProjection = { rev: '', blocks: [] };

type UnknownRecord = Record<string, unknown>;

const record = (value: unknown): UnknownRecord =>
  typeof value === 'object' && value !== null ? (value as UnknownRecord) : {};
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function readMarkdownDocument(
  value: MarkdownDocumentAccessor | null | undefined,
): MarkdownDocumentProjection {
  const doc = typeof value === 'function' ? value() : value;
  const source = record(doc);
  return {
    rev: str(source.rev),
    blocks: Array.isArray(source.blocks) ? (source.blocks as MarkdownBlock[]) : [],
  };
}

/** Original projectIconKeyPattern from projectIconReference.ts. */
const PROJECT_ICON_KEY = /^[a-z0-9][a-z0-9._-]*$/;
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Package segments are canonical slugs. The Rust authoring/canonicalization
 * layer owns pinyin transliteration (normalizeKeySlug in the web build), so
 * this validator only accepts already-canonical lowercase slugs: no empty
 * segment, no double separators, no trailing separator (case folds down,
 * matching the original normalizeSegment).
 */
function canonicalSegment(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const segment = value.trim().toLocaleLowerCase();
  if (!PROJECT_ICON_KEY.test(segment)) return null;
  if (segment.includes('--') || /[-._]$/.test(segment)) return null;
  return segment;
}

function parsePackageCoordinate(value: string): string | null {
  const text = value.trim();
  const at = text.lastIndexOf('@');
  if (at < 0) return null;
  const segments = text.slice(0, at).split('/');
  if (segments.length !== 2) return null;
  const author = canonicalSegment(segments[0]);
  const name = canonicalSegment(segments[1]);
  const version = text.slice(at + 1).trim().replace(/^v/i, '');
  if (!author || !name || !SEMVER.test(version)) return null;
  return author + '/' + name + '@' + version;
}

function parseIconBody(
  packageKey: string | null,
  body: string,
): MarkdownProjectIconReference | null {
  const iconBody = body.startsWith('icon:') ? body.slice('icon:'.length) : body;
  const separator = iconBody.indexOf('/');
  if (separator <= 0 || separator === iconBody.length - 1) return null;
  const seriesKey = iconBody.slice(0, separator).trim();
  const iconKey = iconBody.slice(separator + 1).trim();
  if (!PROJECT_ICON_KEY.test(seriesKey) || !PROJECT_ICON_KEY.test(iconKey)) return null;
  return { packageKey, seriesKey, iconKey };
}

export function parseMarkdownProjectIconReference(
  path: string,
): MarkdownProjectIconReference | null {
  const value = path.trim();
  if (!value) return null;
  const hash = value.indexOf('#');
  if (hash < 0) return parseIconBody(null, value);
  const qualifier = value.slice(0, hash).trim();
  if (!qualifier) return parseIconBody('', value.slice(hash + 1).trim());
  const coordinate = parsePackageCoordinate(qualifier);
  return coordinate ? parseIconBody(coordinate, value.slice(hash + 1).trim()) : null;
}

export function formatMarkdownProjectIconReference(
  reference: MarkdownProjectIconReference,
): string {
  const qualifier = reference.packageKey === null ? '' : reference.packageKey + '#';
  return qualifier + 'icon:' + reference.seriesKey + '/' + reference.iconKey;
}

/**
 * Link destinations the preview may activate. Mirrors the web renderer's
 * policy: fragments, relative paths and http/https/mailto only; anything
 * with another scheme (javascript:, data:, vbscript:, ...) is dropped to
 * plain text by the sanitizer.
 */
export function isSafeMarkdownLink(destination: string): boolean {
  const value = destination.trim();
  if (!value || /\s/.test(value)) return false;
  if (value.startsWith('#')) return true;
  if (value.startsWith('./') || value.startsWith('../')) return true;
  if (value.startsWith('/')) return !value.startsWith('//');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  if (!scheme) return true;
  return /^(?:https?|mailto)$/i.test(scheme[1] ?? '');
}

const CSS_LENGTH =
  /^(?:auto|0|(?:\d+(?:\.\d+)?|\.\d+)(?:px|%|em|rem|vw|vh|vmin|vmax|ch|ex|cm|mm|in|pt|pc))$/i;

export function isMarkdownCssLength(value: string): boolean {
  return CSS_LENGTH.test(value.trim());
}

/** CSS length to a native size: px/pt/unitless become points, % stays a string. */
export function markdownCssLengthToSize(value: string): number | `${number}%` | undefined {
  const text = value.trim().toLowerCase();
  if (!text || text === 'auto') return undefined;
  if (text.endsWith('%')) {
    const amount = Number.parseFloat(text.slice(0, -1));
    return Number.isFinite(amount) ? `${amount}%` : undefined;
  }
  const match = /^(\d+(?:\.\d+)?|\.\d+)(px|pt)?$/.exec(text);
  if (!match) return undefined;
  const amount = Number.parseFloat(match[1] ?? '');
  if (!Number.isFinite(amount)) return undefined;
  return match[2] === 'pt' ? (amount * 96) / 72 : amount;
}

const MAX_DEPTH = 64;
const IMAGE_FITS: readonly string[] = ['contain', 'cover', 'fill'];
const IMAGE_ALIGNS: readonly string[] = ['start', 'center', 'end'];
const TABLE_ALIGNS: readonly string[] = ['none', 'left', 'center', 'right'];

function sanitizeIcon(icon: unknown): MarkdownProjectIconAttachment | null {
  const source = record(icon);
  const name = str(source.name);
  if (!name) return null;
  const result: MarkdownProjectIconAttachment = { name };
  if (typeof source.src === 'string' && source.src) result.src = source.src;
  if (typeof source.width === 'number' && Number.isFinite(source.width)) result.width = source.width;
  if (typeof source.height === 'number' && Number.isFinite(source.height)) {
    result.height = source.height;
  }
  if (source.tint === 'context' || source.tint === 'original') result.tint = source.tint;
  if (typeof source.pixelated === 'boolean') result.pixelated = source.pixelated;
  return result;
}

function sanitizeInline(nodes: unknown[], depth: number): MarkdownInlineNode[] {
  if (depth > MAX_DEPTH) return [];
  const out: MarkdownInlineNode[] = [];
  for (const raw of nodes) {
    const node = record(raw);
    const type = str(node.type);
    if (type === 'text') {
      const value = str(node.value);
      if (value) out.push({ type: 'text', value });
    } else if (type === 'code') {
      out.push({ type: 'code', value: str(node.value) });
    } else if (type === 'html') {
      const value = str(node.value);
      if (value) out.push({ type: 'text', value });
    } else if (type === 'softBreak') {
      out.push({ type: 'softBreak' });
    } else if (type === 'hardBreak') {
      out.push({ type: 'hardBreak' });
    } else if (type === 'emphasis' || type === 'strong' || type === 'strikethrough') {
      out.push({ type, children: sanitizeInline(list(node.children), depth + 1) });
    } else if (type === 'link') {
      const children = sanitizeInline(list(node.children), depth + 1);
      const destination = str(node.destination).trim();
      if (destination && isSafeMarkdownLink(destination)) {
        const link: MarkdownInlineNode = { type: 'link', destination, children };
        const title = str(node.title);
        if (title) (link as Extract<MarkdownInlineNode, { type: 'link' }>).title = title;
        out.push(link);
      } else {
        out.push(...children);
      }
    } else if (type === 'image') {
      const source = str(node.source).trim();
      if (!source) continue;
      const image: Extract<MarkdownInlineNode, { type: 'image' }> = {
        type: 'image',
        source,
        alt: str(node.alt),
      };
      const title = str(node.title);
      if (title) image.title = title;
      const width = str(node.width).trim();
      if (width && CSS_LENGTH.test(width)) image.width = width;
      const height = str(node.height).trim();
      if (height && CSS_LENGTH.test(height)) image.height = height;
      const fit = str(node.fit).trim().toLowerCase();
      if (IMAGE_FITS.includes(fit)) image.fit = fit as MarkdownImageFit;
      const align = str(node.align).trim().toLowerCase();
      if (IMAGE_ALIGNS.includes(align)) image.align = align as MarkdownImageAlign;
      out.push(image);
    } else if (type === 'projectIcon') {
      const reference = parseMarkdownProjectIconReference(str(node.reference));
      if (reference) {
        out.push({
          type: 'projectIcon',
          reference: formatMarkdownProjectIconReference(reference),
          icon: sanitizeIcon(node.icon),
        });
      } else {
        const text = '[[' + str(node.reference) + ']]';
        out.push({ type: 'text', value: text });
      }
    }
  }
  return out;
}

function sanitizeCell(cell: unknown, depth: number): MarkdownInlineNode[] {
  return sanitizeInline(list(cell), depth);
}

function sanitizeBlocks(blocks: unknown[], depth: number): MarkdownBlock[] {
  if (depth > MAX_DEPTH) return [];
  const out: MarkdownBlock[] = [];
  for (const raw of blocks) {
    const block = record(raw);
    const type = str(block.type);
    if (type === 'heading') {
      const level = Math.min(6, Math.max(1, Math.round(Number(block.level) || 1)));
      out.push({
        type: 'heading',
        level: level as 1 | 2 | 3 | 4 | 5 | 6,
        inline: sanitizeInline(list(block.inline), depth + 1),
      });
    } else if (type === 'paragraph') {
      const inline = sanitizeInline(list(block.inline), depth + 1);
      if (inline.length > 0) out.push({ type: 'paragraph', inline });
    } else if (type === 'blockquote') {
      const inner = sanitizeBlocks(list(block.blocks), depth + 1);
      if (inner.length > 0) out.push({ type: 'blockquote', blocks: inner });
    } else if (type === 'codeBlock') {
      const language = str(block.language).trim();
      out.push({
        type: 'codeBlock',
        ...(language ? { language } : {}),
        text: str(block.text),
      });
    } else if (type === 'list') {
      const items: MarkdownListItem[] = list(block.items).map((rawItem) => {
        const item = record(rawItem);
        return {
          checked: typeof item.checked === 'boolean' ? item.checked : null,
          blocks: sanitizeBlocks(list(item.blocks), depth + 1),
        };
      });
      const start = Math.max(1, Math.floor(Number(block.start) || 1));
      out.push({
        type: 'list',
        ordered: block.ordered === true,
        start,
        tight: block.tight === true,
        items,
      });
    } else if (type === 'table') {
      const header = list(block.header).map((cell) => sanitizeCell(cell, depth + 1));
      if (header.length === 0) continue;
      const alignments: MarkdownTableAlignment[] = [];
      for (let i = 0; i < header.length; i += 1) {
        const align = str(list(block.alignments)[i]).trim().toLowerCase();
        alignments.push((TABLE_ALIGNS.includes(align) ? align : 'none') as MarkdownTableAlignment);
      }
      const rows = list(block.rows).map((rawRow) => {
        const cells = list(rawRow).map((cell) => sanitizeCell(cell, depth + 1));
        while (cells.length < header.length) cells.push([]);
        return cells.slice(0, header.length);
      });
      out.push({ type: 'table', alignments, header, rows });
    } else if (type === 'thematicBreak') {
      out.push({ type: 'thematicBreak' });
    } else if (type === 'htmlBlock') {
      const text = str(block.text);
      if (text) out.push({ type: 'paragraph', inline: [{ type: 'text', value: text }] });
    }
  }
  return out;
}

/**
 * Neutralize a host projection before rendering: raw HTML becomes literal
 * text (html=false parity), unsafe links lose their destination but keep
 * their visible text, image attributes are whitelisted, and malformed
 * nodes are dropped instead of crashing the preview.
 */
export function sanitizeMarkdownDocument(
  doc: MarkdownDocumentProjection,
): MarkdownDocumentProjection {
  return { rev: doc.rev, blocks: sanitizeBlocks(blocksOf(doc), 0) };
}

function blocksOf(doc: MarkdownDocumentProjection): unknown[] {
  const source = record(doc);
  return Array.isArray(source.blocks) ? source.blocks : [];
}

export function markdownInlineToPlainText(nodes: MarkdownInlineNode[]): string {
  let text = '';
  for (const node of nodes) {
    if (node.type === 'text' || node.type === 'code' || node.type === 'html') {
      text += node.value;
    } else if (node.type === 'softBreak' || node.type === 'hardBreak') {
      text += '\n';
    } else if (node.type === 'emphasis' || node.type === 'strong' || node.type === 'strikethrough') {
      text += markdownInlineToPlainText(node.children);
    } else if (node.type === 'link') {
      text += markdownInlineToPlainText(node.children);
    } else if (node.type === 'image') {
      text += node.alt;
    } else if (node.type === 'projectIcon') {
      text += node.icon?.name ?? '[[' + node.reference + ']]';
    }
  }
  return text;
}

function blockToPlainText(block: MarkdownBlock): string {
  if (block.type === 'heading' || block.type === 'paragraph') {
    return markdownInlineToPlainText(block.inline);
  }
  if (block.type === 'blockquote') return blocksToPlainText(block.blocks);
  if (block.type === 'codeBlock') return block.text;
  if (block.type === 'thematicBreak') return '---';
  if (block.type === 'htmlBlock') return block.text;
  if (block.type === 'list') {
    return block.items.map((item) => blocksToPlainText(item.blocks)).join('\n');
  }
  const cells = [block.header, ...block.rows];
  return cells.map((row) => row.map(markdownInlineToPlainText).join(' | ')).join('\n');
}

function blocksToPlainText(blocks: MarkdownBlock[]): string {
  return blocks.map(blockToPlainText).join('\n\n');
}

export function markdownDocumentToPlainText(doc: MarkdownDocumentProjection): string {
  return blocksToPlainText(doc.blocks);
}

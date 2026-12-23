/**
 * Pure .gitignore text model (native port of gitignoreRules.ts).
 * Lines are the projection; edits are expressed as structured intents by
 * GitignoreEditor, never by mutating a shared document store here.
 */

export type GitignoreMatch = 'extension' | 'name' | 'folder' | 'custom';

export interface GitignoreRule {
  keep: boolean;
  match: GitignoreMatch;
  value: string;
  scope: string;
  deep: boolean;
}

export interface GitignoreRuleEntry { line: number; rule: GitignoreRule }

export const COMMON_GITIGNORE_PATTERNS: readonly string[] = [
  '.DS_Store', 'node_modules/', 'dist/', '*.log', '.env',
];

export function splitGitignoreLines(content: string): string[] {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function joinGitignoreLines(lines: readonly string[]): string {
  return lines.length === 0 ? '' : lines.join('\n') + '\n';
}

export function customGitignoreRule(pattern: string, keep = false): GitignoreRule {
  return { keep, match: 'custom', value: pattern, scope: '', deep: false };
}

function classifyAtom(atom: string, folder: boolean): { match: GitignoreMatch; value: string } | null {
  if (!atom) return null;
  if (/^\*\.[^.\s/*?\\\[\]]+$/.test(atom)) return { match: 'extension', value: atom.slice(2) };
  if (/[*?\\[\]\\]/.test(atom)) return null;
  return { match: folder ? 'folder' : 'name', value: atom };
}

/** Parse one raw line; returns null for blank lines and comments. */
export function parseGitignoreRule(rawLine: string): GitignoreRule | null {
  let line = rawLine.trim();
  if (!line) return null;
  let keep = false;
  if (line.startsWith('\\#') || line.startsWith('\\!')) {
    return customGitignoreRule(line.slice(1));
  }
  if (line.startsWith('#')) return null;
  if (line.startsWith('!')) { keep = true; line = line.slice(1).trim(); }
  if (!line) return null;
  const folder = line.endsWith('/');
  const body = folder ? line.replace(/\/+$/, '') : line;
  const anchored = body.startsWith('/');
  const segments = body.split('/').filter(s => s !== '');
  const deepIndex = segments.indexOf('**');
  if (deepIndex >= 0) {
    const scope = segments.slice(0, deepIndex).join('/');
    const rest = segments.slice(deepIndex + 1);
    const atom = classifyAtom(rest.join('/'), folder && rest.length === 1);
    if (!atom || rest.length !== 1) return customGitignoreRule(line, keep);
    return { keep, match: atom.match, value: atom.value, scope, deep: true };
  }
  if (segments.length > 1) {
    // A scoped pattern without ** keeps its path as the scope.
    const atom = classifyAtom(segments[segments.length - 1], folder);
    if (!atom) return customGitignoreRule(line, keep);
    return { keep, match: atom.match, value: atom.value, scope: segments.slice(0, -1).join('/'), deep: false };
  }
  if (anchored && segments.length === 1) {
    // Leading slash anchors at the repository root: no scope, not deep.
    const atom = classifyAtom(segments[0], folder);
    if (!atom) return customGitignoreRule(line, keep);
    return { keep, match: atom.match, value: atom.value, scope: '', deep: false };
  }
  const atom = classifyAtom(segments[0] ?? '', folder);
  if (!atom) return customGitignoreRule(line, keep);
  return { keep, match: atom.match, value: atom.value, scope: '', deep: false };
}

function escapeLineStart(pattern: string): string {
  return pattern.startsWith('#') || pattern.startsWith('!') ? '\\' + pattern : pattern;
}

export function formatGitignoreRule(rule: GitignoreRule): string {
  const neg = rule.keep ? '!' : '';
  if (rule.match === 'custom') return escapeLineStart(neg + rule.value.trim());
  const value = sanitizeGitignoreValue(rule.match, rule.value);
  const body = rule.match === 'extension' ? `*.${value}` : rule.match === 'folder' ? `${value}/` : value;
  let prefix = '';
  const scope = sanitizeGitignoreScope(rule.scope);
  if (scope) prefix = rule.deep ? `/${scope}/**/` : `/${scope}/`;
  else if (rule.deep) prefix = '**/';
  return escapeLineStart(neg + prefix + body);
}

export function sanitizeGitignoreValue(match: GitignoreMatch, value: string): string {
  let v = value.trim();
  if (match === 'extension') {
    if (v.startsWith('*.')) v = v.slice(2);
    else if (v.startsWith('*')) v = v.slice(1);
    return v.replace(/^\.+/, '').trim();
  }
  if (match === 'custom') return v;
  return v.replace(/^\/+/, '').replace(/\/+$/, '');
}

export function sanitizeGitignoreScope(scope: string): string {
  return scope.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '').trim();
}

export function retargetGitignoreRule(
  rule: GitignoreRule,
  patch: Partial<Pick<GitignoreRule, 'keep' | 'match' | 'value' | 'scope' | 'deep'>>,
): GitignoreRule {
  const match = patch.match ?? rule.match;
  const next: GitignoreRule = {
    keep: patch.keep ?? rule.keep,
    match,
    value: sanitizeGitignoreValue(match, patch.value ?? rule.value),
    scope: match === 'custom' ? '' : sanitizeGitignoreScope(patch.scope ?? rule.scope),
    deep: match === 'custom' ? false : (patch.deep ?? rule.deep),
  };
  if (patch.match !== undefined && patch.match !== rule.match && patch.value === undefined) {
    next.value = sanitizeGitignoreValue(match, next.value);
  }
  return next;
}

export function readGitignoreRules(lines: readonly string[]): GitignoreRuleEntry[] {
  const entries: GitignoreRuleEntry[] = [];
  lines.forEach((line, index) => {
    const rule = parseGitignoreRule(line);
    if (rule) entries.push({ line: index, rule });
  });
  return entries;
}

function ruleTarget(rule: GitignoreRule): string {
  const scope = sanitizeGitignoreScope(rule.scope);
  return scope ? `${scope}/${rule.value}` : rule.value;
}

/** Keep-rules inside an ignored folder never take effect. */
export function ineffectiveKeepLines(entries: readonly GitignoreRuleEntry[]): ReadonlySet<number> {
  const folders = entries
    .filter(e => !e.rule.keep && e.rule.match === 'folder')
    .map(e => ruleTarget(e.rule));
  const out = new Set<number>();
  for (const entry of entries) {
    if (!entry.rule.keep) continue;
    const target = ruleTarget(entry.rule);
    if (folders.some(f => target === f || target.startsWith(f + '/'))) out.add(entry.line);
  }
  return out;
}

export function withRuleAt(
  lines: readonly string[], line: number, rule: GitignoreRule,
): string[] {
  const next = [...lines];
  if (line < 0 || line >= next.length) return next;
  next[line] = formatGitignoreRule(rule);
  return next;
}

export function withoutLine(lines: readonly string[], line: number): string[] {
  return lines.filter((_, i) => i !== line);
}

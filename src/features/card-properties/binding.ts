import type { BindingCandidate } from './types';

export interface BindingContext {
  // Index of the opening "{{".
  start: number;
  // Expression typed so far (after "{{", before the cursor).
  expr: string;
  // Cursor position the context was computed at.
  cursor: number;
}

// Find an unclosed "{{" before the cursor: the last "{{" with no "}}" between
// it and the cursor. Returns null when the cursor is not inside a binding.
export function findBindingContext(text: string, cursor: number = text.length): BindingContext | null {
  const end = Math.max(0, Math.min(cursor, text.length));
  const head = text.slice(0, end);
  const start = head.lastIndexOf('{{');
  if (start < 0) return null;
  if (head.indexOf('}}', start + 2) >= 0) return null;
  return { start, expr: head.slice(start + 2), cursor: end };
}

export function hasBinding(text: string): boolean {
  return /{{[sS]*?}}/.test(text);
}

function lastSegment(expr: string): string {
  const parts = expr.split('.');
  return parts[parts.length - 1] ?? '';
}

// Filter candidates by the typed prefix. Matches the full expression first,
// then falls back to matching only the last dotted segment.
export function filterBindingCandidates(
  candidates: readonly BindingCandidate[],
  expr: string,
): BindingCandidate[] {
  const needle = expr.trim().toLowerCase();
  if (!needle) return [...candidates];
  const segment = lastSegment(needle);
  return candidates.filter((candidate) => {
    const label = candidate.label.toLowerCase();
    const insert = candidate.insert.toLowerCase();
    return label.startsWith(needle) || insert.startsWith(needle)
      || (segment !== needle && (label.startsWith(segment) || insert.startsWith(segment)
        || label.includes('.' + segment) || insert.includes('.' + segment)));
  });
}

// Replace "{{expr" (up to the cursor) with "{{insert}}", keeping the text
// after the cursor untouched.
export function applyBindingCandidate(
  text: string,
  context: BindingContext,
  candidate: BindingCandidate,
): string {
  return text.slice(0, context.start) + '{{' + candidate.insert + '}}' + text.slice(context.cursor);
}

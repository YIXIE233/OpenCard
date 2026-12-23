import { Clipboard } from 'nsh';
import type { RichSnapshot } from './richTextModel';
import type { OcRichTextHandleLike } from './richTextNative';

type Apply = (fn: (h: OcRichTextHandleLike) => string) => RichSnapshot | null;

// Native selections address UTF-8 DSL bytes, not JS code units. Never slice
// half a Unicode character or replay a delayed clipboard result at a new caret.
export function byteLength(value: string) {
  let n = 0;
  for (const ch of value) {
    const c = ch.codePointAt(0)!;
    n += c < 128 ? 1 : c < 2048 ? 2 : c < 65536 ? 3 : 4;
  }
  return n;
}

export function selectedMarkup(s: Pick<RichSnapshot, 'selection' | 'source'>) {
  if (!s.selection.valid) return '';
  let offset = 0, text = '';
  for (const ch of s.source) {
    if (offset >= s.selection.end) break;
    if (offset >= s.selection.start) text += ch;
    offset += byteLength(ch);
  }
  return text;
}

export function richShortcuts(get: () => RichSnapshot | null, act: Apply, enabled: () => boolean, fail: (s: string) => void) {
  const replace = (snap: RichSnapshot, value: string) => {
    if (!enabled() || get() !== snap || !snap.selection.valid) return;
    const { start, end } = snap.selection;
    act(h => h.replaceAtom(start, end, value));
  };
  const copy = (cut: boolean) => {
    const snap = get();
    if (!snap || !enabled()) return;
    const text = selectedMarkup(snap);
    if (text) void Clipboard.writeText(text).then(() => { if (cut) replace(snap, ''); }).catch(e => fail(String(e)));
  };
  const redo = () => act(h => h.redo());
  return {
    'mod+z': () => act(h => h.undo()), 'mod+shift+z': redo, 'mod+y': redo,
    'mod+a': () => act(h => h.setSelection(0, byteLength(get()?.source ?? ''))),
    'mod+c': () => copy(false), 'mod+x': () => copy(true),
    'mod+v': () => {
      const snap = get();
      if (snap) void Clipboard.readText().then(text => { if (text) replace(snap, text); }).catch(e => fail(String(e)));
    },
    'mod+b': () => act(h => h.toggleFormat('bold')), 'mod+i': () => act(h => h.toggleFormat('italic')),
    'mod+u': () => act(h => h.toggleFormat('underline')),
  };
}

export function formatSelection(snap: RichSnapshot, command: string, act: Apply) {
  const { start, end, valid } = snap.selection;
  if (!valid || snap.ime !== 'idle') return;
  const raw = selectedMarkup(snap);
  let before = '@style(' + command + '){', after = '}', text = raw;
  if (command.startsWith('align:')) before = '@align(' + command.slice(6) + '){';
  if (command === 'ordered' || command === 'bullet') {
    before = (command === 'ordered' ? '@list(ordered)' : '@list') + '{@item{';
    text = raw.split('\n').join('}@item{');
    after = '}}';
  }
  if (command === 'clear') {
    // Only unwrap complete character marks. Never discard a binding, icon
    // or unknown tag, nor rewrite the syntax outside the selection.
    before = after = '';
    do {
      const old = text;
      text = text.replace(/@(?:style\([^{}]*\)|bold|italic|underline|strikethrough)\{([^{}]*)\}/g, '$1');
      if (old === text) break;
    } while (text);
    if (text === raw) return;
  }
  if (!act(h => h.replaceAtom(start, end, before + text + after))) return;
  const a = start + byteLength(before);
  act(h => h.setSelection(a, a + byteLength(text)));
}

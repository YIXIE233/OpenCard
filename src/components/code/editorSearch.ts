import { cleanup, effect, keymap, signal } from 'nsh';

// Bind only within the focused surface (including its own search fields).
// A mounted but hidden tab must never steal another editor's shortcuts.
export function editorSearch(
  selection: () => Promise<string> | undefined,
  restore: () => void,
  editable: () => boolean,
) {
  const focused = signal(false);
  const open = signal(false);
  const replacing = signal(false);
  const query = signal('');
  let generation = 0;
  const close = () => {
    generation++;
    open.set(false);
    queueMicrotask(restore);
  };
  const show = async (replace: boolean) => {
    const request = ++generation;
    const selected = await selection()?.catch(() => '');
    if (request !== generation || !focused()) return;
    if (selected && !/[\r\n]/.test(selected)) query.set(selected);
    replacing.set(replace);
    open.set(true);
  };
  effect(() => {
    if (!focused()) return;
    const bindings: Record<string, () => void> = { 'mod+f': () => void show(false) };
    if (editable()) {
      bindings['alt+mod+f'] = () => void show(true);
      bindings['ctrl+h'] = () => void show(true);
    }
    if (open()) bindings.escape = close;
    return keymap.bind(bindings, { when: 'always', overFocused: true });
  });
  cleanup(() => { generation++; });
  return { open, replacing, query, close, focus: () => focused.set(true), blur: () => focused.set(false) };
}

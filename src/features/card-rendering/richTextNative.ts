import { OpenCardNative } from 'opencard-native';
import type { RichSnapshot } from './richTextModel';

export const createRichTextHandle = (source: string) => OpenCardNative.createRichText(source);
export type OcRichTextHandleLike = ReturnType<typeof createRichTextHandle>;

export function parseSnapshot(raw: string): RichSnapshot {
  const data = JSON.parse(raw) as Partial<RichSnapshot>;
  return {
    rev: data.rev ?? '0',
    source: data.source ?? '',
    mode: data.mode ?? 'rich',
    selection: data.selection ?? { start: 0, end: 0, valid: false },
    diagnostics: data.diagnostics ?? [],
    historyLen: data.historyLen ?? 0,
    canUndo: data.canUndo ?? false,
    canRedo: data.canRedo ?? false,
    ime: data.ime ?? 'idle',
    preedit: data.preedit ?? null,
    preview: data.preview ?? null,
    caret: data.caret ?? null,
    selectionRects: data.selectionRects ?? [],
    atoms: data.atoms ?? [],
    frameId: data.frameId ?? 0,
    frameWidth: data.frameWidth ?? 0,
    frameHeight: data.frameHeight ?? 0,
    contentWidthMm: data.contentWidthMm ?? 0,
    contentHeightMm: data.contentHeightMm ?? 0,
    layoutError: data.layoutError ?? null,
    bindingQuery: data.bindingQuery ?? null,
    iconQuery: data.iconQuery ?? null,
  };
}

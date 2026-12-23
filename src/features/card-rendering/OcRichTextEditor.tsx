import { cleanup, computed, effect, keymap, pixelRatio, Scroll, signal, untracked, View } from 'nsh';
import { OcResizeTrack } from '../../components/standard/OcResizeTrack';
import { formatSelection, richShortcuts } from './richTransactions';
import type { InputRef } from 'nsh';
import { Input } from 'nsh/base';
import { OcNativeImage } from 'opencard-native';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { BindingInlineInput } from './BindingInlineInput';
import { OcScaleBar } from './OcScaleBar';
import { RichTextToolbar } from './RichTextToolbar';
import type { RichTextPickerSlot } from './RichTextToolbar';
import { createRichTextHandle, parseSnapshot } from './richTextNative';
import type { OcRichTextHandleLike } from './richTextNative';
import {
  atomReplacement, clickKind, clampBubbleX, diagnosticLineCol,
  isAtomSelected, mmToPt, nextSinkBuffer, ptToMm, selectionOpacity,
  sinkDelta,
} from './richTextModel';
import type { RichSnapshot } from './richTextModel';

// Unified rich-text editor over the native OcRichTextHandle: Rust owns
// layout, painting (stroke/shadow/image-fill, pills, tinted icons) and
// session history; TSX renders the frame, selection rects, a blinking
// caret and a 1pt transparent IME sink pinned at the caret.
export interface OcRichTextEditorProps {
  source?: string;
  projectRoot?: string;
  zoom?: number | (() => number);
  widthMm?: number;
  heightMm?: number;
  fontFamily?: string;
  fontFamilies?: readonly string[];
  fontWeight?: string;
  lineHeightMm?: number;
  onSave?: (value: string) => void;
  onCancel?: () => void;
  fontSizeMm?: number;
  color?: string;
  scope?: string;
  pickerSlot?: RichTextPickerSlot;
  testID?: string;
  onChange?: (source: string) => void;
}

function readValue<T>(value: T | (() => T) | undefined, fallback: T): T {
  if (typeof value === 'function') return (value as () => T)();
  return value === undefined ? fallback : value;
}

interface BindingDraft { mode: 'binding' | 'icon'; atomIndex: number; value: string }

export function OcRichTextEditor(props: OcRichTextEditorProps) {
  const theme = useOcTheme();
  const handle = createRichTextHandle(props.source ?? '');
  const zoomNow = () => Math.max(0.05, Math.min(10, readValue(props.zoom, 1)));
  const error = signal('');
  const snapS = signal<RichSnapshot | null>(null);
  const focusedS = signal(false);
  const caretVisibleS = signal(true);
  const sinkBufS = signal('');
  const bindingS = signal<BindingDraft | null>(null);
  const sourceDraftS = signal('');
  const pendingFlushS = signal(false);
  let sinkRef: InputRef | undefined;
  let ticket = 0;
  let ticketSeq = 0;
  let lastClick = { x: -100, y: -100, t: 0 };
  let lastSource = props.source ?? '';
  const s = () => snapS();
  const sourceMode = computed(() => s()?.mode === 'source');
  const imeBusy = () => (s()?.ime ?? 'idle') !== 'idle';

  const apply = (raw: string): RichSnapshot => {
    const next = parseSnapshot(raw);
    const prev = untracked(() => snapS());
    snapS.set(next);
    caretVisibleS.set(true);
    if (next.source !== prev?.source && next.source !== lastSource) {
      lastSource = next.source;
      props.onChange?.(next.source);
    }
    if (prev?.mode !== 'source' && next.mode === 'source') sourceDraftS.set(next.source);
    return next;
  };

  const act = (fn: (h: OcRichTextHandleLike) => string): RichSnapshot | null => {
    try { error.set(''); return apply(fn(handle)); }
    catch (e) { error.set(String(e)); return null; }
  };

  effect(() => {
    const cfg = JSON.stringify({ zoom: zoomNow(), dpr: pixelRatio(), projectRoot: props.projectRoot ?? '', scope: props.scope,
      widthMm: props.widthMm, heightMm: props.heightMm, fontFamily: props.fontFamily,
      fontSizeMm: props.fontSizeMm, color: props.color ?? '#24292f', fontWeight: props.fontWeight, lineHeightMm: props.lineHeightMm });
    untracked(() => act(h => h.configure(cfg)));
  });

  let disposed = false;
  cleanup(() => { disposed = true; handle.dispose(); });

  // Caret blink is the only repeating UI work, only while focused and
  // outside an IME composition.
  effect(() => {
    s()?.rev;
    if (!focusedS() || imeBusy()) return;
    let timer: ReturnType<typeof setTimeout>;
    const blink = () => { caretVisibleS.set(!caretVisibleS()); timer = setTimeout(blink, 530); };
    timer = setTimeout(blink, 530);
    return () => clearTimeout(timer);
  });

  // A flush requested mid-composition retries once the ticket settles.
  effect(() => {
    if (!pendingFlushS()) return;
    const cur = s();
    if (!cur || cur.ime !== 'idle' || cur.mode !== 'rich') return;
    pendingFlushS.set(false);
    act((h) => h.flushToSource());
  });

  const requestFlush = () => {
    const cur = s();
    if (!cur || cur.mode === 'source') return;
    try { apply(handle.flushToSource()); } catch {
      apply(handle.snapshot());
      pendingFlushS.set(true);
      sinkRef?.commitComposition();
    }
  };

  const openDraft = (mode: 'binding' | 'icon', atomIndex: number, value: string) =>
    bindingS.set({ mode, atomIndex, value });

  const cancelBinding = () => { bindingS.set(null); sinkRef?.focus(); };

  const commitBinding = (text: string) => {
    const draft = bindingS();
    const cur = s();
    bindingS.set(null);
    if (!draft || !cur) return;
    const atom = cur.atoms[draft.atomIndex];
    if (atom && atom.kind === draft.mode) {
      const repl = atomReplacement(draft.mode, text);
      act((h) => h.replaceAtom(atom.dslStart, atom.dslEnd, repl));
    } else {
      // Query spans are UTF-8 byte offsets. Only Rust splices them.
      if (draft.mode === 'binding') act((h) => h.insertBinding(text));
      else act((h) => h.insertIcon(text));
    }
    sinkRef?.focus();
  };

  const openFromToolbar = (mode: 'binding' | 'icon') => {
    const cur = s();
    if (!cur) return;
    const atom = cur.atoms.find((a) => isAtomSelected(a, cur.selection));
    if (atom && atom.kind === mode) {
      openDraft(mode, cur.atoms.indexOf(atom), atom.label);
      return;
    }
    const query = mode === 'binding' ? cur.bindingQuery ?? '' : cur.iconQuery ?? '';
    openDraft(mode, -1, query);
  };

  const onEnter = () => {
    const cur = s();
    if (!cur) return;
    if (bubbleText() !== null) {
      openDraft(bubbleMode(), -1, bubbleText() ?? '');
      return;
    }
    const atom = cur.atoms.find((a) => isAtomSelected(a, cur.selection));
    if (atom && atom.kind !== 'image') {
      openDraft(atom.kind, cur.atoms.indexOf(atom), atom.label);
      return;
    }
    act((h) => h.insertText('\n'));
  };

  // Keyboard: disabled while composing (the sink owns the keys); while a
  // binding draft is open only Escape acts here (Enter lives in the draft).
  effect(() => {
    s()?.rev;
    if (!focusedS() || imeBusy() || sourceMode()) return;
    const opts = { when: 'always', forFocus: true, repeat: true } as const;
    if (bindingS()) return keymap.bind({ escape: () => cancelBinding() }, opts);
    const move = (dir: string, ext: boolean) => () => act((h) => h.moveCaret(dir, ext));
    const shortcuts: Record<string, () => void> = {
      left: move('left', false), right: move('right', false),
      up: move('up', false), down: move('down', false),
      home: move('home', false), end: move('end', false),
      'shift+left': move('left', true), 'shift+right': move('right', true),
      'shift+up': move('up', true), 'shift+down': move('down', true),
      'shift+home': move('home', true), 'shift+end': move('end', true),
      backspace: () => act((h) => h.deleteBackward()),
      delete: () => act((h) => h.deleteForward()),
      enter: () => onEnter(),
      ...richShortcuts(s, act, () => !disposed && focusedS() && !imeBusy() && !sourceMode() && !bindingS(), error.set),
      escape: () => act((h) => h.clearPreview()),
    };
    return keymap.bind(shortcuts, opts);
  });

  const press = (xPt: number, yPt: number, count: number, extend: boolean) => {
    const z = zoomNow();
    const kind = clickKind(lastClick, xPt, yPt, count, Date.now());
    lastClick = { x: xPt, y: yPt, t: kind === 'double' ? 0 : Date.now() };
    const xMm = ptToMm(xPt, z);
    const yMm = ptToMm(yPt, z);
    if (extend) act((h) => h.hitTest(xMm, yMm, true));
    else if (kind === 'double') act((h) => h.selectWord(xMm, yMm));
    else act((h) => h.hitTest(xMm, yMm, false));
    if (!bindingS()) sinkRef?.focus();
  };

  const dragTo = (xPt: number, yPt: number) => {
    const z = zoomNow();
    act((h) => h.hitTest(ptToMm(xPt, z), ptToMm(yPt, z), true));
  };

  const acceptSink = (text: string) => {
    const delta = sinkDelta(sinkBufS(), text);
    sinkBufS.set(nextSinkBuffer(text));
    if (!delta) return;
    // NSH reports the final value before compositionend; the latter is an
    // acknowledgement, not another insert. A cancellation has no onChange.
    if (imeBusy()) act((h) => h.compositionChange(ticket, delta));
    else act((h) => h.insertText(delta));
  };

  const handleComposition = (composing: boolean, text: string) => {
    if (composing) {
      if (s()?.ime === 'idle') {
        ticketSeq += 1;
        ticket = ticketSeq;
        act((h) => h.beginComposition(ticket));
      }
      act((h) => h.updateComposition(ticket, text));
      return;
    }
    const cur = s();
    if (cur && cur.ime !== 'idle') {
      act((h) => h.endComposition(ticket, ''));
    }
  };

  const canvasW = () => mmToPt(Math.max(props.widthMm ?? 85, s()?.contentWidthMm ?? 0), zoomNow());
  const canvasH = () => mmToPt(Math.max(props.heightMm ?? 55, s()?.contentHeightMm ?? 0), zoomNow());
  const caretPt = () => {
    const c = s()?.caret;
    if (!c) return null;
    const z = zoomNow();
    return { x: mmToPt(c.x, z), y: mmToPt(c.y, z), cross: mmToPt(c.cross, z), vertical: c.vertical };
  };
  const bubbleText = () => {
    const cur = s();
    if (!cur || cur.mode !== 'rich' || cur.ime !== 'idle' || bindingS()) return null;
    return cur.bindingQuery !== null ? cur.bindingQuery : cur.iconQuery;
  };
  const bubbleMode = (): 'binding' | 'icon' =>
    (s()?.bindingQuery !== null && s()?.bindingQuery !== undefined ? 'binding' : 'icon');

  const draftRect = () => {
    const d = bindingS();
    const cur = s();
    const z = zoomNow();
    const atom = d && cur ? cur.atoms[d.atomIndex] : undefined;
    if (atom) return { x: mmToPt(atom.x, z), y: mmToPt(atom.y, z), width: mmToPt(atom.width, z), height: mmToPt(atom.height, z) };
    const c = cur?.caret;
    if (c) return { x: mmToPt(c.x, z), y: mmToPt(c.y, z), width: 160, height: Math.max(28, mmToPt(c.cross, z)) };
    return { x: 0, y: 0, width: 160, height: 32 };
  };

  const diagnosticLines = () => (s()?.diagnostics ?? []).map((d) => {
    const pos = diagnosticLineCol(s()?.source ?? '', d.offset);
    return 'ln ' + pos.line + ', col ' + pos.col + ': ' + d.message;
  });

  const toRich = () => {
    if (!sourceMode()) return;
    act((h) => h.setSourceText(sourceDraftS()));
    act((h) => h.switchToRich());
  };

  const richView = () => (
    <View
      testID="richtext-canvas"
      style={{
        position: 'relative', width: canvasW(), height: canvasH(), overflow: 'hidden',
        cursor: 'text', backgroundColor: theme.color('bg-raised'),
        borderWidth: hairline(), borderColor: theme.color('border-default'),
        borderRadius: theme.number('radius-control'),
      }}
      onPressDown={(e) => press(e.position.x, e.position.y, e.clickCount, e.modifiers.shift)}
      onMouseMove={(e) => { if (e.pressedButton === 'left') dragTo(e.position.x, e.position.y); }}
      onPress={() => { if (!bindingS()) sinkRef?.focus(); }}
    >
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
        <OcNativeImage frame={s()?.frameId ?? 0} />
      </View>
      {(s()?.selectionRects ?? []).map((r, i) => (
        <View testID={'rich-sel-' + i} style={{
          pointerEvents: 'none', position: 'absolute',
          left: mmToPt(r.x, zoomNow()), top: mmToPt(r.y, zoomNow()),
          width: mmToPt(r.width, zoomNow()), height: mmToPt(r.height, zoomNow()),
          backgroundColor: theme.color('fg-accent'), opacity: selectionOpacity(focusedS()),
        }} />
      ))}
      <View testID="richtext-caret" style={{
        pointerEvents: 'none', position: 'absolute',
        left: caretPt()?.x ?? 0, top: caretPt()?.y ?? 0,
        width: caretPt()?.vertical ? caretPt()?.cross ?? 2 : 2,
        height: caretPt()?.vertical ? 2 : caretPt()?.cross ?? 16,
        backgroundColor: theme.color('fg-accent'),
        opacity: caretVisibleS() && focusedS() ? 1 : 0,
      }} />
      <Input
        testID="richtext-sink" ref={(el) => { sinkRef = el ?? undefined; }}
        value={sinkBufS()} caret={false} autoFocus multiline autoCorrect={false}
        autoCapitalize="none" accessibilityLabel={t('propertyEditor.fields.content')}
        style={{
          pointerEvents: 'none', position: 'absolute',
          left: caretPt()?.x ?? 0, top: caretPt()?.y ?? 0, width: 1, height: Math.max(1, caretPt()?.cross ?? 16),
          padding: 0, borderWidth: 0, opacity: 0.01, color: 'transparent', backgroundColor: 'transparent',
        }}
        onFocus={() => { focusedS.set(true); caretVisibleS.set(true); }}
        onBlur={() => focusedS.set(false)}
        onCompositionChange={(e) => handleComposition(e.composing, e.text)}
        onChange={(e) => acceptSink(e.value)}
      />
      {bubbleText() !== null ? (
        <View testID="richtext-bubble" onPress={() => openDraft(bubbleMode(), -1, bubbleText() ?? '')}
          style={{
            position: 'absolute', zIndex: 4,
            left: clampBubbleX(caretPt()?.x ?? 0, canvasW(), 170),
            top: (caretPt()?.y ?? 0) + (caretPt()?.cross ?? 16),
            borderRadius: theme.number('radius-control'),
            paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs'),
            backgroundColor: theme.color('bg-active'), borderWidth: hairline(),
            borderColor: theme.color('border-accent'),
          }}>
          <OcText size="sm" color={theme.color('fg-accent')}>{(bubbleText() ?? '') + '  ↵'}</OcText>
        </View>
      ) : null}
      {bindingS() ? (
        <BindingInlineInput testID="richtext-binding-input" value={bindingS()?.value ?? ''}
          x={draftRect().x} y={draftRect().y} width={draftRect().width} height={draftRect().height}
          mode={bindingS()?.mode ?? 'binding'}
          onCommit={(text) => commitBinding(text)} onCancel={() => cancelBinding()} />
      ) : null}
    </View>
  );

  const sourceView = () => (
    <View style={{ width: canvasW() }}>
      <Input testID="richtext-source" multiline value={sourceDraftS()}
        accessibilityLabel={t('editorUi.richSource')}
        style={{
          height: canvasH(), padding: theme.number('space-sm'),
          color: theme.color('fg-default'), backgroundColor: theme.color('bg-raised'),
          borderWidth: hairline(), borderColor: theme.color('border-default'),
          borderRadius: theme.number('radius-control'),
        }}
        onChange={(e) => { sourceDraftS.set(e.value); props.onChange?.(e.value); }} />
    </View>
  );

  const side = signal(320), collapsed = signal(false);
  const controls = (inspector = false) => <RichTextToolbar snapshot={s()} inspector={inspector}
    fontSizeMm={props.fontSizeMm} fontFamily={props.fontFamily} color={props.color} fontFamilies={props.fontFamilies}
    pickerSlot={props.pickerSlot}
    onUndo={() => act(h => h.undo())} onRedo={() => act(h => h.redo())}
    onFormat={kind => act(h => h.toggleFormat(kind))}
    onStyle={command => { const snap = s(); if (snap) formatSelection(snap, command, act); }}
    onInsertBinding={() => openFromToolbar('binding')} onInsertIcon={() => openFromToolbar('icon')}
    onPreviewColor={(c, bg) => act(h => h.previewColor(c, bg))}
    onClearPreview={() => act(h => h.clearPreview())} onCommitPreview={() => act(h => h.commitPreview())} />;
  const save = () => { if (!imeBusy()) props.onSave?.(sourceMode() ? sourceDraftS() : lastSource); };
  return <View testID={props.testID} style={{ flex: 1, flexDirection: 'row', minWidth: 0, minHeight: 0 }}>
    <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      {!sourceMode() && controls()}
      <View style={{ flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: theme.color('bg-raised') }}>
        <Scroll testID="rich-scroll" style={{ flex: 1, minHeight: 0, padding: 8 }}>
          {sourceMode() ? sourceView() : richView()}
          {diagnosticLines().map(line => <OcText size="xs" tone="danger" mono>{line}</OcText>)}
        </Scroll>
        {!sourceMode() && <OcScaleBar zoom={zoomNow()} />}
      </View>
      <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', height: 40, paddingHorizontal: 6 }}>
        <OcButton testID="richtext-mode-rich" size="sm" active={!sourceMode()} iconOnly icon="mdiFormatText"
          accessibilityLabel={t('propertyEditor.richText.richTextMode')} onPress={toRich} />
        <OcButton testID="richtext-mode-source" size="sm" active={sourceMode()} iconOnly icon="mdiCodeTags"
          accessibilityLabel={t('propertyEditor.richText.sourceMode')} onPress={requestFlush} />
        <OcText size="xs" truncate style={{ flex: 1 }} tone="danger">{error() || s()?.layoutError || ''}</OcText>
        {props.onCancel && <OcButton testID="rich-cancel" size="sm" iconOnly icon="mdiClose" iconTone="danger"
          accessibilityLabel={t('propertyEditor.richText.cancel')} onPress={props.onCancel} />}
        {props.onSave && <OcButton testID="rich-apply" size="sm" iconOnly icon="mdiCheck" iconTone="success"
          disabled={imeBusy()} accessibilityLabel={t('propertyEditor.richText.confirm')} onPress={save} />}
      </View>
    </View>
    {props.onSave && !sourceMode() && <>
      <OcResizeTrack orientation="vertical" direction="reverse" minimum={240} maximum={440} value={side()}
        label={t('propertyEditor.richText.toggleProperties')} onUpdateValue={side.set}
        onDoubleClick={() => collapsed.set(!collapsed())} />
      {!collapsed() && <View style={{ width: side(), minHeight: 0 }}>{controls(true)}</View>}
    </>}
  </View>;
}

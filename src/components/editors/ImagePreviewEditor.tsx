/**
 * Native NSH image preview editor (pan/zoom/diff over NSH Image pixels).
 *
 * Zoom is a multiplier of each pane's fitted scale. Wheel zoom is
 * anchored at the pointer, double-click fits, drag pans. Diff supports
 * side-by-side panes and a clipped slider overlay. No document mutation:
 * view state changes fire onViewChange only.
 */
import { Canvas, computed, effect, Image, linkedSignal, PanResponder, signal, untracked, View } from 'nsh';
import type { GestureResponderEvent, KeyEvent } from 'nsh';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import type { OcViewProps } from '../base/control';
import { OcEmpty } from '../base/OcEmpty';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcPanel } from '../base/OcPanel';
import { OcText } from '../base/OcText';
import { AlphaChecker } from '../standard/AlphaChecker';
import { OcSlider } from '../standard/OcSlider';
import {
  clampDiffSplit, clampImageScale, fitImageScale, formatImageMetadata, formatImageZoom,
  imageDisplayRect, stepImageZoom, zoomImageAtPoint,
} from './ImageViewerModel';
import type { ImageDiffMode, ImageMetadataInfo, ImagePan, ImageSize, ImageViewState } from './ImageViewerModel';

export interface ImagePreviewSide {
  src: string;
  label?: string;
  naturalSize?: ImageSize;
}

export interface ImagePreviewEditorProps extends OcViewProps {
  src?: string;
  fileName?: string;
  naturalSize?: ImageSize;
  metadata?: Pick<ImageMetadataInfo, 'format' | 'sizeBytes' | 'colorSpace'>;
  /** Initial pixelated rendering state; the toolbar toggles it internally. */
  pixelated?: boolean;
  /** Initial checkerboard state (default false). */
  checkerboard?: boolean;
  before?: ImagePreviewSide;
  after?: ImagePreviewSide;
  defaultDiffMode?: ImageDiffMode;
  diffMode?: ImageDiffMode;
  onDiffModeChange?: (mode: ImageDiffMode) => void;
  initialView?: ImageViewState;
  onViewChange?: (state: ImageViewState) => void;
}

export function ImagePreviewEditor(props: ImagePreviewEditorProps) {
  const theme = useOcTheme();
  const isDiff = () => !!(props.before || props.after);
  const viewport = signal<ImageSize>({ width: 0, height: 0 });
  const identity = computed(() => [props.src, props.before?.src, props.after?.src].join('\u0000'));
  const restored = computed(() => { identity(); return untracked(() => props.initialView); });
  const transform = linkedSignal<ImageViewState>(() => {
    identity();
    const initial = restored();
    return { scale: clampImageScale(initial?.scale ?? 1), pan: {
      x: Number.isFinite(initial?.pan.x) ? initial!.pan.x : 0, y: Number.isFinite(initial?.pan.y) ? initial!.pan.y : 0,
    } };
  });
  const pixelated = linkedSignal(() => { identity(); return restored()?.pixelated ?? props.pixelated ?? false; });
  const checker = signal(props.checkerboard ?? false);
  const metaOpen = signal(false);
  const zoomDraft = signal<string | null>(null);
  const presets = signal(false);
  const mode = signal<ImageDiffMode>(props.defaultDiffMode ?? props.diffMode ?? 'side-by-side');
  const split = signal(50);
  const natSingle = linkedSignal<ImageSize | null>(() => { identity(); return props.naturalSize ?? null; });
  const natBefore = linkedSignal<ImageSize | null>(() => { identity(); return props.before?.naturalSize ?? null; });
  const natAfter = linkedSignal<ImageSize | null>(() => { identity(); return props.after?.naturalSize ?? null; });
  const failedSingle = linkedSignal(() => { identity(); return false; });
  const failedBefore = linkedSignal(() => { identity(); return false; });
  const failedAfter = linkedSignal(() => { identity(); return false; });
  let lastPan: { x: number; y: number } | null = null;

  const sideBySide = () => isDiff() && mode() === 'side-by-side';
  const frameViewport = (): ImageSize => (sideBySide()
    ? { width: viewport().width / 2, height: viewport().height }
    : viewport());
  const primaryNatural = (): ImageSize | null => {
    return isDiff() ? natAfter() ?? natBefore() : natSingle();
  };
  const scale = computed(() => {
    const nat = primaryNatural();
    const frame = frameViewport();
    return (nat ? fitImageScale(nat, frame) : 1) * transform().scale;
  });
  let frameId: number | undefined;
  let target: ImageViewState | undefined;
  const stopZoom = () => {
    if (frameId !== undefined) cancelAnimationFrame(frameId);
    frameId = undefined;
    target = undefined;
  };
  effect(() => { identity(); return stopZoom; });
  const tick = () => {
    if (!target) return;
    const next = stepImageZoom(transform(), target);
    transform.set(next);
    if (next === target) { frameId = undefined; target = undefined; }
    else frameId = requestAnimationFrame(tick);
  };
  const applyFit = () => {
    stopZoom();
    transform.set({ scale: 1, pan: { x: 0, y: 0 } });
  };
  const applyPanDelta = (dx: number, dy: number) => {
    if (!primaryNatural()) return;
    stopZoom();
    transform.update(v => ({ ...v, pan: { x: v.pan.x + dx, y: v.pan.y + dy } }));
  };
  const localAnchor = (abs: ImagePan): ImagePan => {
    if (!sideBySide()) return abs;
    const half = viewport().width / 2;
    return { x: abs.x >= half ? abs.x - half : abs.x, y: abs.y };
  };
  const zoomAt = (absAnchor: ImagePan, factor: number) => {
    const nat = primaryNatural();
    if (!nat || viewport().width <= 0) return;
    const current = target ?? transform();
    const next = zoomImageAtPoint(current, localAnchor(absAnchor), factor, nat, frameViewport());
    if (next === current) return;
    if (theme.reduced()) { stopZoom(); transform.set(next); return; }
    target = next;
    if (frameId === undefined) frameId = requestAnimationFrame(tick);
  };
  const centerAnchor = (): ImagePan => {
    const frame = frameViewport();
    return sideBySide()
      ? { x: frame.width / 2, y: frame.height / 2 }
      : { x: viewport().width / 2, y: viewport().height / 2 };
  };
  const setZoomPercent = (percent: number) => zoomAt(centerAnchor(), percent / 100 / scale());
  const metaLines = () => formatImageMetadata({
    fileName: props.fileName ?? props.before?.label ?? props.after?.label,
    naturalSize: primaryNatural(),
    format: props.metadata?.format,
    sizeBytes: props.metadata?.sizeBytes,
    colorSpace: props.metadata?.colorSpace,
    scale: scale(),
    pixelated: pixelated(),
  });

  effect(() => {
    if (!viewport().width || !primaryNatural()) return;
    const view = { ...transform(), pixelated: pixelated() };
    untracked(() => props.onViewChange?.(view));
  });

  const panHandlers = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      stopZoom();
      lastPan = { x: e.locationX, y: e.locationY };
    },
    onPanResponderMove: (e: GestureResponderEvent) => {
      if (!lastPan) return;
      applyPanDelta(e.locationX - lastPan.x, e.locationY - lastPan.y);
      lastPan = { x: e.locationX, y: e.locationY };
    },
    onPanResponderEnd: () => { lastPan = null; },
    onPanResponderRelease: () => { lastPan = null; },
    onPanResponderTerminate: () => { lastPan = null; },
  });

  const handleBedKey = (e: KeyEvent) => {
    if (!primaryNatural()) return;
    const step = 32;
    if (e.key === 'ArrowLeft') applyPanDelta(step, 0);
    else if (e.key === 'ArrowRight') applyPanDelta(-step, 0);
    else if (e.key === 'ArrowUp') applyPanDelta(0, step);
    else if (e.key === 'ArrowDown') applyPanDelta(0, -step);
    else if (e.key === '+' || e.key === '=') zoomAt(centerAnchor(), 1.25);
    else if (e.key === '-') zoomAt(centerAnchor(), 1 / 1.25);
    else if (e.key === '0') applyFit();
  };
  const toggleMode = () => {
    const next: ImageDiffMode = mode() === 'slider' ? 'side-by-side' : 'slider';
    mode.set(next);
    props.onDiffModeChange?.(next);
  };
  const toggleButton = (testID: string, label: string, active: boolean, onPress: () => void) => (
    <OcButton testID={testID} label={label} variant="ghost" size="sm" radius="full"
      active={active} onPress={onPress} />
  );
  const divider = () => (
    <View style={{ width: hairline(), height: 20, backgroundColor: theme.color('border-default') }} />
  );
  const sideLabel = (testID: string, text: string, left: number) => (
    <View
      testID={testID}
      style={{
        position: 'absolute', top: 0, left, width: sideBySide() ? '50%' : undefined,
        paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs'),
        borderBottomWidth: hairline(), borderBottomColor: theme.staticColor('border-muted'),
        backgroundColor: theme.color('bg-raised'),
      }}
    >
      <OcText size="sm" tone="muted">{text}</OcText>
    </View>
  );
  const imageStyle = (rect: ReturnType<typeof imageDisplayRect>) => ({
    position: 'absolute' as const,
    left: rect.x, top: rect.y, width: rect.width, height: rect.height,
    boxShadow: theme.token('shadow-md'), pointerEvents: 'none' as const,
    imageRendering: pixelated() ? 'pixelated' as const : 'auto' as const,
    objectFit: 'fill' as const,
  });
  const image = (side: 'image' | 'before' | 'after') => {
    const single = side === 'image';
    const before = side === 'before';
    const size = single ? natSingle : before ? natBefore : natAfter;
    const failed = single ? failedSingle : before ? failedBefore : failedAfter;
    const src = () => single ? props.src : before ? props.before?.src : props.after?.src;
    const rect = () => {
      const natural = size() ?? { width: 1, height: 1 };
      return imageDisplayRect(natural, frameViewport(), transform());
    };
    return <View style={{ position: 'absolute', left: !before && sideBySide() ? '50%' : 0,
      top: 0, height: '100%', width: sideBySide() ? '50%' : '100%', overflow: 'hidden' }}>
      {src() ? <Image testID={'image-' + side} src={src()} style={imageStyle(rect())}
        onLoad={e => {
          if (e.size.width > 0 && e.size.height > 0) size.set(e.size);
          failed.set(false);
        }} onError={() => {
          failed.set(true);
          size.set((single ? props.naturalSize : before ? props.before?.naturalSize : props.after?.naturalSize) ?? null);
        }} /> : null}
      {failed() || !src() ? <OcEmpty testID={'image-error-' + side} icon="mdiImageOutline" label={t('imagePreview.unavailable')} /> : null}
    </View>;
  };
  const splitPct = () => `${clampDiffSplit(split())}%` as const;
  const renderDiff = () => <>
    {image('before')}
    {sideBySide() ? image('after') : <>
      <View testID="image-diff-clip" style={{ position: 'absolute', left: 0, top: 0, height: '100%',
        width: splitPct(), overflow: 'hidden' }}>
        <View style={{ width: viewport().width, height: '100%' }}>{image('after')}</View>
      </View>
      <View testID="image-diff-divider" style={{ position: 'absolute', top: 0, bottom: 0, left: splitPct(),
        width: 2, backgroundColor: theme.color('accent') }} />
    </>}
    {sideLabel('image-before-label', props.before?.label ?? t('editorUi.before'), sideBySide() ? 0 : viewport().width - 80)}
    {sideLabel('image-after-label', props.after?.label ?? t('editorUi.after'), sideBySide() ? viewport().width / 2 : 12)}
    {sideBySide() && <View style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: hairline(),
      backgroundColor: theme.color('border-muted'), pointerEvents: 'none' }} />}
  </>;

  return (
    <View
      testID={props.testID}
      accessibilityLabel={t('imagePreview.viewport', { name: props.fileName ?? '' })}
      style={[{ flex: 1, overflow: 'hidden', position: 'relative' }, props.style]}
    >
      <View
        {...panHandlers.panHandlers}
        testID="image-bed"
        focusable
        captureKeys={['left', 'right', 'up', 'down']}
        accessibilityLabel={t('imagePreview.controls')}
        style={{
          flex: 1, overflow: 'hidden', position: 'relative',
          backgroundColor: theme.color('bg-raised'),
        }}
        onLayout={(e) => viewport.set(e.bounds.size)}
        onKeyDown={handleBedKey}
        onPress={(e) => { presets.set(false); if (e.clickCount === 2) applyFit(); }}
        onWheel={(e) => {
          const unit = e.deltaMode === 'lines' ? 16 : 1;
          const dy = Math.max(-240, Math.min(240, e.delta.y * unit));
          if (dy === 0) return;
          const anchor = e.position ?? centerAnchor();
          zoomAt(anchor, Math.exp(-dy * 0.0015));
        }}
      >
        {checker() ? <AlphaChecker color="#00000000" tile={16} /> :
          <Canvas testID="image-dot-grid"
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, pointerEvents: 'none' }}
            draw={(ctx, size) => {
              ctx.fillStyle = theme.color('fg-subtle', 0.38);
              for (let y = 0; y <= size.height; y += 18) {
                for (let x = 0; x <= size.width; x += 18) ctx.fillRect(x - 1, y - 1, 2, 2);
              }
            }} />}
        {isDiff() ? renderDiff() : image('image')}
      </View>
      {metaOpen() ? (
        <OcPanel
          testID="image-metadata"
          tone="raised"
          padding="2"
          shadow="md"
          style={{ position: 'absolute', top: 12, left: 12, maxWidth: 300 }}
        >
          <Each of={metaLines()} key={(line) => line}>
            {(line) => <OcText size="sm">{line()}</OcText>}
          </Each>
        </OcPanel>
      ) : null}
      {isDiff() && mode() === 'slider' ? (
        <View
          testID="image-diff-bar"
          style={{
            position: 'absolute', bottom: 76, alignSelf: 'center', width: 340,
            flexDirection: 'row', alignItems: 'center', gap: theme.number('space-sm'),
            paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-2xs'),
            borderRadius: theme.number('radius-pill'), borderWidth: hairline(),
            borderColor: theme.color('border-default'), backgroundColor: theme.color('bg-raised'),
            boxShadow: theme.token('shadow-md'),
          }}
        >
          <OcText size="sm" tone="muted">{props.before?.label ?? t('editorUi.before')}</OcText>
          <OcSlider
            testID="image-diff-split"
            accessibilityLabel="Diff split"
            style={{ flex: 1 }}
            value={split()}
            min={0}
            max={100}
            step={1}
            onPreview={(v) => split.set(clampDiffSplit(v))}
            onChange={(v) => split.set(clampDiffSplit(v))}
          />
          <OcText size="sm" tone="muted">{props.after?.label ?? t('editorUi.after')}</OcText>
        </View>
      ) : null}
      {presets() && <View style={{ position: 'absolute', bottom: 54, alignSelf: 'center', flexDirection: 'row',
        backgroundColor: theme.color('bg-raised'), borderRadius: theme.number('radius-control'), boxShadow: theme.token('shadow-md') }}>
        {[100, 200].map(p => <OcButton testID={'image-zoom-' + p} size="sm" variant="ghost" label={p + '%'}
          onPress={() => { zoomDraft.set(null); setZoomPercent(p); }} />)}
        <OcButton testID="image-checkerboard" icon="mdiCheckerboard" iconOnly active={checker()} variant="ghost" size="sm"
          label={t('cardDesigner.shortcuts.previewBackgroundChecker')} onPress={() => checker.set(!checker())} />
        <OcButton testID="image-metadata-toggle" icon="mdiDotsHorizontal" iconOnly active={metaOpen()} variant="ghost" size="sm"
          label={t('imagePreview.controls')} onPress={() => { metaOpen.set(!metaOpen()); presets.set(false); zoomDraft.set(null); }} />
      </View>}
      <View
        testID="image-toolbar"
        style={{
          position: 'absolute', bottom: theme.number('space-xs'), alignSelf: 'center',
          flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
          paddingHorizontal: theme.number('space-xs'), paddingVertical: theme.number('space-2xs'),
          borderRadius: theme.number('radius-control'), borderWidth: hairline(),
          borderColor: theme.color('border-default'), backgroundColor: theme.color('bg-raised'),
          boxShadow: theme.token('shadow-lg'),
        }}
      >
        <OcButton testID="image-zoom-out" iconOnly icon="mdiMagnifyMinusOutline" variant="ghost" size="sm"
          label={t('cardDesigner.shortcuts.zoomOut')} onPress={() => zoomAt(centerAnchor(), 1 / 1.25)} />
        <OcFieldInput testID="image-zoom-label" size="sm" accessibilityLabel={t('app.menu.zoomLevel')}
          value={zoomDraft() ?? formatImageZoom(scale())} onChange={zoomDraft.set}
          onFocus={() => presets.set(!!props.metadata)} onBlur={() => zoomDraft.set(null)}
          onSubmit={e => {
            const n = Number.parseFloat(e.text);
            if (n > 0) setZoomPercent(n);
            presets.set(false);
            zoomDraft.set(null);
          }} style={{ width: 48, textAlign: 'center' }} />
        <OcButton testID="image-fit" iconOnly icon="mdiFitToScreenOutline" variant="ghost" size="sm"
          label={t('cardDesigner.shortcuts.fitViewport')} onPress={() => { applyFit(); presets.set(false); }} />
        <OcButton testID="image-zoom-in" iconOnly icon="mdiMagnifyPlusOutline" variant="ghost" size="sm"
          label={t('cardDesigner.shortcuts.zoomIn')} onPress={() => zoomAt(centerAnchor(), 1.25)} />
        {divider()}
        <OcButton testID="image-pixelated" iconOnly icon="mdiCubeUnfolded" variant={pixelated() ? 'soft' : 'ghost'}
          active={pixelated()} size="sm" label={t('projectConfig.icons.pixelated')} onPress={() => pixelated.set(!pixelated())} />
        {isDiff() && (props.defaultDiffMode || props.diffMode || props.onDiffModeChange) ? (
          toggleButton(
            'image-diff-mode',
            mode() === 'slider' ? 'Side by side' : 'Slider',
            mode() === 'slider',
            toggleMode,
          )
        ) : null}
      </View>
    </View>
  );
}

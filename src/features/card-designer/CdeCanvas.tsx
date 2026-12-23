import { Canvas, createAnimatedValue, effect, Easing, PanResponder, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcResizeHandle } from '../../components/standard/OcResizeHandle';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { fitCamera, pxPerMm, TABLE_INFO_GAP, TABLE_INFO_WIDTH, wheelPixels, wheelZoomAt } from '../card-rendering/cameraMath';
import type { Camera, ViewportInsets } from '../card-rendering/cameraMath';
import { useStageHost } from '../card-rendering/stageHost';
import type { DesignerProjection, ViewportSlot, ViewportSlotProps } from './designerPorts';

interface Frame {
  state: DesignerProjection;
  camera: Camera;
  insets: ViewportInsets;
  size: { width: number; height: number };
}

export function CdePreview(props: Frame & {
  stage: ViewportSlot;
  viewport: Omit<ViewportSlotProps, 'revision' | 'side'>;
  setCamera(cam: Camera): void;
}) {
  const theme = useOcTheme();
  const Stage = props.stage;
  const checker = signal(true);
  const size = signal({ w: 280, h: 374 });
  const mini = () => fitCamera(props.state.widthMm, props.state.heightMm, size().w, size().h, 6);
  const ratio = () => mini().zoom / props.camera.zoom;
  const rect = () => {
    const { left = 0, right = 0, top = 0, bottom = 0 } = props.insets;
    const x = mini().panX + (left - props.camera.panX) * ratio();
    const y = mini().panY + (top - props.camera.panY) * ratio();
    const width = (props.size.width - left - right) * ratio();
    const height = (props.size.height - top - bottom) * ratio();
    return { left: x, top: y, width, height };
  };
  let start: Camera, x = 0, y = 0, factor = 1;
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant(e) { start = props.camera; x = e.pageX; y = e.pageY; factor = ratio(); },
    onPanResponderMove(e) {
      props.setCamera({ ...start, panX: start.panX - (e.pageX - x) / factor, panY: start.panY - (e.pageY - y) / factor });
    },
  });
  return <View testID="cde-preview-panel" style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
    <View style={{ height: 29, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 }}>
      <OcText style={{ flex: 1 }}>{t('cardDesigner.panels.preview')}</OcText>
      <OcButton size="sm" iconOnly icon="mdiCheckerboard" active={checker()} testID="cde-background"
        accessibilityLabel={t('propertyEditor.fields.background')} onPress={() => checker.set(!checker())} />
    </View>
    <View focusable testID="cde-miniature" style={{ flex: 1, overflow: 'hidden', backgroundColor: theme.color('bg-raised') }}
      onLayout={e => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
      onKeyDown={e => {
        if (e.isComposing || e.modifiers.alt || !e.key.startsWith('Arrow')) return;
        const d = e.modifiers.shift ? 40 : 10;
        const dx = e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0;
        const dy = e.key === 'ArrowDown' ? d : e.key === 'ArrowUp' ? -d : 0;
        props.setCamera({ ...props.camera, panX: props.camera.panX - dx, panY: props.camera.panY - dy });
      }}
      onWheel={e => {
        const sx = props.camera.panX + (e.position.x - mini().panX) / ratio();
        const sy = props.camera.panY + (e.position.y - mini().panY) / ratio();
        props.setCamera(wheelZoomAt(props.camera, sx, sy, wheelPixels(e.delta.y, e.deltaMode, props.size.height)));
      }}>
      {checker() && <Canvas style={{ position: 'absolute', width: '100%', height: '100%', pointerEvents: 'none' }}
        draw={ctx => {
          ctx.fillStyle = theme.color('border-muted');
          for (let y = 0; y < size().h; y += 8) {
            for (let x = y % 16; x < size().w; x += 16) ctx.fillRect(x, y, 8, 8);
          }
        }} />}
      <useStageHost.Provider value={{ role: 'preview' }}>
        <Stage {...props.viewport} miniature revision={props.state.rev} side="current" readonly selected={[]}
          options={{ ...props.viewport.options, background: checker() ? 'checker' : 'white', zoom: mini().zoom }}
          onSelect={() => undefined} onZoom={() => undefined} />
      </useStageHost.Provider>
      <View testID="cde-preview-viewport" {...pan.panHandlers} style={{ position: 'absolute', ...rect(),
        borderWidth: 1, borderColor: theme.color('fg-accent'), cursor: 'move' }} />
    </View>
  </View>;
}

export { DotGrid } from '../card-rendering/DotGrid';

function InfoLine(props: { text: string }) {
  const theme = useOcTheme();
  const glow = createAnimatedValue(0);
  let last = props.text;
  effect(() => {
    if (last === props.text) return;
    last = props.text;
    const duration = theme.duration(900);
    if (duration) void glow.keyframes([1, 0], { duration, easing: Easing.out(Easing.quad) });
  });
  return <View>
    <OcText tone="subtle" truncate>{props.text}</OcText>
    <View style={{ position: 'absolute', opacity: glow, boxShadow: '0 0 8px ' + theme.staticColor('accent', 0.7) }}>
      <OcText tone="accent">{props.text}</OcText>
    </View>
  </View>;
}

export function CardInfo(props: {
  camera: Camera; state: DesignerProjection; frozen: boolean;
  resize(width: number, height: number): void;
}) {
  const theme = useOcTheme();
  const draft = signal<{ width: number; height: number } | null>(null);
  const ppm = () => pxPerMm(props.camera.zoom);
  const width = () => draft()?.width ?? props.state.widthMm;
  const height = () => draft()?.height ?? props.state.heightMm;
  const ruler = (axis: 'width' | 'height') => {
    const horizontal = axis === 'width';
    const value = () => horizontal ? width() : height();
    const label = () => t('cardDesigner.info.' + axis + 'Value', { value: value() });
    return <OcResizeHandle testID={'cde-ruler-' + axis} orientation={horizontal ? 'vertical' : 'horizontal'}
      appearance="invisible" value={value()} unitsPerPixel={1 / ppm()} step={0.1} minimum={10} maximum={10000}
      label={label()} disabled={props.frozen}
      onResize={e => {
        const factor = (e.gesture ?? e.keyEvent)?.modifiers.shift ? 1 : 10;
        draft.set({ width: width(), height: height(), [axis]: Math.round(e.value * factor) / factor });
      }}
      onResizeCancel={() => draft.set(null)}
      onResizeEnd={() => {
        if (draft() && (width() !== props.state.widthMm || height() !== props.state.heightMm)) props.resize(width(), height());
        draft.set(null);
      }}
      style={{ position: 'absolute', opacity: 1, alignItems: 'center', justifyContent: 'center',
        left: horizontal ? 0 : -24, top: horizontal ? height() * ppm() : 0,
        width: horizontal ? width() * ppm() : 24, height: horizontal ? 24 : height() * ppm() }}>
      <View style={{ position: 'absolute', backgroundColor: theme.color('fg-subtle', 0.6),
        width: horizontal ? '100%' : 1, height: horizontal ? 1 : '100%' }} />
      <OcText tone="subtle" size="sm" style={{ width: 92, textAlign: 'center', backgroundColor: theme.color('bg-base'),
        transform: horizontal ? undefined : [{ rotate: '-90deg' }] }}>{label()}</OcText>
    </OcResizeHandle>;
  };
  return <View testID="cde-info" style={{ position: 'absolute', left: props.camera.panX, top: props.camera.panY,
    width: width() * ppm(), height: height() * ppm(), pointerEvents: 'box-none', borderWidth: draft() ? 1 : 0,
    borderColor: theme.color('fg-accent') }}>
    {ruler('width')}{ruler('height')}
    <View style={{ position: 'absolute', left: width() * ppm() + TABLE_INFO_GAP, top: 0,
      width: TABLE_INFO_WIDTH, gap: 4, pointerEvents: 'none' }}>
      <InfoLine text={props.state.fileName ?? props.state.title + '.ocdocument'} />
      <InfoLine text={[props.state.title, props.state.version].filter(Boolean).join(' · ')} />
      <InfoLine text={t('cardDesigner.info.instanceTotal', { count: props.state.instances.length })} />
      <View style={{ height: 12 }} />
      <InfoLine text={t('cardDesigner.info.' + props.state.face)} />
      <InfoLine text={t('cardDesigner.info.blockTotal', { count: props.state.layers.length })} />
    </View>
  </View>;
}

export function CdeTablePreviewInfo(props: { cardName: string; widthMm: number; camera: Camera }) {
  const theme = useOcTheme();
  const opacity = createAnimatedValue(0.34);
  const fade = (value: number) => {
    const duration = theme.duration(140);
    if (duration) void opacity.timing(value, { duration, easing: Easing.out(Easing.quad) });
    else opacity.set(value);
  };
  const ppm = () => pxPerMm(props.camera.zoom);
  return <View testID="cde-table-preview-info" onMouseEnter={() => fade(1)} onMouseLeave={() => fade(0.34)}
    style={{ position: 'absolute', opacity, left: props.camera.panX + props.widthMm * ppm() + TABLE_INFO_GAP,
      top: props.camera.panY, width: TABLE_INFO_WIDTH }}>
    <OcText size="sm" truncate style={{ lineHeight: theme.number('text-sm') * 1.55 }}>{props.cardName}</OcText>
  </View>;
}

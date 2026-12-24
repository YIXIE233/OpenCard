import { Canvas, cleanup, computed, createAnimatedValue, effect, Easing, linkedSignal, PanResponder, signal, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { OcCard } from '../../components/standard/OcCard';
import { OcText } from '../../components/base/OcText';
import { OcResizeHandle } from '../../components/standard/OcResizeHandle';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import {
  previewCamera, previewFrame, pxPerMm, TABLE_INFO_GAP, TABLE_INFO_WIDTH, wheelPixels, wheelPoint, type Camera,
} from '../card-rendering/cameraMath';
import { useStageHost } from '../card-rendering/stageHost';
import type { DesignerProjection, ViewportOptions, ViewportSlot, ViewportSlotProps } from './designerPorts';

const backgrounds = {
  checker: { icon: 'mdiCheckerboard', next: 'white', title: 'previewBackgroundWhite' },
  white: { icon: 'mdiSquareOutline', next: 'black', title: 'previewBackgroundBlack' },
  black: { icon: 'mdiSquare', next: 'checker', title: 'previewBackgroundChecker' },
} as const;

interface Frame {
  state: DesignerProjection;
  camera: Camera;
  background: ViewportOptions['background'];
  onBackground(background: ViewportOptions['background']): void;
  zoomByWheelAt(x: number, y: number, delta: number): void;
  size: { width: number; height: number };
}

export function CdePreview(props: Frame & {
  stage: ViewportSlot;
  viewport: Omit<ViewportSlotProps, 'revision' | 'side'>;
  setCamera(cam: Camera): void;
}) {
  const theme = useOcTheme();
  const Stage = props.stage;
  const mode = () => backgrounds[props.background];
  const size = signal({ w: 280, h: 374 });
  const mini = computed(() => previewCamera(props.state.widthMm, props.state.heightMm, size().w, size().h, theme.number('space-xs')));
  const frame = computed(() => previewFrame(props.camera, mini(), props.size, props.state.widthMm, props.state.heightMm));
  const dragging = signal(false);
  const visible = () => dragging() || frame().visible;
  const highlight = (hot: boolean) => ({
    backgroundColor: theme.color('bg-accent', dragging() ? 0.24 : hot ? 0.18 : 0.1),
    boxShadow: '0 0 0 1px ' + theme.staticColor('bg-base', hot ? 1 : 0.72)
      + ', inset 0 0 0 1px ' + theme.staticColor('fg-accent', hot ? 0.42 : 0.22),
  });
  let handle: ViewRef | null = null;
  let start: Camera, x = 0, y = 0, dx = 0, dy = 0, raf = 0;
  const applyMove = () => {
    raf = 0;
    const factor = start.zoom / mini().zoom;
    props.setCamera({ ...start, panX: start.panX - dx * factor, panY: start.panY - dy * factor });
  };
  const finish = () => {
    if (raf) { cancelAnimationFrame(raf); applyMove(); }
    dragging.set(false);
  };
  cleanup(() => { if (raf) cancelAnimationFrame(raf); });
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => visible(),
    onPanResponderGrant(e) {
      start = props.camera; x = e.pageX; y = e.pageY;
      dragging.set(true);
      handle?.focus();
    },
    onPanResponderMove(e) {
      dx = e.pageX - x; dy = e.pageY - y;
      if (!raf) raf = requestAnimationFrame(applyMove);
    },
    onPanResponderRelease: finish, onPanResponderTerminate: finish,
  });
  return <OcCard testID="cde-preview-panel" fill variant="glass" padding={false} title={t('cardDesigner.panels.preview')}
    actions={[{ key: 'cycle-preview-background', testID: 'cde-background', icon: mode().icon,
      title: t('cardDesigner.view.' + mode().title) }]}
    onAction={() => props.onBackground(mode().next)}>
    <View testID="cde-miniature" style={{ flex: 1, overflow: 'hidden',
      backgroundColor: props.background === 'checker' ? theme.color('bg-surface') : props.background === 'black' ? '#000' : '#fff' }}
      onLayout={e => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
      onWheel={e => {
        const anchor = frame().anchor(wheelPoint(e));
        props.zoomByWheelAt(anchor.x, anchor.y, wheelPixels(e.delta.y, e.deltaMode, Math.round(props.size.height)));
      }}>
      {props.background === 'checker' && <Canvas style={{ position: 'absolute', width: '100%', height: '100%', pointerEvents: 'none' }}
        draw={ctx => {
          ctx.fillStyle = theme.color('fg-default', 0.14);
          for (let y = 0; y < size().h; y += 8) {
            for (let x = (y + 8) % 16; x < size().w; x += 16) ctx.fillRect(x, y, 8, 8);
          }
        }} />}
      <useStageHost.Provider value={{ role: 'preview' }}>
        <Stage {...props.viewport} miniature revision={props.state.rev} side="current" readonly selected={[]}
          options={{ ...props.viewport.options, background: props.background, zoom: mini().zoom }}
          onSelect={() => undefined} onZoom={() => undefined} />
      </useStageHost.Provider>
      <View testID="cde-preview-viewport" ref={node => { handle = node; }} {...pan.panHandlers}
        role="button" accessibilityLabel={t('cardDesigner.canvas.moveViewport')} accessibilityElementsHidden={!visible()}
        hitSlop={5} focusable={visible()} hoverStyle={highlight(true)} focusVisibleStyle={highlight(true)}
        captureKeys={['up', 'down', 'left', 'right', 'shift+up', 'shift+down', 'shift+left', 'shift+right']}
        onKeyDown={e => {
          if (!visible() || e.isComposing || !e.key.startsWith('Arrow')) return;
          const d = (e.modifiers.shift ? 40 : 10) * pxPerMm(props.camera.zoom);
          const dx = e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0;
          const dy = e.key === 'ArrowDown' ? d : e.key === 'ArrowUp' ? -d : 0;
          props.setCamera({ ...props.camera, panX: props.camera.panX - dx, panY: props.camera.panY - dy });
        }}
        style={{ position: 'absolute', ...frame().rect, opacity: visible() ? 1 : 0, pointerEvents: visible() ? 'auto' : 'none',
          borderWidth: 1, borderRadius: 2, borderColor: theme.color('border-accent'), cursor: dragging() ? 'grabbing' : 'grab',
          ...highlight(false),
          transitionDuration: theme.duration(theme.number('duration-quick')), transitionTimingFunction: 'cubic-bezier(0.2, 0, 0, 1)',
          transitionProperty: 'opacity, background-color, box-shadow' }} />
    </View>
  </OcCard>;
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
  camera: Camera; state: DesignerProjection; frozen: boolean; visible: boolean;
  resize(width: number, height: number): void;
}) {
  const theme = useOcTheme();
  const draft = signal<{ width: number; height: number } | null>(null);
  const visible = computed(() => props.visible || !!draft());
  const leaving = linkedSignal(() => !visible() && theme.duration(100) > 0);
  const opacity = createAnimatedValue(visible() ? 1 : 0);
  effect(() => {
    const show = visible(), duration = theme.duration(show ? 140 : 100);
    if (!duration) { opacity.set(show ? 1 : 0); return; }
    const easing = show ? Easing.bezier(0, 0, 0.58, 1) : Easing.bezier(0.42, 0, 1, 1);
    void opacity.timing(show ? 1 : 0, { duration, easing });
    if (show) return;
    const timer = setTimeout(() => leaving.set(false), duration);
    return () => clearTimeout(timer);
  });
  const ppm = () => pxPerMm(props.camera.zoom);
  const width = () => draft()?.width ?? props.state.widthMm;
  const height = () => draft()?.height ?? props.state.heightMm;
  const ruler = (axis: 'width' | 'height') => {
    const horizontal = axis === 'width';
    const value = () => horizontal ? width() : height();
    const label = () => t('cardDesigner.info.' + axis + 'Value', { value: value() });
    return <OcResizeHandle testID={'cde-ruler-' + axis} orientation={horizontal ? 'vertical' : 'horizontal'}
      appearance="invisible" value={value()} unitsPerPixel={1 / ppm()} step={0.1} minimum={10} maximum={10000}
      label={label()} disabled={props.frozen || !visible()}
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
  return <>{(visible() || leaving()) && <View testID="cde-info" style={{ position: 'absolute',
    left: props.camera.panX, top: props.camera.panY,
    width: width() * ppm(), height: height() * ppm(), opacity, pointerEvents: visible() ? 'box-none' : 'none', borderWidth: draft() ? 1 : 0,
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
  </View>}</>;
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

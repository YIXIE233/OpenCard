import { Canvas, computed, createAnimatedValue, Easing, effect, linkedSignal, Overlay, Path2D, signal, View, windowSize } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcMotion } from '../../theme/OcMotion';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';
import { OcVisual } from '../base/OcVisual';
import { nodeDragCurve } from './ocNode';
import { useTreeDragHints } from './ocTreeDrag';
import type { OcDragPoint, OcNodeVisual } from './ocNode';
import type { OcTreeDragPreviewState } from './ocTreeDrag';

export interface OcTreeDragPreviewProps extends OcViewProps {
  preview: OcTreeDragPreviewState;
  onCancel: () => void;
  onClosed: () => void;
}

interface Hint { middle: OcDragPoint; label: string; allowed: boolean }

function baseVisual(visual: OcNodeVisual) {
  return visual.type === 'image' ? { type: 'image' as const, src: visual.src, label: visual.label }
    : visual.type === 'style' ? { type: 'style' as const, style: visual.style, label: visual.label }
    : visual;
}

function DragFlow(props: { preview: OcTreeDragPreviewState; curve: ReturnType<typeof nodeDragCurve> | null }) {
  const theme = useOcTheme();
  const motion = useOcMotion();
  const dash = createAnimatedValue(0);
  effect(() => {
    const duration = motion.duration('oc-tree-drag-flow');
    if (duration) void dash.keyframes([0, -9], { duration, easing: Easing.linear, iterations: 'infinite' });
    return () => dash.set(0);
  });
  const bounds = computed(() => {
    const { from, to } = props.preview;
    if (!from || !props.curve) return { top: 0, left: 0, width: 0, height: 0 };
    const bow = props.curve.middle.x - (from.x + to.x) / 2;
    return {
      left: Math.min(from.x, to.x) - 10, top: Math.min(from.y, to.y) - 10,
      width: Math.abs(from.x - to.x) + bow + 20, height: Math.abs(from.y - to.y) + 20,
    };
  });
  return <Canvas testID="tree-drag-curve" style={{ position: 'absolute', ...bounds(), pointerEvents: 'none' }} draw={ctx => {
    if (!props.curve) return;
    const color = theme.color(props.preview.allowed ? 'border-accent' : 'fg-danger');
    const { line, tip, angle } = props.curve;
    ctx.translate(-bounds().left, -bounds().top);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([4, 5]);
    ctx.lineDashOffset = dash;
    ctx.stroke(new Path2D(line));
    ctx.translate(tip.x, tip.y);
    ctx.rotate(angle * Math.PI / 180);
    // The original SVG head inherits the solid stroke, not the path's dashes.
    ctx.setLineDash([]);
    const head = new Path2D('M0 0L-8 -4.5L-8 4.5Z');
    ctx.fillStyle = color;
    ctx.fill(head);
    ctx.stroke(head);
  }} />;
}

export function OcTreeDragPreview(props: OcTreeDragPreviewProps) {
  const theme = useOcTheme();
  const motion = useOcMotion();
  const card = signal({ width: 0, height: 0 });
  const hint = signal({ width: 0, height: 0 });
  const inset = () => theme.number('space-sm');
  const gap = () => theme.number('space-md');
  const closing = computed(() => props.preview.closing);
  const progress = linkedSignal(() => { void closing(); return 0; });
  const opacity = createAnimatedValue(1);
  const curve = computed(() => {
    const p = props.preview;
    if (!p.from) return null;
    return nodeDragCurve(p.from, p.to, p.closing === 'drop' ? progress() : 0, p.closing === 'cancel' ? 1 - progress() : 1);
  });
  const hasCurve = computed(() => !!curve());
  effect(() => {
    if (!closing()) return;
    const duration = theme.duration(theme.number('duration-layout'));
    let stopped = false;
    const start = performance.now();
    const tick = (now: number) => {
      const fraction = Math.max(0, (now - start) / duration);
      if (fraction >= 1) return props.onClosed();
      progress.set(1 - (1 - fraction) ** 3);
      frame = requestAnimationFrame(tick);
    };
    let frame: number | undefined;
    if (duration) {
      void opacity.timing(0, { duration, easing: motion.ease });
      frame = requestAnimationFrame(tick);
    } else queueMicrotask(() => { if (!stopped) props.onClosed(); });
    return () => { stopped = true; cancelAnimationFrame(frame); opacity.set(1); };
  });
  const tip = () => curve()?.tip ?? props.preview.to;
  const node = computed(() => props.preview.node);
  const count = computed(() => props.preview.count);
  const disabled = opacity.mul(theme.number('opacity-disabled'));
  const chip = () => {
    const { visual, label } = node();
    return <View testID="tree-drag-card" onLayout={e => card.set(e.bounds.size)} style={{
      position: 'absolute',
      left: Math.min(tip().x + gap(), windowSize().width - card().width - inset()),
      top: Math.max(inset(), Math.min(tip().y + (props.preview.above ? -card().height - gap() : gap()),
        windowSize().height - card().height - inset())),
      flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'), maxWidth: theme.number('size-lg') * 6,
      paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-2xs'),
      borderRadius: theme.number('radius-control'), borderWidth: hairline(), borderColor: theme.color('border-default'),
      backgroundColor: theme.color('bg-raised'), boxShadow: theme.token('shadow-md'),
      opacity: props.preview.allowed ? opacity : disabled,
    }}>
      {visual ? <OcVisual visual={baseVisual(visual)} label={label} size="md"
        style={visual.type === 'image'
          ? { width: theme.number('icon-size-md'), height: theme.number('icon-size-md'), objectFit: 'contain' } : undefined} />
        : null}
      <OcText truncate style={{ minWidth: 0, flexShrink: 1 }}>{label}</OcText>
      {count() > 1 ? <View style={{
        minWidth: 11, height: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2,
        borderRadius: theme.number('radius-pill'), backgroundColor: theme.color('bg-accent'),
        borderWidth: hairline(), borderColor: theme.color(props.preview.allowed ? 'border-accent' : 'fg-danger'),
      }}><OcText bold color={theme.color('accent-fg')} style={{ fontSize: 7, lineHeight: 9 }}>{String(count())}</OcText></View> : null}
    </View>;
  };
  const hintOpacity = createAnimatedValue(0);
  const hintScale = hintOpacity.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });
  const hints = useTreeDragHints();
  const showHint = computed(() => hints() && hasCurve() && !closing() && (!!props.preview.label || !props.preview.allowed));
  // A leaving label stays at its last midpoint even when the pointer crosses back inside the half-row threshold.
  const lastHint = computed<Hint | null>(previous => {
    if (!showHint()) return previous ?? null;
    const { label, allowed } = props.preview;
    return { middle: curve()!.middle, allowed, label: label || t('app.menu.dropDenied') };
  });
  const faded = linkedSignal(() => { void showHint(); return false; });
  const renderHint = computed(() => !faded() && !!lastHint());
  effect(() => {
    const next = showHint() ? 1 : 0;
    const duration = theme.duration(theme.number('duration'));
    let stale = false;
    const done = () => { if (!stale && !next) faded.set(true); };
    if (duration) void hintOpacity.timing(next, { duration, easing: motion.ease }).then(done);
    else { hintOpacity.set(next); queueMicrotask(done); }
    return () => { stale = true; };
  });
  const quick = () => ({
    transitionDuration: theme.duration(theme.number('duration-quick')),
    transitionTimingFunction: 'cubic-bezier(0.2, 0, 0, 1)' as const,
  });
  const labelChip = () => (
    <View testID="tree-drag-hint" onLayout={e => hint.set(e.bounds.size)} style={{
      position: 'absolute', top: lastHint()!.middle.y - hint().height / 2, opacity: hintOpacity, transform: [{ scale: hintScale }],
      left: Math.max(inset(), Math.min(lastHint()!.middle.x - hint().width / 2, windowSize().width - hint().width - inset())),
      flexDirection: 'row', paddingHorizontal: theme.number('space-sm'),
      paddingVertical: theme.number('space-2xs'), borderRadius: theme.number('radius-control'),
      borderWidth: hairline(), borderColor: theme.color(lastHint()!.allowed ? 'border-accent' : 'fg-danger'),
      ...quick(), transitionProperty: 'border-color',
      backgroundColor: theme.color('bg-raised'), boxShadow: theme.token('shadow-md'),
    }}><OcText size="sm" tone={lastHint()!.allowed ? 'accent' : 'danger'} style={{ ...quick(), transitionProperty: 'color' }}>
      {lastHint()!.label}
    </OcText></View>
  );
  return <Overlay testID={props.testID} closing={!!closing()} onCancel={props.onCancel}
    style={[{ pointerEvents: 'none', top: 0, left: 0, right: 0, bottom: 0, zIndex: theme.number('z-drag-preview') }, props.style]}>
    {hasCurve() && <DragFlow preview={props.preview} curve={curve()} />}
    {chip()}{renderHint() && labelChip()}
  </Overlay>;
}

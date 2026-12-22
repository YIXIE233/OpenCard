import { Canvas, createAnimatedValue, Easing, effect, Path2D, View } from 'nsh';
import { useOcMotion } from '../../theme/OcMotion';
import { nodeDragCurve } from './ocNode';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import { OcVisual } from '../base/OcVisual';
import type { OcDragPoint, OcNodeVisual } from './ocNode';
import { t } from '../../foundation/i18n';

export interface OcTreeDragPreviewState {
  visual?: OcNodeVisual | null;
  label: string;
  count: number;
  allowed: boolean;
  planLabel?: string;
  deniedReason?: string;
  x: number;
  y: number;
  middle?: OcDragPoint | null;
}
export interface OcTreeDragPreviewProps extends OcViewProps {
  preview?: OcTreeDragPreviewState | null;
  deniedText?: string;
  // 'absolute' positions the chip inside a relative parent (how OcTree uses
  // it, in scroll-content coordinates); 'chip' renders just the chip, for use
  // as an NSH `dragPreview` element, which the host places at the pointer.
  mode?: 'absolute' | 'chip';
}

function baseVisual(visual: OcNodeVisual) {
  return visual.type === 'image' ? { type: 'image' as const, src: visual.src, label: visual.label }
    : visual.type === 'style' ? { type: 'style' as const, style: visual.style, label: visual.label }
    : visual;
}

// The chip that follows the pointer during a node drag: dragged node's visual
// and label (plus a count badge for multi-drags), and the drop plan's label.
function DragFlow(props: { allowed: boolean }) {
  const theme = useOcTheme();
  const motion = useOcMotion();
  const dash = createAnimatedValue(0);
  const curve = nodeDragCurve({ x: 0, y: 18 }, { x: 120, y: 6 });
  effect(() => {
    dash.set(0);
    const duration = motion.duration('oc-tree-drag-flow');
    if (duration) void dash.keyframes([0, -9], { duration, easing: Easing.linear, iterations: 'infinite' });
    return () => dash.set(0);
  });
  return <Canvas style={{ width: 120, height: 24, pointerEvents: 'none' }} draw={ctx => {
    ctx.strokeStyle = theme.color(props.allowed ? 'accent' : 'danger');
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 3]);
    ctx.lineDashOffset = dash;
    ctx.stroke(new Path2D(curve.line));
  }} />;
}
export function OcTreeDragPreview(props: OcTreeDragPreviewProps) {
  const theme = useOcTheme();
  const preview = () => props.preview ?? null;
  const chip = () => {
    const p = preview();
    if (!p) return null;
    const danger = !p.allowed;
    return <View style={{
      flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'), maxWidth: 320,
      paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-2xs'),
      borderRadius: theme.number('radius-control'), borderWidth: hairline(),
      borderColor: theme.color(danger ? 'danger' : 'border-accent'),
      backgroundColor: theme.color('bg-raised'), boxShadow: theme.token('shadow-md'),
      opacity: danger ? theme.number('opacity-disabled') : 1,
    }}>
      {p.visual ? <OcVisual visual={baseVisual(p.visual)} label={p.label} size="md"
        style={p.visual.type === 'image'
          ? { width: theme.number('icon-size-md'), height: theme.number('icon-size-md'), objectFit: 'contain' } : undefined} />
        : <OcIcon name="mdiCircleMedium" size="md" />}
      <OcText truncate tone={danger ? 'danger' : 'default'}>{p.label}</OcText>
      {p.count > 1 ? <View style={{
        minWidth: theme.number('size-sm'), height: theme.number('size-sm'), alignItems: 'center',
        justifyContent: 'center', paddingHorizontal: theme.number('space-2xs'),
        borderRadius: theme.number('radius-pill'), backgroundColor: theme.color('bg-raised'),
        borderWidth: hairline(), borderColor: theme.color('border-accent'),
      }}><OcText size="xs" tone="accent">{p.count > 99 ? '99+' : String(p.count)}</OcText></View> : null}
    </View>;
  };
  const labelChip = () => {
    const p = preview();
    if (!p) return null;
    const danger = !p.allowed;
    const text = danger ? p.deniedReason ?? props.deniedText ?? t('app.menu.dropDenied') : p.planLabel ?? null;
    if (!text) return null;
    return <View style={{
      flexDirection: 'row', paddingHorizontal: theme.number('space-xs'),
      paddingVertical: theme.number('space-2xs'), borderRadius: theme.number('radius-control'),
      borderWidth: hairline(), borderColor: theme.color(danger ? 'danger' : 'border-accent'),
      backgroundColor: theme.color('bg-raised'), boxShadow: theme.token('shadow-sm'),
    }}><OcText size="sm" tone={danger ? 'danger' : 'accent'}>{text}</OcText></View>;
  };
  if (props.mode === 'chip') return (
    <View style={{ pointerEvents: 'none', flexDirection: 'column', gap: theme.number('space-2xs') }}>
      {chip()}{preview() && <DragFlow allowed={preview()!.allowed} />}{labelChip()}
    </View>
  );
  const absolute = (p: OcTreeDragPreviewState) => {
  const at = p.middle ?? { x: p.x + 16, y: p.y + theme.number('size-md') };
  return <View testID={props.testID} style={[{
    pointerEvents: 'none', position: 'absolute', left: 0, top: 0, width: 0, height: 0, zIndex: theme.number('z-drag-preview'),
  }, props.style]}>
    <View style={{ position: 'absolute', left: p.x - 120, top: p.y - 6 }}><DragFlow allowed={p.allowed} /></View>
    <View style={{ position: 'absolute', left: p.x, top: p.y }}>{chip()}</View>
    <View style={{ position: 'absolute', left: at.x, top: at.y }}>{labelChip()}</View>
  </View>;
  };
  return <>{preview() ? absolute(preview()!) : null}</>;
}

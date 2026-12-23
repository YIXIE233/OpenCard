import { createAnimatedValue, Easing, effect, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useStageHost } from './stageHost';
import type { NodeGeometry } from './stageGeometry';
import { centerOf } from './stageGeometry';
import { pxPerMm, screenToWorld } from './cameraMath';
import type { Camera } from './cameraMath';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcText } from '../../components/base/OcText';

// Pointer gestures live in OcCardStage. Only the slider and contextual
// controls participate in focus and pointer hit testing.

export interface OverlayPoint {
  x: number;
  y: number;
}

export interface OverlayGuide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string;
}

export interface SelectionOverlayProps {
  geometry?: NodeGeometry;
  camera?: Camera;
  gesture?: string;
  origin?: OverlayPoint;
  onRotate?: (delta: number) => void;
  /** Screen corners of the selected OBB: [top-left, top-right, bottom-right, bottom-left]. */
  corners: readonly [OverlayPoint, OverlayPoint, OverlayPoint, OverlayPoint];
  guides?: readonly OverlayGuide[];
  rotationDeg?: number;
  showRotateKnob?: boolean;
  testID?: string;
}

// Dial geometry ported from CardViewport.vue (all DIP unless noted).
export const ROTATE_ARM_DIP = 44;
export const ROTATE_FAN_HALF_DEG = 50;
export const ROTATE_TICK_STEP_DEG = 15;
export const ROTATE_FADE_RADIUS = 78;
export const ROTATE_TICK_INNER = 53;
export const ROTATE_TICK_MINOR_OUTER = 59;
export const ROTATE_TICK_MAJOR_OUTER = 64;
export const ROTATE_LABEL_RADIUS = 71;
const delays = [24, 36, 48, 60, 72, 84, 0, 0];
const HANDLE_DEFS: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5],
];
const TICK_OFFSETS = [-45, -30, -15, 0, 15, 30, 45];
const LABEL_OFFSETS = [-45, 0, 45];

function dist(a: OverlayPoint, b: OverlayPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Polar helper: 0deg at top, clockwise positive (matches the Vue dial). */
function polar(center: OverlayPoint, deg: number, radius: number): OverlayPoint {
  const rad = (deg * Math.PI) / 180;
  return { x: center.x + Math.sin(rad) * radius, y: center.y - Math.cos(rad) * radius };
}

function Handle(props: { i: number; id?: string; x: number; y: number }) {
  const theme = useOcTheme(), alpha = createAnimatedValue(1);
  const [fx, fy] = HANDLE_DEFS[props.i];
  const w = fx === 0.5 ? 14 : fy === 0.5 ? 6 : 9;
  const h = fy === 0.5 ? 14 : fx === 0.5 ? 6 : 9;
  effect(() => {
    props.id;
    const duration = theme.duration(140);
    if (duration) void alpha.keyframes([0, 1], { duration, delay: delays[props.i], easing: Easing.out(Easing.quad) });
  });
  return <View style={{ position: 'absolute', left: props.x - w / 2, top: props.y - h / 2, width: w, height: h,
    borderWidth: 1.5, borderColor: theme.color('fg-accent'), borderRadius: 2, backgroundColor: theme.color('bg-base'), opacity: alpha }} />;
}

export function SelectionOverlay(props: SelectionOverlayProps) {
  const theme = useOcTheme(), host = useStageHost();
  const center = () => centerOf(props.corners);
  const origin = () => props.origin ?? center();
  const width = () => dist(props.corners[0], props.corners[1]);
  const height = () => dist(props.corners[0], props.corners[3]);
  const angle = () => {
    const [a, b] = props.corners;
    return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  };
  const accent = () => theme.color('fg-accent');
  const rotatable = () => props.showRotateKnob !== false && props.gesture !== 'move' && props.gesture !== 'resize';
  const knob = () => polar(origin(), angle(), ROTATE_ARM_DIP);
  const minY = () => Math.min(...props.corners.map(p => p.y));
  const label = () => {
    if (!props.camera) return '';
    const mm = (n: number) => Math.round(n * 10) / 10 + ' mm';
    if (props.gesture === 'move' && host?.positionOnMove?.()) {
      const p = screenToWorld(props.camera, props.corners[0].x, props.corners[0].y);
      return 'X ' + mm(p.x) + '   Y ' + mm(p.y);
    }
    if (props.gesture === 'resize' && host?.sizeOnResize?.()) {
      const scale = pxPerMm(props.camera.zoom);
      return 'W ' + mm(width() / scale) + '   H ' + mm(height() / scale);
    }
    return '';
  };
  const arm = (deg: number, opacity: number) => {
    const mid = polar(origin(), deg, ROTATE_ARM_DIP / 2);
    return <View style={{ position: 'absolute', left: mid.x - 0.5, top: mid.y - ROTATE_ARM_DIP / 2,
      width: 1, height: ROTATE_ARM_DIP, opacity, backgroundColor: accent(), transform: [{ rotate: deg + 'deg' }] }} />;
  };
  const dial = () => <View style={{ position: 'absolute', pointerEvents: 'none' }}>
    {arm(angle() - ((props.rotationDeg ?? 0) - (props.geometry?.rotationDeg ?? 0)), 0.4)}
    {TICK_OFFSETS.map(offset => {
      const outer = offset % 45 === 0 ? ROTATE_TICK_MAJOR_OUTER : ROTATE_TICK_MINOR_OUTER;
      const deg = angle() + offset, h = outer - ROTATE_TICK_INNER;
      const mid = polar(origin(), deg, outer - h / 2);
      return <View style={{ position: 'absolute', left: mid.x - 0.5, top: mid.y - h / 2, width: 1, height: h,
        backgroundColor: accent(), opacity: 1 - Math.abs(offset) / ROTATE_FAN_HALF_DEG, transform: [{ rotate: deg + 'deg' }] }} />;
    })}
    {LABEL_OFFSETS.map(offset => {
      const p = polar(origin(), angle() + offset, ROTATE_LABEL_RADIUS);
      return <OcText size="xs" color={accent()} style={{ position: 'absolute', left: p.x - 18, top: p.y - 7, width: 36 }}>
        {Math.round((props.rotationDeg ?? 0) + offset) + '°'}
      </OcText>;
    })}
  </View>;
  return <View testID={props.testID} style={{ position: 'absolute', width: '100%', height: '100%', pointerEvents: 'box-none' }}>
    <View style={{ position: 'absolute', width: '100%', height: '100%', pointerEvents: 'none' }}>
      {props.guides?.map(g => <View style={{ position: 'absolute', left: Math.min(g.x1, g.x2), top: Math.min(g.y1, g.y2),
        width: Math.abs(g.x2 - g.x1) || 1, height: Math.abs(g.y2 - g.y1) || 1, backgroundColor: accent() }}>
        {g.label && <OcText size="xs" color={accent()} style={{ position: 'absolute', left: 4, top: -14 }}>{g.label}</OcText>}
      </View>)}
      <View style={{ position: 'absolute', left: center().x - width() / 2, top: center().y - height() / 2,
        width: width(), height: height(), borderWidth: 1.5, borderColor: accent(), transform: [{ rotate: angle() + 'deg' }] }}>
        {HANDLE_DEFS.map(([fx, fy], i) =>
          <Handle i={i} id={props.geometry?.id} x={fx * width() - 1.5} y={fy * height() - 1.5} />)}
      </View>
      {rotatable() && arm(angle(), 1)}
      {props.gesture === 'rotate' && dial()}
      {label() && <View style={{ position: 'absolute', left: center().x - 72, top: minY() - 36,
        backgroundColor: theme.color('bg-surface'), padding: 4, borderRadius: 4 }}>
        <OcText size="sm">{label()}</OcText>
      </View>}
    </View>
    {rotatable() && <View role="adjustable" focusable testID="selection-rotate" accessibilityLabel={t('propertyEditor.fields.rotation')}
      accessibilityValue={{ min: -180, max: 180, now: props.rotationDeg, text: (props.rotationDeg ?? 0) + '°' }}
      onKeyDown={e => {
        if (e.isComposing || e.modifiers.alt || e.modifiers.control || e.modifiers.platform) return;
        const step = e.modifiers.shift ? 15 : 1;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') props.onRotate?.(-step);
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') props.onRotate?.(step);
      }}
      style={{ position: 'absolute', left: knob().x - 9, top: knob().y - 5, width: 18, height: 10, borderRadius: 5,
        borderWidth: 1.5, borderColor: accent(), backgroundColor: theme.color('bg-base'), transform: [{ rotate: angle() + 'deg' }] }} />}
    {!props.gesture && props.geometry && host?.selection && <View style={{ position: 'absolute',
      left: center().x - 110, top: Math.max(4, Math.min(minY(), knob().y) - 44) }}>{host.selection(props.geometry)}</View>}
  </View>;
}

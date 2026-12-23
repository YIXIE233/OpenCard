import { View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcText } from '../../components/base/OcText';

// Visual-only selection chrome: rotated frame, 8 handles, 44pt rotate arm,
// analytic rotation dial and snap-guide lines. All gesture handling lives in
// OcCardStage; this layer is pointerEvents:'none' scenery fed with SCREEN
// (DIP) coordinates computed from the current camera.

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
const HANDLE_SIZE = 10;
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

export function SelectionOverlay(props: SelectionOverlayProps) {
  const theme = useOcTheme();
  const [lt, rt, rb, lb] = props.corners;
  const center: OverlayPoint = {
    x: (lt.x + rt.x + rb.x + lb.x) / 4,
    y: (lt.y + rt.y + rb.y + lb.y) / 4,
  };
  const width = dist(lt, rt);
  const height = dist(lt, lb);
  const rotation = props.rotationDeg ?? 0;
  const accent = theme.color('fg-accent');
  const guides = props.guides ?? [];
  return (
    <View
      testID={props.testID}
      style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    >
      {guides.map((guide, i) => {
        const vertical = guide.x1 === guide.x2;
        const left = vertical ? guide.x1 : Math.min(guide.x1, guide.x2);
        const top = vertical ? Math.min(guide.y1, guide.y2) : guide.y1;
        const w = vertical ? 1 : Math.abs(guide.x2 - guide.x1);
        const h = vertical ? Math.abs(guide.y2 - guide.y1) : 1;
        return (
          <View style={{ position: 'absolute', left, top, width: w, height: h, backgroundColor: accent }}>
            {guide.label ? (
              <OcText size="xs" color={accent} style={{ position: 'absolute', left: 4, top: -14 }}>
                {guide.label}
              </OcText>
            ) : null}
          </View>
        );
      })}
      <View
        style={{
          position: 'absolute', left: center.x - width / 2, top: center.y - height / 2,
          width, height, borderWidth: 1.5, borderColor: accent,
          transform: [{ rotate: rotation + 'deg' }],
        }}
      >
        {HANDLE_DEFS.map(([fx, fy], i) => (
          <View

            style={{
              position: 'absolute', left: fx * width - HANDLE_SIZE / 2, top: fy * height - HANDLE_SIZE / 2,
              width: HANDLE_SIZE, height: HANDLE_SIZE, borderRadius: 2, borderWidth: 1.5,
              borderColor: accent, backgroundColor: theme.color('bg-base'),
            }}
          />
        ))}
        {props.showRotateKnob === false ? null : (
          <>
            <View
              style={{
                position: 'absolute', left: width / 2 - 0.5, top: -ROTATE_ARM_DIP,
                width: 1, height: ROTATE_ARM_DIP, backgroundColor: accent,
              }}
            />
            <View
              style={{
                position: 'absolute', left: width / 2 - 9, top: -ROTATE_ARM_DIP - 5,
                width: 18, height: 10, borderRadius: 5, borderWidth: 1.5,
                borderColor: accent, backgroundColor: theme.color('bg-base'),
              }}
            />
          </>
        )}
      </View>
      {TICK_OFFSETS.map((offset) => {
        const angle = rotation + offset;
        const major = offset === 0;
        const tickH = (major ? ROTATE_TICK_MAJOR_OUTER : ROTATE_TICK_MINOR_OUTER) - ROTATE_TICK_INNER;
        const mid = polar(center, angle, (ROTATE_TICK_INNER + (major ? ROTATE_TICK_MAJOR_OUTER : ROTATE_TICK_MINOR_OUTER)) / 2);
        return (
          <View

            style={{
              position: 'absolute', left: mid.x - 0.75, top: mid.y - tickH / 2, width: 1.5, height: tickH,
              backgroundColor: accent, opacity: major ? 1 : 0.55, transform: [{ rotate: angle + 'deg' }],
            }}
          />
        );
      })}
      {LABEL_OFFSETS.map((offset) => {
        const angle = rotation + offset;
        const pos = polar(center, angle, ROTATE_LABEL_RADIUS);
        return (
          <OcText

            numeric
            size="xs"
            color={theme.color('fg-muted')}
            style={{ position: 'absolute', left: pos.x - 20, top: pos.y - 8, width: 40, textAlign: 'center' }}
          >
            {Math.round(angle) + '\u00B0'}
          </OcText>
        );
      })}
    </View>
  );
}

import { cleanup, effect, signal, View } from 'nsh';
import type { Bounds, JSX } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcResizeTrack } from './OcResizeTrack';

export type DockSide = 'left' | 'right';
export type DockGeometryConfig = Readonly<{
  collapsedExtent: number; minExtent: number; maxExtent: number;
  expandDragThreshold: number; collapseDragThreshold: number; floatingGap: number;
}>;
export type DockGeometry = Readonly<{
  side: DockSide; extent: number; contentWidth: number;
  expansionProgress: number; edgeGap: number; translationX: number; viewportInset: number;
}>;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

function assertGeometryConfig(config: DockGeometryConfig): void {
  const values = [
    config.collapsedExtent, config.minExtent, config.maxExtent,
    config.expandDragThreshold, config.collapseDragThreshold, config.floatingGap,
  ];
  if (values.some(v => !Number.isFinite(v))) throw new RangeError('Dock geometry must be finite');
  if (config.collapsedExtent < 0 || config.minExtent < config.collapsedExtent) {
    throw new RangeError('Dock extents are invalid');
  }
  if (config.maxExtent < config.minExtent) throw new RangeError('Dock maximum extent is invalid');
  const bad = config.expandDragThreshold < 0 || config.collapseDragThreshold < 0 || config.floatingGap < 0;
  if (bad) throw new RangeError('Dock thresholds are invalid');
}

export function clampDockExtent(extent: number, config: DockGeometryConfig): number {
  assertGeometryConfig(config);
  return clamp(Number.isFinite(extent) ? extent : config.collapsedExtent,
    config.collapsedExtent, config.maxExtent);
}

export function resolveSettledDockExtent(
  extent: number, startExtent: number, config: DockGeometryConfig,
): number {
  const current = clampDockExtent(extent, config);
  const start = clampDockExtent(startExtent, config);
  if (start <= config.collapsedExtent) {
    return current > config.collapsedExtent + config.expandDragThreshold
      ? clamp(current, config.minExtent, config.maxExtent) : config.collapsedExtent;
  }
  return current < config.minExtent - config.collapseDragThreshold
    ? config.collapsedExtent : clamp(current, config.minExtent, config.maxExtent);
}

export function resolveDockGeometry(
  side: DockSide, extent: number, config: DockGeometryConfig,
): DockGeometry {
  const resolvedExtent = clampDockExtent(extent, config);
  const span = config.minExtent - config.collapsedExtent;
  const expansionProgress = span === 0 ? 1
    : clamp((resolvedExtent - config.collapsedExtent) / span, 0, 1);
  const contentWidth = Math.max(config.minExtent, resolvedExtent);
  const edgeGap = config.floatingGap * expansionProgress;
  const translationX = side === 'left'
    ? resolvedExtent + edgeGap - contentWidth
    : contentWidth - resolvedExtent - edgeGap;
  return {
    side, extent: resolvedExtent, contentWidth, expansionProgress, edgeGap, translationX,
    viewportInset: resolvedExtent <= config.collapsedExtent ? 0 : resolvedExtent + edgeGap,
  };
}

export interface OcDockProps extends OcViewProps {
  side: DockSide;
  extent: number;
  collapsedExtent: number;
  minExtent: number;
  maxExtent: number;
  expandDragThreshold: number;
  collapseDragThreshold: number;
  floatingGap: number;
  topSize?: number | null;
  topMinHeight: number;
  bottomMinHeight: number;
  splitGap: number;
  responsiveMinStageWidth: number;
  /** NSH substitute for the Vue ResizeObserver on the stage parent. */
  stageWidth?: number;
  widthLabel: string;
  widthTooltip?: string;
  splitLabel: string;
  top?: JSX.Element;
  bottom?: JSX.Element;
  onUpdateExtent?: (value: number) => void;
  onUpdateTopSize?: (value: number) => void;
  onToggleCollapse?: () => void;
  onResizeStart?: (axis: 'width' | 'split') => void;
  onResizeEnd?: (axis: 'width' | 'split') => void;
}

export function OcDock(props: OcDockProps) {
  const theme = useOcTheme();
  const measuredTopSize = signal(0);
  const measuredStackHeight = signal(0);
  const isResizing = signal(false);
  const splitValue = signal(props.topSize ?? props.topMinHeight);
  let widthStart = props.extent;
  let splitStart = props.topSize ?? props.topMinHeight;
  let widthDragging = false;
  let splitDragging = false;

  const config = (): DockGeometryConfig => ({
    collapsedExtent: props.collapsedExtent, minExtent: props.minExtent,
    maxExtent: props.maxExtent, expandDragThreshold: props.expandDragThreshold,
    collapseDragThreshold: props.collapseDragThreshold, floatingGap: props.floatingGap,
  });
  const geometry = () => resolveDockGeometry(props.side, props.extent, config());
  const splitMax = () => Math.max(
    props.topMinHeight, measuredStackHeight() - props.bottomMinHeight - props.splitGap,
  );
  const resolvedTopSize = () => {
    const source = (props.topSize ?? measuredTopSize()) || props.topMinHeight;
    return clamp(source, props.topMinHeight, splitMax());
  };
  const splitHandleValue = () =>
    props.topSize ?? (isResizing() ? splitValue() : resolvedTopSize());

  effect(() => {
    const w = props.stageWidth ?? 0;
    if (w > 0 && w < props.responsiveMinStageWidth && props.extent > props.collapsedExtent) {
      props.onUpdateExtent?.(props.collapsedExtent);
    }
  });
  cleanup(() => { widthDragging = false; splitDragging = false; });

  const onLayout = (which: 'top' | 'stack') => (e: { bounds: Bounds }) => {
    if (which === 'top') measuredTopSize.set(e.bounds.size.height);
    else measuredStackHeight.set(e.bounds.size.height);
  };

  const widthStartH = () => {
    widthStart = props.extent;
    widthDragging = true; isResizing.set(true);
    props.onResizeStart?.('width');
  };
  const widthResizeH = (c: { value: number }) => {
    props.onUpdateExtent?.(c.value);
  };
  const widthEndH = () => {
    if (!widthDragging) return;
    const settled = resolveSettledDockExtent(props.extent, widthStart, config());
    props.onUpdateExtent?.(settled);
    widthDragging = false; isResizing.set(false);
    props.onResizeEnd?.('width');
  };
  const widthCancelH = () => {
    if (!widthDragging) return;
    props.onUpdateExtent?.(widthStart);
    widthDragging = false; isResizing.set(false);
  };

  const splitStartH = () => {
    splitStart = resolvedTopSize();
    splitValue.set(splitStart);
    splitDragging = true; isResizing.set(true);
    props.onResizeStart?.('split');
  };
  const splitResizeH = (c: { value: number }) => {
    splitValue.set(c.value);
    props.onUpdateTopSize?.(c.value);
  };
  const splitEndH = () => {
    if (!splitDragging) return;
    splitDragging = false; isResizing.set(false);
    props.onResizeEnd?.('split');
  };
  const splitCancelH = () => {
    if (!splitDragging) return;
    splitValue.set(splitStart);
    props.onUpdateTopSize?.(splitStart);
    splitDragging = false; isResizing.set(false);
  };

  const hasBottom = () => !!props.bottom;
  const geo = () => geometry();

  return (
    <View
      testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
      style={[{
        pointerEvents: 'box-none', zIndex: theme.number('z-shell-floating-control'),
        position: 'absolute',
        left: props.side === 'left' ? 0 : undefined,
        right: props.side === 'right' ? 0 : undefined,
        top: props.floatingGap, bottom: props.floatingGap,
        width: geo().contentWidth,
        transform: [{ translateX: geo().translationX }],
      }, props.style]}
    >
      <View
        onLayout={onLayout('stack')}
        style={{
          flexDirection: 'column', height: '100%', gap: props.splitGap,
          minHeight: 0, minWidth: 0,
        }}
      >
        <View
          onLayout={onLayout('top')}
          style={{
            height: hasBottom() ? resolvedTopSize() : undefined,
            flex: hasBottom() ? undefined : 1,
            minHeight: hasBottom() ? undefined : 0,
            overflow: 'hidden', minWidth: 0,
            backgroundColor: theme.color('bg-surface'),
            borderRadius: theme.number('radius-surface'),
          }}
        >
          {props.top}
        </View>
        {hasBottom() ? (
          <>
            <View style={{
              position: 'absolute', top: resolvedTopSize() - theme.number('space-sm') / 2,
              left: 0, right: 0, height: theme.number('space-sm'),
            }}>
              <OcResizeTrack
                minimum={props.topMinHeight} maximum={splitMax()} value={splitHandleValue()}
                label={props.splitLabel} orientation="horizontal" direction="normal"
                step={16}
                onResizeStart={splitStartH} onResize={splitResizeH}
                onResizeEnd={splitEndH} onResizeCancel={splitCancelH}
              />
            </View>
            <View style={{
              flex: 1, minHeight: 0, overflow: 'hidden', minWidth: 0,
              backgroundColor: theme.color('bg-surface'),
              borderRadius: theme.number('radius-surface'),
            }}>
              {props.bottom}
            </View>
          </>
        ) : null}
      </View>
      <OcResizeTrack
        minimum={props.collapsedExtent} maximum={props.maxExtent} value={props.extent}
        label={props.widthLabel} tooltip={props.widthTooltip}
        orientation="vertical" edge={props.side === 'left' ? 'right' : 'left'}
        placement="outside" direction={props.side === 'left' ? 'normal' : 'reverse'}
        step={16}
        onResizeStart={widthStartH} onResize={widthResizeH}
        onResizeEnd={widthEndH} onResizeCancel={widthCancelH}
        onDoubleClick={() => props.onToggleCollapse?.()}
        style={{ pointerEvents: 'auto' }}
      />
    </View>
  );
}

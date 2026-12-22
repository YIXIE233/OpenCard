import { View } from 'nsh';
import type { PressEvent } from 'nsh';
import type { TooltipStateMachine } from '../../foundation/tooltipState';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcResizeHandle } from './OcResizeHandle';
import type { OcResizeDirection, OcResizeHandleChange, OcResizeHandleEvent, OcResizeOrientation } from './OcResizeHandle';

export type OcResizeEdge = 'top' | 'right' | 'bottom' | 'left';
export type OcResizePlacement = 'inside' | 'center' | 'outside';

export interface OcResizeTrackProps extends OcViewProps {
  minimum: number; maximum: number; value: number; label: string; tooltip?: string;
  orientation?: OcResizeOrientation;
  appearance?: 'grip' | 'gradient' | 'invisible';
  direction?: OcResizeDirection; step?: number; unitsPerPixel?: number; disabled?: boolean;
  edge?: OcResizeEdge; placement?: OcResizePlacement;
  tooltipMachine?: TooltipStateMachine; tooltipTargetId?: string;
  onUpdateValue?: (value: number) => void;
  onResize?: (change: OcResizeHandleChange) => void;
  onResizeStart?: (e: OcResizeHandleEvent) => void;
  onResizeEnd?: (e: OcResizeHandleEvent) => void;
  onResizeCancel?: (e: OcResizeHandleEvent) => void;
  onDoubleClick?: (e: PressEvent) => void;
}

export function OcResizeTrack(props: OcResizeTrackProps) {
  const theme = useOcTheme();
  const vertical = () => props.orientation === 'vertical';
  const edgeStyle = () => {
    const edge = props.edge;
    if (!edge) return {};
    const place = props.placement ?? 'center';
    const off = place === 'center' ? '50%' : place === 'outside' ? '100%' : '0%';
    const neg = place === 'inside' ? '0%' : '-' + off;
    const base: Record<string, string | number> = { position: 'absolute', zIndex: 5 };
    if (edge === 'top') return { ...base, top: 0, left: 0, right: 0, transform: `translateY(${place === 'inside' ? '0%' : neg})` };
    if (edge === 'bottom') return { ...base, bottom: 0, left: 0, right: 0, transform: `translateY(${off})` };
    if (edge === 'right') return { ...base, top: 0, bottom: 0, right: 0, transform: `translateX(${off})` };
    return { ...base, top: 0, bottom: 0, left: 0, transform: `translateX(${neg})` };
  };
  return (
    <View
      testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
      onPress={e => { if (e.clickCount === 2) props.onDoubleClick?.(e); }}
      style={[{
        position: 'relative', alignItems: 'center', justifyContent: 'center',
        minWidth: 0, minHeight: 0,
        width: vertical() ? theme.number('space-sm') : '100%',
        height: vertical() ? '100%' : theme.number('space-sm'),
        ...edgeStyle(),
      }, props.style]}
    >
      <OcResizeHandle
        minimum={props.minimum} maximum={props.maximum} value={props.value}
        label={props.label} tooltip={props.tooltip} orientation={props.orientation}
        appearance={props.appearance} direction={props.direction} step={props.step}
        unitsPerPixel={props.unitsPerPixel} disabled={props.disabled}
        tooltipMachine={props.tooltipMachine} tooltipTargetId={props.tooltipTargetId}
        onUpdateValue={props.onUpdateValue} onResize={props.onResize}
        onResizeStart={props.onResizeStart} onResizeEnd={props.onResizeEnd}
        onResizeCancel={props.onResizeCancel}
      />
    </View>
  );
}

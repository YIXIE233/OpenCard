import type { ViewStyle } from 'nsh';
import { OcScaleBar as ScaleBar } from '../../components/standard/OcScaleBar';
import type { OcScaleBarInsets } from '../../components/standard/OcScaleBar';
import { DIP_PER_MM } from '../../foundation/scaleBar';

// Viewport insets occupied by floating chrome; the bar hugs the free corner.
export type OcStageScaleBarInsets = OcScaleBarInsets;

export interface OcScaleBarProps {
  /** Camera zoom factor (0.1..20); the bar length follows automatically. */
  zoom: number;
  insets?: OcStageScaleBarInsets;
  testID?: string;
  style?: ViewStyle;
}

/**
 * Reusable zoom-driven scale bar for stage-like surfaces (card stage and
 * richtext ruler share this). Length is a 5/2/1 x decade mm value whose
 * on-screen width never exceeds SCALE_BAR_MAX_WIDTH DIP.
 */
export function OcScaleBar(props: OcScaleBarProps) {
  return <ScaleBar testID={props.testID} insets={props.insets} style={props.style} pixelsPerMm={props.zoom * DIP_PER_MM} />;
}

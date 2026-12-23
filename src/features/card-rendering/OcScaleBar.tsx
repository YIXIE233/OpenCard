import { View } from 'nsh';
import type { ViewStyle } from 'nsh';
import { OcText } from '../../components/base/OcText';
import { OcScaleBar as ScaleBar } from '../../components/standard/OcScaleBar';
import type { OcScaleBarInsets } from '../../components/standard/OcScaleBar';
import { DIP_PER_MM, resolveScaleBarForZoom } from '../../foundation/scaleBar';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';

// Viewport insets occupied by floating chrome; the bar hugs the free corner.
export type OcStageScaleBarInsets = OcScaleBarInsets;

export interface OcScaleBarProps {
  /** Camera zoom factor (0.1..20); the bar length follows automatically. */
  zoom: number;
  inline?: boolean;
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
  const theme = useOcTheme();
  const bar = () => resolveScaleBarForZoom(props.zoom);
  if (props.inline) return <View testID={props.testID} role="image" accessibilityLabel={bar().lengthMm + 'mm'}
    style={{ pointerEvents: 'none', position: 'absolute', width: bar().width,
      left: theme.number('space-sm'), bottom: theme.number('space-sm'), borderColor: theme.color('fg-muted'),
      borderLeftWidth: hairline(), borderRightWidth: hairline(), borderBottomWidth: hairline() }}>
    <OcText size="xs" tone="muted" style={{ textAlign: 'center', lineHeight: theme.number('text-xs') * 1.4 }}>
      {bar().lengthMm + 'mm'}
    </OcText>
  </View>;
  return <ScaleBar testID={props.testID} insets={props.insets} style={props.style} pixelsPerMm={props.zoom * DIP_PER_MM} />;
}

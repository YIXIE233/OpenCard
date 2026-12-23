import { View } from 'nsh';
import type { ViewStyle } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcText } from '../../components/base/OcText';
import { resolveScaleBarForZoom } from '../../foundation/scaleBar';

// Viewport insets occupied by floating chrome; the bar hugs the free corner.
export interface OcStageScaleBarInsets {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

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
  const theme = useOcTheme();
  const bar = () => resolveScaleBarForZoom(props.zoom);
  const label = () => bar().lengthMm + 'mm';
  return (
    <View
      testID={props.testID}
      role="image"
      accessibilityLabel={label()}
      style={[{
        pointerEvents: 'none', position: 'absolute', zIndex: 2, width: bar().width,
        left: (props.insets?.left ?? 0) + theme.number('space-sm'),
        bottom: (props.insets?.bottom ?? 0) + theme.number('space-sm'),
        borderLeftWidth: hairline(), borderRightWidth: hairline(), borderBottomWidth: hairline(),
        borderColor: theme.color('fg-muted'), alignItems: 'center', userSelect: 'none',
      }, props.style]}
    >
      <OcText numeric size="xs" color={theme.color('fg-muted')} style={{ lineHeight: 1.4 }}>{label()}</OcText>
    </View>
  );
}

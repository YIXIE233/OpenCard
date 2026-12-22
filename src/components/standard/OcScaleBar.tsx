import { View } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcText } from '../base/OcText';
import { resolveScaleBar } from '../../foundation/scaleBar';

// Viewport insets occupied by floating chrome; the bar hugs the free corner.
export interface OcScaleBarInsets {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

export interface OcScaleBarProps extends OcViewProps {
  pixelsPerMm: number;
  insets?: OcScaleBarInsets;
}

export function OcScaleBar(props: OcScaleBarProps) {
  const theme = useOcTheme();
  const bar = () => resolveScaleBar(props.pixelsPerMm);
  const label = () => `${bar().lengthMm}mm`;
  return (
    <View
      testID={props.testID}
      ref={props.ref}
      role="image"
      accessibilityLabel={props.accessibilityLabel ?? label()}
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

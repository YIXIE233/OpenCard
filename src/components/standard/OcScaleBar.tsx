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
  const label = () => `${bar().lengthMm} mm`;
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
        height: 25, alignItems: 'center', userSelect: 'none',
      }, props.style]}
    >
      <View style={{ height: 19, justifyContent: 'center', paddingHorizontal: 5,
        borderRadius: theme.number('radius-pill'), backgroundColor: theme.color('bg-surface', 0.94) }}>
        <OcText numeric style={{ fontSize: 11, lineHeight: 14, numberOfLines: 1 }}>{label()}</OcText>
      </View>
      <View style={{ width: '100%', height: 6, borderLeftWidth: hairline(), borderRightWidth: hairline(),
        borderBottomWidth: hairline(), borderColor: theme.color('fg-default') }} />
    </View>
  );
}

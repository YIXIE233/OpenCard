import { View } from 'nsh';
import { OcText } from '../../components/base/OcText';
import { AppearanceShaderPreview } from '../../components/standard/AppearanceShaderPreview';
import { OcPhaseImage } from '../../components/standard/OcPhaseImage';
import { useOcTheme } from '../../theme/ThemeProvider';

function Seven() {
  const theme = useOcTheme();
  const ink = () => theme.color('accent');
  const corner = () => <>
    <OcText bold style={{ color: ink(), fontSize: 15, lineHeight: 13 }}>7</OcText>
    <OcText style={{ color: ink(), lineHeight: 10 }}>♣</OcText>
  </>;
  return <View testID="settings-preview-seven-clubs" style={{ width: 104, height: 145,
    borderRadius: 6, backgroundColor: theme.color('bg-surface'), borderWidth: 1,
    borderColor: theme.color('border-default'), boxShadow: theme.token('shadow-sm') }}>
    <View style={{ position: 'absolute', top: 9, left: 9 }}>{corner()}</View>
    {[[32, 34], [70, 34], [51, 53], [32, 72], [70, 72], [32, 110], [70, 110]].map(([x, y]) =>
      <View style={{ position: 'absolute', width: 18, height: 18, alignItems: 'center', justifyContent: 'center',
        left: x! - 9, top: y! - 9, transform: [{ rotate: y! > 72 ? '180deg' : '0deg' }] }}>
        <OcText style={{ color: ink(), fontSize: 18 }}>♣</OcText>
      </View>)}
    <View style={{ position: 'absolute', right: 9, bottom: 9, transform: [{ rotate: '180deg' }] }}>{corner()}</View>
  </View>;
}

export function AppearancePreview(props: { scrollTop: number }) {
  const theme = useOcTheme();
  const height = () => 360 - Math.min(240, Math.max(0, props.scrollTop)) / 2;
  const line = (width: number, opacity = 0.6) => <View style={{ width, height: 4, borderRadius: 2,
    backgroundColor: theme.color('fg-muted'), opacity }} />;
  const dot = () => <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: theme.color('fg-muted') }} />;
  const item = (width: number, active = false) => <View style={{ height: 22, flexDirection: 'row',
    alignItems: 'center', gap: 6, paddingHorizontal: 6, borderRadius: 6,
    backgroundColor: active ? theme.color('bg-selected') : 'transparent' }}>{dot()}{line(width, 0.75)}</View>;
  return <View testID="settings-mock-window" style={{ height: height(), alignItems: 'center', justifyContent: 'center',
    pointerEvents: 'none', backgroundColor: theme.color('bg-surface') }}>
    <View style={{ width: 640, height: 360, flexShrink: 0, overflow: 'hidden', borderWidth: 1,
      borderColor: theme.color('border-muted'), borderBottomLeftRadius: 10, borderBottomRightRadius: 10,
      backgroundColor: theme.color('bg-base'), boxShadow: theme.token('shadow-md'), transform: [{ scale: height() / 360 }] }}>
      <View style={{ height: 34, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 }}>
        <AppearanceShaderPreview progress={0.64} />
        {line(54)}<View style={{ flex: 1 }} />{dot()}{dot()}{dot()}
      </View>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <View style={{ width: '24%', padding: 8, gap: 6, borderRightWidth: 1, borderColor: theme.color('border-muted') }}>
          <View style={{ padding: 6 }}>{line(57, 0.4)}</View>
          {item(77)}{item(77, true)}{item(77)}{item(47)}{item(77)}
          <View style={{ flex: 1 }} />
          <View style={{ alignItems: 'center', padding: 4 }}><OcPhaseImage logo style={{ width: 36, height: 36 }} /></View>
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ height: 28, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8,
            backgroundColor: theme.color('bg-surface'), borderBottomWidth: 1, borderColor: theme.color('border-muted') }}>
            {line(48, 1)}<View style={{ flex: 1 }} />{dot()}{dot()}
          </View>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <View style={{ width: '22%', padding: 6, gap: 6, backgroundColor: theme.color('bg-glass') }}>
              <View style={{ padding: 6 }}>{line(40, 0.4)}</View>{item(52, true)}{item(46)}
            </View>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <AppearanceShaderPreview variant="dot-noise" progress={1} />
              <Seven />
            </View>
            <View style={{ width: '28%', padding: 6, gap: 6, backgroundColor: theme.color('bg-glass') }}>
              <View style={{ padding: 6 }}>{line(52, 0.4)}</View>
              {[0, 1, 2].map(i => <View style={{ gap: 4 }}>{line(47)}
                <View style={{ borderWidth: 1, borderColor: theme.color(i === 1 ? 'accent' : 'border-muted'),
                  height: 22, borderRadius: 6, backgroundColor: theme.color('bg-surface') }} />
              </View>)}
            </View>
          </View>
        </View>
      </View>
    </View>
  </View>;
}

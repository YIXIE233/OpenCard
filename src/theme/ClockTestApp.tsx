import { mount, signal, Text, View } from 'nsh';
import { ThemeProvider, useOcTheme } from './ThemeProvider';
import { animatedKeys } from './colors';
import type { OcTransitionSpeed } from '../foundation/theme';

function Probe() {
  const theme = useOcTheme();
  return <View>
    <Text testID="duration">{String(theme.duration(1200))}</Text>
    <View testID="veil" style={{ height: 2, backgroundColor: theme.veil() }} />
    {animatedKeys.map(key => <View testID={key} style={{ height: 2, backgroundColor: theme.color(key) }} />)}
  </View>;
}

function ClockTestApp() {
  const light = signal(false);
  const speed = signal<OcTransitionSpeed>('1x');
  const reduced = signal(false);
  return <ThemeProvider theme={light() ? 'light' : 'dark'} speed={speed()} reduceMotion={reduced()} backdrop>
    <View>
      <Text onPress={() => light.set(!light())}>toggle</Text>
      <Text onPress={() => reduced.set(true)}>reduce</Text>
      {(['0.5x', '1x', '2x', 'off'] as const).map(s => <Text onPress={() => speed.set(s)}>{s}</Text>)}
      <Probe />
    </View>
  </ThemeProvider>;
}
mount(ClockTestApp);

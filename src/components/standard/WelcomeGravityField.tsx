import { effect, lifecycle, shadersAvailable, signal, View } from 'nsh';
import type { ViewProps } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { createGravityField, seededRandom } from './gravity';
import type { GravityBlobData } from './gravity';
import { GravityShader } from './shaders/shaderSources';
export interface WelcomeGravityFieldProps {
  paused?: boolean;
  baseColor?: string;
  seed?: number;
  onError?: (event: { message: string }) => void;
  testID?: string;
  style?: ViewProps['style'];
}
export function WelcomeGravityField(props: WelcomeGravityFieldProps) {
  const theme = useOcTheme();
  const field = createGravityField(
    props.seed !== undefined ? seededRandom(props.seed) : Math.random,
  );
  const blobs = signal<GravityBlobData[]>(field.step(0));
  const failed = signal(false);
  const fallback = () => failed() || !shadersAvailable();
  const isPaused = () => !!props.paused || theme.reduced() || lifecycle() === 'background' || fallback();
  effect(() => {
    if (isPaused()) return;
    const duration = theme.duration(1000);
    let previous = performance.now();
    let frame = 0;
    const step = () => {
      const now = performance.now();
      blobs.set(field.step((now - previous) / duration));
      previous = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  });
  const style = (): ViewProps['style'] => [{
    position: 'absolute', top: 0, bottom: 0, right: 0, left: 0, pointerEvents: 'none',
  }, props.style];
  return <>{fallback()
    ? <View testID={props.testID} style={[style(), { backgroundColor: props.baseColor ?? theme.staticColor('bg-base') }]} />
    : <GravityShader testID={props.testID} paused={isPaused()}
        uniforms={{ blobs: blobs(), base: props.baseColor ?? theme.color('bg-base') }}
        onError={event => { failed.set(true); props.onError?.(event); }} style={style()} />}</>;
}

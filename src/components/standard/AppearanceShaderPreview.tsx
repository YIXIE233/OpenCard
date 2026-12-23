import { createAnimatedValue, Easing, effect, lifecycle, shadersAvailable, signal, View } from 'nsh';
import type { ViewProps } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { DotNoiseShader, WaterfallShader } from './shaders/shaderSources';
export type AppearanceShaderVariant = 'waterfall' | 'dot-noise';
export interface AppearanceShaderPreviewProps {
  progress?: number;
  variant?: AppearanceShaderVariant;
  paused?: boolean;
  base?: string;
  surface?: string;
  accent?: string;
  ink?: string;
  onError?: (event: { message: string }) => void;
  onReady?: () => void;
  testID?: string;
  style?: ViewProps['style'];
}
export function AppearanceShaderPreview(props: AppearanceShaderPreviewProps) {
  const theme = useOcTheme();
  const progress = () => Math.min(1, Math.max(0, props.progress ?? 1));
  const variant = () => props.variant ?? 'waterfall';
  const isPaused = () => !!props.paused || theme.reduced() || progress() <= 0 || lifecycle() === 'background';
  const failed = signal(false);
  const onError = (e: { message: string }) => { failed.set(true); props.onError?.(e); };
  const position = createAnimatedValue(progress());
  effect(() => {
    const target = progress();
    if (theme.reduced()) position.set(target);
    else void position.timing(target, { duration: 180, easing: Easing.linear });
  });
  const base = () => props.base ?? theme.color('bg-base');
  const style = (): ViewProps['style'] => [{
    position: 'absolute', top: 0, bottom: 0, right: 0, left: 0, pointerEvents: 'none',
    opacity: progress() > 0 ? 1 : 0,
    transitionProperty: 'opacity', transitionDuration: theme.reduced() ? 0 : 120, transitionTimingFunction: 'ease',
  }, props.style];
  return <>{failed() || !shadersAvailable()
    ? <View testID={props.testID} style={[style(), { backgroundColor: base() }]} />
    : variant() === 'dot-noise'
    ? <DotNoiseShader testID={props.testID} paused={isPaused()}
        uniforms={{ base: base(), ink: props.ink ?? theme.color('border-default'), rate: 1 }}
        onError={onError} onReady={props.onReady} style={style()} />
    : <WaterfallShader testID={props.testID} paused={isPaused()}
        uniforms={{
          base: base(),
          surface: props.surface ?? theme.color('bg-surface'),
          accent: props.accent ?? theme.color('accent'),
          progress: position,
          rate: 1,
        }}
        onError={onError} onReady={props.onReady} style={style()} />}</>;
}

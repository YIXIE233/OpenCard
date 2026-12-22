import { lifecycle, shadersAvailable, View } from 'nsh';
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
  const rate = () => 1000 / (theme.duration(1000) || 1000);
  const base = () => props.base ?? theme.color('bg-base');
  const style = (): ViewProps['style'] => [{
    position: 'absolute', top: 0, bottom: 0, right: 0, left: 0, pointerEvents: 'none',
    backgroundColor: base(), opacity: variant() === 'dot-noise' && progress() <= 0 ? 0 : 1,
  }, props.style];
  if (!shadersAvailable()) {
    return <View testID={props.testID} style={style()} />;
  }
  return <>{variant() === 'dot-noise'
    ? <DotNoiseShader testID={props.testID} paused={isPaused()}
        uniforms={{ base: base(), ink: props.ink ?? theme.color('border-default'), rate: rate() }}
        onError={props.onError} onReady={props.onReady} style={style()} />
    : <WaterfallShader testID={props.testID} paused={isPaused()}
        uniforms={{
          base: base(),
          surface: props.surface ?? theme.color('bg-surface'),
          accent: props.accent ?? theme.color('accent'),
          progress: progress(),
          rate: rate(),
        }}
        onError={props.onError} onReady={props.onReady} style={style()} />}</>;
}

import { mount, Shader, ShaderEffect, signal, Text, View } from 'nsh';
import { glassShader } from '../base/OcGlassSurface';
import { useOcTheme } from '../../theme/ThemeProvider';
import { checkerShader } from './AlphaChecker';
import { phaseShader } from './OcPhaseImage';
import { buildPhasePalette, packPhasePalette } from './phaseImage';
import { createGravityField, seededRandom } from './gravity';
import { DotNoiseShader, GravityShader, WaterfallShader } from './shaders/shaderSources';
import { packHoles } from './tutorialShield';
import { tutorialMaskShader } from './OcTutorial';

function ShaderTestApp() {
  const theme = useOcTheme();
  const error = signal('');
  const onError = ({ message }: { message: string }) => error.set(message);
  const base = theme.staticColor('bg-base');
  const surface = theme.staticColor('bg-surface');
  const accent = theme.staticColor('accent');
  const ink = theme.staticColor('fg-default');
  const props = { paused: true, onError, style: { width: 72, height: 32 } };
  const lut = packPhasePalette(buildPhasePalette(accent, theme.staticColor('accent-neighbor'))!);
  const blobs = createGravityField(seededRandom(13)).step(0);
  const holes = packHoles([{ left: 8, top: 8, right: 32, bottom: 18 }]);
  return <View>
    <GravityShader testID="gravity" uniforms={{ blobs, base }} {...props} />
    <WaterfallShader testID="waterfall" uniforms={{ base, accent, surface, progress: 1, rate: 1 }} {...props} />
    <DotNoiseShader testID="dots" uniforms={{ base, ink, rate: 1 }} {...props} />
    <Shader testID="alpha" source={checkerShader} uniforms={{ ink, shade: surface, tile: 8, ramp: 1 }} {...props} />
    <Shader testID="mask" source={tutorialMaskShader} uniforms={{ holes, count: 1, shade: surface }} {...props} />
    <ShaderEffect testID="glass" style={props.style} source={glassShader} maxSampleOffset={12}
      uniforms={{ sigma: 4, saturation: 1.2, radius: 6, tint: surface }}><View /></ShaderEffect>
    <ShaderEffect testID="phase" style={props.style} source={phaseShader} paused
      uniforms={{ lut, ratio: 1, fit: 1, speed: 1, span: 1, light: 0 }}><View /></ShaderEffect>
    {error() ? <Text testID="shader-error">{error()}</Text> : null}
  </View>;
}
mount(ShaderTestApp);

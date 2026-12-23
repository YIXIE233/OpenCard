import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { OcButton } from '../base/OcButton';
import { FontDiffView } from './FontDiffView';
import { fontPhysicalKey } from './FontSpecimenModel';
import type { FontSpecimenPort } from './FontSpecimenPort';

function FontDiffTestApp() {
  const calls = signal(0);
  const samples = signal<Record<string, string>>({});
  const sizes = signal<Record<string, number>>({});
  const size = signal(12);
  const sample = signal<string | undefined>(undefined);
  let counter = 0;
  const face = (byteDigest: string) => ({ byteDigest, scopeId: 'project', faceIndex: 0, axes: [] });
  const specimen: FontSpecimenPort = {
    renderSpecimen: async request => {
      const key = fontPhysicalKey(request.identity);
      await Promise.resolve();
      samples.set({ ...samples(), [request.identity.byteDigest]: request.sample });
      sizes.set({ ...sizes(), [request.identity.byteDigest]: request.baseSizePx });
      calls.set(++counter);
      return { src: 'fake://' + key, width: 960, height: 840, familyName: 'Brand', physicalKey: key };
    },
    inspectFace: async () => ({
      familyName: 'Brand', weightClass: 700, axes: [{ tag: 'wght', min: 100, max: 900, defaultValue: 400, value: 700 }],
    }),
  };
  return <ThemeProvider reduceMotion>
    <View style={{ flex: 1, padding: 16 }}>
      <FontDiffView baseSizePx={size() * 4} sample={sample()} before={{ label: 'Before', identity: face('aaaaaaaa') }}
        after={{ label: 'After', identity: face('bbbbbbbb') }} ports={{ specimen }} />
      <OcButton label="Change sample prop" onPress={() => sample.set('SharedSampleXYZ')} />
      <OcButton label="Change app font size" onPress={() => size.set(16)} />
      <OcButton label="Reset app font size" onPress={() => size.set(12)} />
      <OcText testID="calls">{'calls:' + calls()}</OcText>
      <OcText testID="requests">{JSON.stringify({ samples: samples(), sizes: sizes() })}</OcText>
    </View>
  </ThemeProvider>;
}
mount(FontDiffTestApp);

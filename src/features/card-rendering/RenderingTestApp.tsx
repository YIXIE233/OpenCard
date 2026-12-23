import { mount, signal, Text, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcCardStage } from './OcCardStage';
import { OcRichTextEditor } from './OcRichTextEditor';

function RenderingTestApp() {
  const source = signal('base'), face = signal<'front' | 'back'>('front');
  const workspace = signal(false);
  return <ThemeProvider>
    <View style={{ flex: 1, flexDirection: 'row' }}>
      <View style={{ width: 390 }}>
        <OcCardStage projectRoot="" documentPath="assets/resources/templates/tutorial/content/四色数字牌.ocdocument" face={face} />
      </View>
      <View style={{ flex: 1 }}>
        <View testID="test-flip" onPress={() => face.set(face() === 'front' ? 'back' : 'front')}>
          <Text>{face()}</Text>
        </View>
        <View testID="edit-block" onPress={() => workspace.set(true)}><Text>Edit block</Text></View>
        {workspace()
          ? <OcRichTextEditor source="0" fontSizeMm={34} widthMm={63} heightMm={44} fontWeight="bold"
              onSave={value => { source.set(value); workspace.set(false); }} onCancel={() => workspace.set(false)} />
          : <OcRichTextEditor source="base" onChange={text => source.set(text)} />}
        <Text testID="edited-source">{source()}</Text>
      </View>
    </View>
  </ThemeProvider>;
}

mount(RenderingTestApp);

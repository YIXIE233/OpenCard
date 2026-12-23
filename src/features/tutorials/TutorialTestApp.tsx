import { mount, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { TutorialHost } from './TutorialHost';
import { createTutorialStore } from './tutorialStore';

function TutorialTestApp() {
  const seen = signal('');
  const done = signal('');
  const store = createTutorialStore({
    definitions: {
      demo: {
        title: 'tutorial.workbench.title',
        blockInteraction: true,
        steps: [
          { id: 'one', targets: [], manual: true,
            message: { title: 'tutorial.overview.welcome.title', desc: 'tutorial.overview.welcome.description' } },
          { id: 'two', targets: [], manual: true,
            message: { title: 'tutorial.overview.interaction.title', desc: 'tutorial.overview.interaction.description' } },
        ],
      },
    },
    onSeen: id => seen.set(id),
    onCompleted: id => done.set(id),
  });
  return <ThemeProvider reduceMotion>
    <View style={{ padding: 16, gap: 12 }}>
      <OcButton testID="start-tour" label="Start tour" onPress={() => store.start('demo')} />
      <OcText testID="seen">{seen()}</OcText>
      <OcText testID="done">{done()}</OcText>
      <TutorialHost store={store} viewportSize={{ width: 800, height: 640 }} />
    </View>
  </ThemeProvider>;
}
mount(TutorialTestApp);

import { cleanup, mount, signal, View } from 'nsh';
import { overlayScope } from '../../foundation/overlayScope';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { OcScaleBar } from './OcScaleBar';
import { OcSelect } from './OcSelect';
import { OcSlider } from './OcSlider';
import { OcTutorial } from './OcTutorial';
import { createOcTutorialStore } from './tutorial';

function ControlsTestApp() {
  const choice = signal('a');
  const level = signal(5);
  const blocked = signal(false);
  const options = [
    { label: 'Alpha', value: 'a' }, { label: 'Disabled', value: 'b', disabled: true }, { label: 'Gamma', value: 'c' },
  ];
  const steps = [{ id: 'first', targets: [], manual: true }];
  const tour = createOcTutorialStore({
    locked: { title: 'tutorial.workbench.title', steps, blockInteraction: true },
    free: { title: 'tutorial.workbench.title', steps },
  });
  cleanup(overlayScope.subscribe(() => queueMicrotask(() => blocked.set(overlayScope.blockShortcuts))));
  return <ThemeProvider reduceMotion>
    <View style={{ padding: 16, gap: 12, flex: 1 }}>
      <OcSelect options={options} modelValue={choice()} onCommit={choice.set} fullWidth />
      <OcSlider accessibilityLabel="Level" min={0} max={10} value={level()} onCommit={level.set} />
      <OcText testID="state">{choice() + ':' + level()}</OcText>
      <OcScaleBar testID="scale" pixelsPerMm={2} />
      <OcButton testID="locked" label="Start locked" onPress={() => tour.start('locked')} />
      <OcButton testID="free" label="Start free" onPress={() => tour.start('free')} />
      <OcText testID="shortcuts">{blocked() ? 'blocked' : 'enabled'}</OcText>
      <OcTutorial session={tour.session} onExit={tour.exit} viewportSize={{ width: 800, height: 640 }} />
    </View>
  </ThemeProvider>;
}
mount(ControlsTestApp);

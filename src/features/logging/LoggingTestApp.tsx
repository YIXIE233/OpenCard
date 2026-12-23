import { mount, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { reportAppError } from './appErrorReport';
import { AppOutputBuffer, publishAppOutput } from './appOutput';
import { LogViewer } from './LogViewer';

function LoggingTestApp() {
  const buffer = new AppOutputBuffer();
  const copied = signal('');
  const add = () => {
    publishAppOutput({ severity: 'info', message: 'shared info' });
    buffer.publish({ severity: 'error', message: 'buffer error', detail: 'detail text' });
    buffer.publish({ severity: 'warning', message: 'buffer warning' });
  };
  return <ThemeProvider reduceMotion>
    <View style={{ padding: 16, gap: 12, width: 640 }}>
      <OcButton testID="add" label="Add entries" onPress={add} />
      <OcButton testID="report" label="Report error"
        onPress={() => reportAppError('OC-E1002', 'clip failed')} />
      <OcText testID="copied">{copied()}</OcText>
      <LogViewer buffer={buffer} onCopyEntry={(_e, text) => copied.set(text)} />
    </View>
  </ThemeProvider>;
}
mount(LoggingTestApp);

/**
 * Headless harness for the .ocstate studio (tests only, not exported).
 *
 * Holds the fixture document in a signal and implements OcstateStudioPorts
 * with the pure intent reducer, so UI tests exercise the same structured
 * intents the native shell will receive in production.
 */
import { computed, mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { setLocale } from '../../foundation/i18n';
import { OcText } from '../../components/base/OcText';
import { OcstateEditor } from './OcstateEditor';
import { applyOcstateIntent } from './ocstateIntents';
import { buildOcstateProjection } from './ocstateScene';
import type { OcstateDocument, OcstateStudioPorts } from './ocstateTypes';
import { ocstateFixture } from './ocstateFixture';

setLocale('en-US');


function OcstateTestApp() {
  const documentState = signal<OcstateDocument>(ocstateFixture());
  const rev = signal(0);
  const selected = signal<string | null>(null);
  const lastIntent = signal('');

  const projection = computed(() => buildOcstateProjection(documentState(), {
    rev: String(rev()),
    fileName: 'fixture.ocstate',
  }));

  const ports: OcstateStudioPorts = {
    dispatch: (intent) => {
      lastIntent.set(JSON.stringify(intent));
      if (intent.type === 'select-entity') {
        return { status: 'committed', rev: String(rev()) };
      }
      const result = applyOcstateIntent(documentState(), intent);
      if (!result.ok) {
        return { status: 'rejected', code: result.code, message: result.message };
      }
      documentState.set(result.document);
      rev.set(rev() + 1);
      return { status: 'committed', rev: String(rev()) };
    },
  };

  return (
    <ThemeProvider>
      <View style={{ flex: 1, flexDirection: 'column' }}>
        <OcstateEditor
          projection={projection()}
          ports={ports}
          selectedEntityId={selected()}
          onSelectionChange={(id) => selected.set(id)}
        />
        <OcText testID="ocstate-doc" mono truncate>{JSON.stringify(documentState())}</OcText>
        <OcText testID="ocstate-last-intent" mono>{lastIntent()}</OcText>
        <OcText testID="ocstate-selected">{selected() ?? ''}</OcText>
      </View>
    </ThemeProvider>
  );
}

mount(OcstateTestApp);

import { mount, Scroll, signal, View } from 'nsh';
import { setLocale } from '../../foundation/i18n';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { CardProperties } from './CardProperties';
import { getBlockDefaults, getFieldDefinitions } from './fieldDefinitions';
import type {
  CardFieldProjection,
  CardPropertyIntent,
  RichTextSlotProps,
} from './types';

const PICKED_KEYS = ['width', 'content', 'transformAnchor', 'direction'];

function pickedDefinitions() {
  const all = [
    ...getFieldDefinitions('text-block'),
    ...getFieldDefinitions('flow-container-block'),
  ];
  const byKey = new Map(all.map((d) => [d.key, d]));
  return PICKED_KEYS.map((key) => byKey.get(key)).filter((d) => d !== undefined);
}

function TestRichSlot(props: RichTextSlotProps) {
  return (
    <View>
      <OcText>slot-open</OcText>
      <OcButton label="Slot Save" onPress={() => props.onSave('Saved text')} />
      <OcButton label="Slot Cancel" onPress={() => props.onCancel()} />
    </View>
  );
}

function TestApp() {
  setLocale('en-US');
  const inherited = getBlockDefaults('flow-container-block');
  const record = signal<Record<string, unknown>>({
    width: '40%',
    content: 'Hello {{name}}',
    transformAnchor: 'cc',
    direction: 'lr',
  });
  const effective = (key: string): unknown => {
    const rec = record();
    return key in rec ? rec[key] : inherited[key];
  };
  const fields = (): CardFieldProjection[] => pickedDefinitions().map((definition) => {
    const key = definition.key;
    const rec = record();
    const own = key in rec;
    const value = effective(key);
    const isOverridden = own;
    return {
      definition,
      value,
      triState: own ? 'present' : 'absent',
      origin: isOverridden ? 'overridden' : 'inherited',
      readAt: {
        readOrigin: isOverridden ? 'block-1' : 'inherited',
        writeTarget: 'block-1',
        resourceScope: 'data',
      },
    };
  });
  const source = signal('');
  const onIntent = (intent: CardPropertyIntent) => {
    if (intent.type === 'jump-to-source') source.set(intent.fieldKey + ':' + intent.readAt.readOrigin);
    if (intent.type === 'set-value') {
      record.set({ ...record(), [intent.fieldKey]: intent.value });
    }
    if (intent.type === 'reset-value') {
      const next = { ...record() };
      delete next[intent.fieldKey];
      record.set(next);
    }
  };
  const widthOrigin = () => fields().find((f) => f.definition.key === 'width')?.origin ?? '';
  const states = () =>
    'anchor: ' + String(effective('transformAnchor'))
    + ' / flow: ' + String(effective('direction'))
    + ' / width: ' + String(effective('width'))
    + ' / widthOrigin: ' + widthOrigin()
    + ' / content: ' + String(effective('content'));
  return (
    <ThemeProvider>
      <Scroll style={{ flex: 1 }}>
        <View style={{ padding: 16, gap: 12 }}>
          <OcText testID="states">{states()}</OcText>
          <OcText testID="source-result">{source()}</OcText>
          <CardProperties
            title="Properties"
            recordKey="block-1"
            recordType="text-block"
            fields={fields()}
            richTextSlot={TestRichSlot}
            bindingCandidates={[
              { label: 'name', insert: 'name', detail: 'dictionary' },
              { label: 'title', insert: 'title', detail: 'dictionary' },
            ]}
            onIntent={onIntent}
          />
        </View>
      </Scroll>
    </ThemeProvider>
  );
}

mount(TestApp);

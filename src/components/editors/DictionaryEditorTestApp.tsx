import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { DictionaryEditor } from './DictionaryEditor';
import { buildDictionaryProjection } from './DictionaryModel';
import type {
  DictionaryIntent, DictionarySource, DictionaryWorkbookPreview,
} from './DictionaryModel';

const clone = (s: DictionarySource): DictionarySource => (
  JSON.parse(JSON.stringify(s)) as DictionarySource
);

export function DictionaryEditorTestApp() {
  const source = signal<DictionarySource>({
    active: 'fr',
    base: { greeting: 'Hello', farewell: 'Bye' },
    languages: { fr: { greeting: 'Bonjour' }, de: {} },
  });
  const rev = signal(0);
  const preview = signal<DictionaryWorkbookPreview | null>(null);
  const lastIntent = signal('');
  const mutate = (fn: (s: DictionarySource) => void) => {
    const next = clone(source());
    fn(next);
    resync(next);
  };
  const resync = (next: DictionarySource) => {
    source.set(next);
    rev.set(rev() + 1);
  };
  const applyIntent = (intent: DictionaryIntent) => {
    lastIntent.set(JSON.stringify(intent));
    switch (intent.type) {
      case 'set-cell': mutate((s) => {
        s.base = s.base ?? {};
        s.languages = s.languages ?? {};
        if (intent.columnKey === '$base') s.base[intent.recordKey] = intent.value;
        else {
          s.languages[intent.columnKey] = s.languages[intent.columnKey] ?? {};
          s.languages[intent.columnKey]![intent.recordKey] = intent.value;
        }
      }); break;
      case 'clear-override': mutate((s) => {
        const lang = s.languages?.[intent.language];
        if (lang) delete lang[intent.recordKey];
      }); break;
      case 'set-active-language': mutate((s) => {
        if (intent.language === null) delete s.active;
        else s.active = intent.language;
      }); break;
      case 'add-record': mutate((s) => {
        s.base = s.base ?? {};
        s.base[intent.recordKey] = '';
      }); break;
      case 'add-language': mutate((s) => {
        s.languages = s.languages ?? {};
        s.languages[intent.language] = {};
      }); break;
      case 'delete-record': mutate((s) => {
        if (s.base) delete s.base[intent.recordKey];
        for (const lang of Object.values(s.languages ?? {})) delete lang[intent.recordKey];
      }); break;
      case 'delete-language': mutate((s) => {
        if (s.languages) delete s.languages[intent.language];
        if (s.active === intent.language) delete s.active;
      }); break;
      case 'request-workbook-import': preview.set({
        importId: 'wb1', addedRecords: ['new1'], addedLanguages: [], updatedCells: 3,
      }); break;
      case 'apply-workbook-import':
      case 'cancel-workbook-import': preview.set(null); break;
      case 'export-workbook': break;
    }
  };
  return (
    <ThemeProvider>
      <View style={{ flex: 1, minHeight: 0 }}>
        <DictionaryEditor
          projection={buildDictionaryProjection(source(), 'r' + rev())}
          workbookPreview={preview()}
          onIntent={applyIntent}
        />
        <OcText testID="last-intent">{lastIntent()}</OcText>
      </View>
    </ThemeProvider>
  );
}
mount(DictionaryEditorTestApp);

import { linkedSignal, signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { ProjectRegistryRepairEditor } from './ProjectRegistryRepairEditor';
import type { CodeEditorSlot } from './MonacoEditor';
import type { OcViewProps } from '../base/control';
import { ProjectFontCompositionDialog } from './ProjectFontCompositionDialog';
import { ProjectFontRegistrationDialog } from './ProjectFontRegistrationDialog';
import type { ProjectFontRegistrationDialogProps } from './ProjectFontRegistrationDialog';
import { ProjectFontRegistryEditor } from './ProjectFontRegistryEditor';
import type { RegistrySpecimenPort } from './ProjectFontRegistryEditor';
import type { ProjectFontLoadErrorRow } from './ProjectFontRegistryWorkbench';
import type {
  ProjectFontCompositionRequest,
  ProjectFontFamilyRegistrationRequest,
  ProjectFontRegistryDocument,
  ProjectFontRegistryIntent,
  ProjectFontSelection,
  ProjectFontSystemFamilySource,
} from './ProjectFontRegistryModel';

export interface ProjectFontRegistryFileEditorProps extends OcViewProps {
  document: ProjectFontRegistryDocument | null;
  preview?: RegistrySpecimenPort;
  rawText?: string;
  error?: string;
  loadErrors?: readonly ProjectFontLoadErrorRow[];
  busy?: boolean;
  systemFamilies?: readonly ProjectFontSystemFamilySource[];
  loadSystemFamilies?: ProjectFontRegistrationDialogProps['loadSystemFamilies'];
  renderSpecimen?: (selection: ProjectFontSelection | null, sample: string, size: number) => JSX.Element;
  codeEditor?: CodeEditorSlot;
  renderInspector?: (selection: ProjectFontSelection | null) => JSX.Element;
  renderRepair?: (rawText: string) => JSX.Element;
  onPickSlot?: ProjectFontRegistrationDialogProps['onPickSlot'];
  onPickFiles?: ProjectFontRegistrationDialogProps['onPickFiles'];
  onSubmitRegistration?: (request: ProjectFontFamilyRegistrationRequest) => void | Promise<void>;
  onSubmitComposition?: (request: ProjectFontCompositionRequest) => void;
  onRemoveFamily?: (key: string) => void;
  onRemoveComposition?: (key: string) => void;
  onSaveRepair?: (rawText: string) => void;
  onIntent?: (intent: ProjectFontRegistryIntent) => void;
}
export function ProjectFontRegistryFileEditor(props: ProjectFontRegistryFileEditorProps) {
  const registrationOpen = signal(false);
  const registrationKey = signal<string | undefined>(undefined);
  const registering = signal(false);
  const importError = signal('');
  const busy = () => !!props.busy || registering();
  const compositionOpen = signal(false);
  const compositionKey = signal<string | undefined>(undefined);
  const repairText = linkedSignal(() => props.rawText ?? '');
  const emit = (intent: ProjectFontRegistryIntent) => props.onIntent?.(intent);
  const takenKeys = () => [
    ...(props.document?.families ?? []).map(item => item.key),
    ...(props.document?.compositions ?? []).map(item => item.key),
  ];
  const openRegistration = (key?: string) => {
    if (busy()) return;
    importError.set('');
    registrationKey.set(key); registrationOpen.set(true);
  };
  const openComposition = (key?: string) => {
    compositionKey.set(key); compositionOpen.set(true);
  };
  const submitRegistration = async (request: ProjectFontFamilyRegistrationRequest) => {
    if (busy() || !request.families.length) return;
    registering.set(true);
    importError.set('');
    try {
      await props.onSubmitRegistration?.(request);
      registrationOpen.set(false);
      emit({ type: 'submit-registration', request });
    } catch (error) {
      importError.set(error instanceof Error ? error.message : String(error));
    } finally {
      registering.set(false);
    }
  };
  const submitComposition = (request: ProjectFontCompositionRequest) => {
    compositionOpen.set(false);
    props.onSubmitComposition?.(request);
    emit({ type: 'submit-composition', request });
  };
  const saveRepair = () => {
    props.onSaveRepair?.(repairText());
    emit({ type: 'save-repair', rawText: repairText() });
  };
  const repair = () => props.renderRepair?.(repairText()) ?? (
    <ProjectRegistryRepairEditor heading="Invalid font registry" saveLabel="Save repair"
      description={props.error || 'Repair the registry source, then save.'}
      value={repairText()} codeEditor={props.codeEditor} disabled={props.busy}
      onChange={repairText.set} onSave={saveRepair} />
  );
  return (
    <View testID={props.testID} style={[{ flex: 1, minHeight: 0 }, props.style]}>
      {props.document ? <ProjectFontRegistryEditor
        document={props.document}
        preview={props.preview}
        error={props.error}
        loadErrors={props.loadErrors}
        busy={busy()}
        renderSpecimen={props.renderSpecimen}
        renderInspector={props.renderInspector}
        onRegisterFamily={() => openRegistration()}
        onConfigureFamily={key => openRegistration(key)}
        onRemoveFamily={key => { props.onRemoveFamily?.(key); }}
        onAddComposition={() => openComposition()}
        onConfigureComposition={key => openComposition(key)}
        onRemoveComposition={key => { props.onRemoveComposition?.(key); }}
        onIntent={emit}
      /> : repair()}
      <ProjectFontRegistrationDialog
        open={!!props.document && registrationOpen()}
        families={props.document?.families ?? []}
        takenKeys={takenKeys()}
        originalKey={registrationKey()}
        busy={busy()}
        error={importError() || props.error}
        systemFamilies={props.systemFamilies}
        loadSystemFamilies={props.loadSystemFamilies}
        onPickSlot={props.onPickSlot}
        onPickFiles={props.onPickFiles}
        onClose={() => { if (!busy()) registrationOpen.set(false); }}
        onSubmit={submitRegistration}
      />
      <ProjectFontCompositionDialog
        open={!!props.document && compositionOpen()}
        families={props.document?.families ?? []}
        compositions={props.document?.compositions ?? []}
        originalKey={compositionKey()}
        onClose={() => compositionOpen.set(false)}
        onSubmit={submitComposition}
      />
    </View>
  );
}

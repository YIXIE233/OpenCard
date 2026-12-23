import { computed, linkedSignal, signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { ProjectRegistryRepairEditor } from './ProjectRegistryRepairEditor';
import type { CodeEditorSlot } from './MonacoEditor';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { ProjectCustomBlockCollectionSettingsDialog } from './ProjectCustomBlockCollectionSettingsDialog';
import type { ProjectCustomBlockCollectionSettingsDialogProps } from './ProjectCustomBlockCollectionSettingsDialog';
import { registryPicker } from './RegistryPicker';
import type { PickerResult } from './RegistryPicker';
import { ProjectCustomBlockRegistryWorkbench } from './ProjectCustomBlockRegistryWorkbench';
import { findCollectionIssues } from './ProjectCustomBlockModel';
import type {
  CustomBlockCollectionSettingsRequest,
  CustomBlockRegistryDocument,
  CustomBlockSelection,
  ProjectCustomBlockIntent,
} from './ProjectCustomBlockModel';

export interface ProjectCustomBlockRegistryFileEditorProps extends OcViewProps {
  document: CustomBlockRegistryDocument | null;
  rawText?: string;
  error?: string;
  busy?: boolean;
  renderPreview?: (selection: CustomBlockSelection | null) => JSX.Element;
  renderInspector?: (selection: CustomBlockSelection | null) => JSX.Element;
  renderRepair?: (rawText: string) => JSX.Element;
  codeEditor?: CodeEditorSlot;
  onPickBlockFiles?: (collectionKey: string) => PickerResult<readonly string[]>;
  onImportBlocks?: (collectionKey: string, paths: readonly string[]) => void;
  onPickCollectionFiles?: ProjectCustomBlockCollectionSettingsDialogProps['onPickFiles'];
  onPickCollectionFolder?: ProjectCustomBlockCollectionSettingsDialogProps['onPickFolder'];
  onSubmitCollectionSettings?: (request: CustomBlockCollectionSettingsRequest) => void;
  onRemoveCollection?: (key: string) => void;
  onRemoveBlock?: (collectionKey: string, blockKey: string) => void;
  onSaveRepair?: (rawText: string) => void;
  onIntent?: (intent: ProjectCustomBlockIntent) => void;
}
export function ProjectCustomBlockRegistryFileEditor(
  props: ProjectCustomBlockRegistryFileEditorProps) {
  const theme = useOcTheme();
  const picker = registryPicker(() => props.busy);
  const settingsKey = signal<string | null>(null);
  const repairText = linkedSignal(() => props.rawText ?? '');
  const emit = (intent: ProjectCustomBlockIntent) => props.onIntent?.(intent);
  const saveRepair = () => {
    props.onSaveRepair?.(repairText());
    emit({ type: 'save-repair', rawText: repairText() });
  };
  const repair = () => props.renderRepair?.(repairText()) ?? (
    <ProjectRegistryRepairEditor heading="Invalid custom block registry" saveLabel="Save repair"
      description={props.error || 'Repair the registry source, then save.'}
      value={repairText()} codeEditor={props.codeEditor} disabled={props.busy}
      onChange={repairText.set} onSave={saveRepair} />
  );
  const settingsCollection = () => (props.document?.collections ?? [])
    .find(item => item.key === settingsKey()) ?? null;
  const issues = computed(() => props.document ? findCollectionIssues(props.document) : []);
  const submitSettings = (request: CustomBlockCollectionSettingsRequest) => {
    settingsKey.set(null);
    props.onSubmitCollectionSettings?.(request);
    emit({ type: 'submit-collection-settings', request });
  };
  return (
    <View testID={props.testID} style={[{ flex: 1, minHeight: 0 }, props.style]}>
      {issues().length ? (
        <View style={{ paddingHorizontal: theme.number('space-md'),
          paddingTop: theme.number('space-sm'), gap: theme.number('space-2xs') }}>
          {issues().map(issue => (
            <OcText size="sm" tone="danger">
              {issue.locationText + ': ' + issue.description}
            </OcText>
          ))}
        </View>
      ) : null}
      {props.document ? <ProjectCustomBlockRegistryWorkbench
        document={props.document}
        error={props.error || picker.error()}
        busy={picker.busy()}
        renderPreview={props.renderPreview}
        renderInspector={props.renderInspector}
        onAddCollection={() => settingsKey.set('')}
        onConfigureCollection={key => settingsKey.set(key)}
        onRemoveCollection={key => props.onRemoveCollection?.(key)}
        onAddBlock={key => {
          void picker.run<readonly string[]>(() => props.onPickBlockFiles?.(key), paths => {
            if (paths.length) props.onImportBlocks?.(key, paths);
          });
        }}
        onRemoveBlock={(c, b) => props.onRemoveBlock?.(c, b)}
        onIntent={emit}
      /> : repair()}
      <ProjectCustomBlockCollectionSettingsDialog
        open={!!props.document && settingsKey() !== null}
        name={settingsCollection()?.name ?? ''}
        collectionKey={settingsCollection()?.key ?? ''}
        isCreating={settingsKey() === ''}
        existingKeys={(props.document?.collections ?? []).map(item => item.key)}
        busy={props.busy}
        error={props.error}
        onPickFiles={props.onPickCollectionFiles}
        onPickFolder={props.onPickCollectionFolder}
        onClose={() => settingsKey.set(null)}
        onSubmit={submitSettings}
      />
    </View>
  );
}

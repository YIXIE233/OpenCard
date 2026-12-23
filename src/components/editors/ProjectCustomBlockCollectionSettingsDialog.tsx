import { registryPicker } from './RegistryPicker';
import type { PickerResult } from './RegistryPicker';
import { signal, View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { OcDialog } from '../standard/OcDialog';
import {
  blockKeyFromSource,
  createAvailableCustomBlockKey,
  validateCollectionSettings,
} from './ProjectCustomBlockModel';
import type { CustomBlockCollectionSettingsRequest } from './ProjectCustomBlockModel';

export type { CustomBlockCollectionSettingsRequest };
export interface ProjectCustomBlockFolderPick {
  paths: readonly string[];
  folderName: string;
}
export interface ProjectCustomBlockCollectionSettingsDialogProps {
  open: boolean;
  name?: string;
  collectionKey?: string;
  isCreating?: boolean;
  existingKeys?: readonly string[];
  busy?: boolean;
  error?: string;
  onPickFiles?: () => PickerResult<readonly string[]>;
  onPickFolder?: () => PickerResult<ProjectCustomBlockFolderPick>;
  onClose?: () => void;
  onSubmit?: (request: CustomBlockCollectionSettingsRequest) => void;
}
function nameFromPath(path: string): string {
  const file = path.replace(/\\/g, '/').split('/').pop() ?? path;
  return file.replace(/\.ocblock$/i, '');
}
export function ProjectCustomBlockCollectionSettingsDialog(
  props: ProjectCustomBlockCollectionSettingsDialogProps) {
  return <>{props.open ? <CollectionForm {...props} /> : null}</>;
}

function CollectionForm(props: ProjectCustomBlockCollectionSettingsDialogProps) {
  const theme = useOcTheme();
  const picker = registryPicker(() => props.busy);
  const draftName = signal(props.name ?? '');
  const draftKey = signal(props.collectionKey ?? '');
  const sources = signal<readonly string[]>([]);
  const sourceDecided = signal(false);
  const sourceError = signal('');
  const choosingSource = () => !!props.isCreating && !sourceDecided();
  const existingKeys = () => props.existingKeys ?? [];
  const validation = () => validateCollectionSettings(
    { name: draftName(), key: draftKey() }, existingKeys(), props.collectionKey);
  const valid = () => !validation();
  const applySources = (paths: readonly string[], suggestedName: string, folder: boolean) => {
    if (!paths.length) {
      sourceError.set(folder ? 'No custom blocks in folder' : '');
      return;
    }
    sourceError.set('');
    sources.set(paths);
    sourceDecided.set(true);
    if (!draftName()) draftName.set(suggestedName);
    if (!draftKey()) {
      draftKey.set(createAvailableCustomBlockKey(
        suggestedName || blockKeyFromSource(paths[0]), existingKeys(), 'blocks'));
    }
  };
  const pickFiles = () => {
    void picker.run<readonly string[]>(() => props.onPickFiles?.(), paths => {
      applySources(paths, paths[0] ? nameFromPath(paths[0]) : '', false);
    });
  };
  const pickFolder = () => {
    void picker.run<ProjectCustomBlockFolderPick>(() => props.onPickFolder?.(), picked => {
      applySources(picked.paths, picked.folderName, true);
    });
  };
  const submit = () => {
    if (picker.busy() || choosingSource() || !valid()) return;
    props.onSubmit?.({
      name: draftName().trim(), key: draftKey().trim(), sources: sources(),
      ...(props.collectionKey && !props.isCreating
        ? { originalKey: props.collectionKey } : {}),
    });
  };
  const chooseBody = (
    <View style={{ gap: theme.number('space-sm') }}>
      <OcButton label="Choose block files" variant="soft" block disabled={picker.busy()} onPress={pickFiles} />
      <OcButton label="Choose block folder" variant="soft" block disabled={picker.busy()} onPress={pickFolder} />
      <OcButton label="Create empty collection" variant="soft" disabled={picker.busy()} block
        onPress={() => sourceDecided.set(true)} />
      {sourceError() ? <OcText size="sm" tone="danger">{sourceError()}</OcText> : null}
    </View>
  );
  const formBody = (
    <View style={{ gap: theme.number('space-sm') }}>
      {props.isCreating ? (
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs'),
          alignItems: 'center' }}>
          <OcText size="sm" bold>{sources().length} blocks</OcText>
          <OcButton size="sm" variant="ghost" label="Choose again"
            onPress={() => { sources.set([]); sourceDecided.set(false); }} />
        </View>
      ) : null}
      <View>
        <OcText size="sm">Collection name</OcText>
        <OcFieldInput fullWidth value={draftName()} accessibilityLabel="Collection name"
          invalid={!draftName().trim()} onChange={draftName.set} />
      </View>
      <View>
        <OcText size="sm">Collection key</OcText>
        <OcFieldInput fullWidth mono value={draftKey()} accessibilityLabel="Collection key"
          invalid={!!draftKey() && !!validation()} onChange={draftKey.set} />
      </View>
      {!valid() && (draftName() || draftKey()) ? (
        <OcText size="sm" tone="danger">{validation()}</OcText>
      ) : null}
    </View>
  );
  return (
    <OcDialog
      open={props.open}
      title={props.isCreating ? 'Add collection' : 'Configure collection'}
      as="form"
      size={choosingSource() ? 'md' : 'sm'}
      dismissible={!picker.busy()}
      closeOnBackdrop={!picker.busy()}
      onRequestClose={() => { if (!picker.busy()) props.onClose?.(); }}
      onSubmit={submit}
      footer={(
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
          <OcButton label="Cancel" disabled={picker.busy()} onPress={() => props.onClose?.()} />
          {!choosingSource() ? (
            <OcButton label="Save" variant="solid" disabled={picker.busy() || !valid()} onPress={submit} />
          ) : null}
        </View>
      )}
    >
      {choosingSource() ? chooseBody : formBody}
      {props.error || picker.error() ? <OcText size="sm" tone="danger">{props.error || picker.error()}</OcText> : null}
    </OcDialog>
  );
}

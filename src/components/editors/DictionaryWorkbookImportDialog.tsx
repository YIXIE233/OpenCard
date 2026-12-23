import { View } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { OcDialog } from '../standard/OcDialog';
import { workbookPreviewHasChanges } from './DictionaryModel';
import type { DictionaryWorkbookPreview } from './DictionaryModel';

export interface DictionaryWorkbookImportDialogProps {
  preview: DictionaryWorkbookPreview | null;
  busy?: boolean;
  error?: string;
  onConfirm: (importId: string) => void;
  onCancel: (importId: string) => void;
}

function SummaryCell(props: { label: string; value: number }) {
  const theme = useOcTheme();
  return (
    <View style={{
      flex: 1, gap: theme.number('space-2xs'), padding: theme.number('space-sm'),
      borderWidth: hairline(), borderColor: theme.color('border-muted'),
      borderRadius: theme.number('radius-control'), backgroundColor: theme.color('bg-raised'),
    }}>
      <OcText size="sm" tone="muted">{props.label}</OcText>
      <OcText size="lg">{props.value}</OcText>
    </View>
  );
}

function KeyList(props: { title: string; keys: readonly string[] }) {
  const theme = useOcTheme();
  if (props.keys.length === 0) return null;
  return (
    <View style={{
      gap: theme.number('space-2xs'), padding: theme.number('space-sm'),
      borderWidth: hairline(), borderColor: theme.color('border-muted'),
      borderRadius: theme.number('radius-control'), backgroundColor: theme.color('bg-raised'),
    }}>
      <OcText size="sm" bold>{props.title}</OcText>
      {props.keys.map((key) => <OcText size="sm" mono>{key}</OcText>)}
    </View>
  );
}

// Review step for a dictionary .xlsx import. The preview carries only
// counts and added keys; confirming hands the importId back to the host.
export function DictionaryWorkbookImportDialog(props: DictionaryWorkbookImportDialogProps) {
  const theme = useOcTheme();
  const preview = () => props.preview;
  const hasChanges = () => workbookPreviewHasChanges(preview());
  const confirm = () => { const p = preview(); if (p && !props.busy && hasChanges()) props.onConfirm(p.importId); };
  const cancel = () => { const p = preview(); if (p && !props.busy) props.onCancel(p.importId); };
  return (
    <OcDialog
      open={preview() !== null}
      title="Review dictionary workbook import"
      description="Nothing is changed until you apply the import."
      size="lg"
      closeOnBackdrop={!props.busy} dismissible={!props.busy}
      onRequestClose={cancel}
      footer={(
        <View style={{ flexDirection: 'row', gap: theme.number('space-sm') }}>
          <OcButton label="Cancel" disabled={props.busy} onPress={cancel} />
          <OcButton variant="solid" label="Apply import" disabled={!hasChanges() || props.busy} onPress={confirm} />
        </View>
      )}
    >
      {preview() ? (
        <View style={{ gap: theme.number('space-sm') }}>
          <View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
            <SummaryCell label="New records" value={preview()!.addedRecords.length} />
            <SummaryCell label="New languages" value={preview()!.addedLanguages.length} />
            <SummaryCell label="Updated cells" value={preview()!.updatedCells} />
          </View>
          <KeyList title="New records" keys={preview()!.addedRecords} />
          <KeyList title="New languages" keys={preview()!.addedLanguages} />
          {props.error ? <OcText tone="danger">{props.error}</OcText> : null}
          {hasChanges() ? null : (
            <OcText tone="muted" size="sm">This workbook changes nothing.</OcText>
          )}
        </View>
      ) : null}
    </OcDialog>
  );
}

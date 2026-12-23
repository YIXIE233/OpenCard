import { Scroll, signal, View } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import { DictionaryWorkbookImportDialog } from './DictionaryWorkbookImportDialog';
import {
  canUseDictionaryLanguageKey, canUseDictionaryRecordKey, dictionaryCellEditIntent,
  filterDictionaryRows,
} from './DictionaryModel';
import type {
  DictionaryCell, DictionaryColumn, DictionaryIntent, DictionaryProjection,
  DictionaryWorkbookPreview,
} from './DictionaryModel';

export interface DictionaryEditorProps {
  // Null means the file did not parse into a dictionary projection; the
  // editor then only shows the diagnostic and the raw text.
  projection: DictionaryProjection | null;
  rawText?: string;
  workbookPreview?: DictionaryWorkbookPreview | null;
  workbookError?: string;
  busy?: boolean;
  disabled?: boolean;
  onIntent: (intent: DictionaryIntent) => void;
}

const KEY_COLUMN_WIDTH = 180;
const DATA_COLUMN_WIDTH = 220;

// One cell editor with a local draft: typing stays local and a single
// intent commits on Enter/blur, so the host rev is never chased per key.
function DictionaryCellInput(props: {
  cell: DictionaryCell;
  column: DictionaryColumn;
  disabled?: boolean;
  onEdit: (value: string) => void;
  onClearOverride: () => void;
}) {
  const theme = useOcTheme();
  const draft = signal<string | null>(null);
  const composing = signal(false);
  const label = () => `${props.column.label} ${props.cell.recordKey}`;
  const value = () => draft() ?? props.cell.value;
  const commit = () => {
    const next = draft();
    if (composing()) return;
    draft.set(null);
    if (next !== null && next !== props.cell.value) props.onEdit(next);
  };
  const showReset = () => props.column.kind === 'language' && props.cell.overridden;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 }}>
      <OcFieldInput
        accessibilityLabel={label()}
        size="sm"
        disabled={props.disabled}
        value={value()}
        placeholder={props.cell.inherited ? 'Inherited' : undefined}
        style={[{ flex: 1, minWidth: 0 }, props.cell.inherited ? {
          color: theme.color('fg-muted'), fontStyle: 'italic',
        } : undefined]}
        onChange={(v) => draft.set(v)}
        onCompositionChange={(e) => composing.set(e.composing)}
        onKeyDown={(e) => {
          if (composing()) return;
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') draft.set(null);
        }}
        onBlur={commit}
      />
      {showReset() ? (
        <OcButton
          iconOnly size="sm" variant="ghost" icon="mdiUndoVariant"
          label={`Clear override for ${label()}`}
          disabled={props.disabled}
          onPress={props.onClearOverride}
        />
      ) : null}
    </View>
  );
}

// Native dictionary editor: base column plus one column per language.
// Inherited language cells show the base text muted; editing one creates
// an override, and clearing an override (button or empty text) falls back
// to the base value again. All edits leave as structured intents.
export function DictionaryEditor(props: DictionaryEditorProps) {
  const theme = useOcTheme();
  const query = signal('');
  const addingRecord = signal(false);
  const addingLanguage = signal(false);
  const newRecordKey = signal('');
  const newLanguageKey = signal('');
  const busy = () => !!props.busy || !!props.disabled;
  const emit = (intent: DictionaryIntent) => { if (!busy()) props.onIntent(intent); };
  const columns = () => props.projection?.columns ?? [];
  const languageKeys = () => columns()
    .filter((c) => c.kind === 'language').map((c) => c.sourceKey ?? c.key);
  const recordKeys = () => (props.projection?.rows ?? []).map((r) => r.key);
  const canAddRecord = () => canUseDictionaryRecordKey(recordKeys(), newRecordKey());
  const canAddLanguage = () => canUseDictionaryLanguageKey(languageKeys(), newLanguageKey());
  const visibleRows = () => filterDictionaryRows(props.projection?.rows ?? [], query());

  const submitRecord = () => {
    if (!canAddRecord()) return;
    emit({ type: 'add-record', recordKey: newRecordKey().trim() });
    newRecordKey.set('');
    addingRecord.set(false);
  };
  const submitLanguage = () => {
    if (!canAddLanguage()) return;
    emit({ type: 'add-language', language: newLanguageKey().trim() });
    newLanguageKey.set('');
    addingLanguage.set(false);
  };

  const headerCell = (column: DictionaryColumn) => (
    <View style={{ width: DATA_COLUMN_WIDTH, flexShrink: 0, paddingHorizontal: theme.number('space-xs') }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs') }}>
        <OcText size="sm" bold truncate>{column.label}</OcText>
        <OcButton
          iconOnly size="sm" variant="ghost" icon="mdiCheck" active={column.active}
          label={column.kind === 'base' ? 'Use base language' : `Use ${column.label} as active language`}
          onPress={() => emit({
            type: 'set-active-language',
            language: column.kind === 'base' ? null : column.sourceKey ?? column.key,
          })}
        />
        {column.kind === 'language' ? (
          <OcButton
            iconOnly size="sm" variant="ghost" icon="mdiTrashCanOutline" iconTone="danger"
            label={`Delete language ${column.label}`}
            onPress={() => emit({ type: 'delete-language', language: column.sourceKey ?? column.key })}
          />
        ) : null}
      </View>
    </View>
  );

  const dataCell = (column: DictionaryColumn, rowKey: string, cell: DictionaryCell) => (
    <View style={{ width: DATA_COLUMN_WIDTH, flexShrink: 0, paddingHorizontal: theme.number('space-xs') }}>
      <DictionaryCellInput
        cell={cell} column={column} disabled={busy()}
        onEdit={(value) => emit(dictionaryCellEditIntent(column, rowKey, value))}
        onClearOverride={() => emit({
          type: 'clear-override', language: column.sourceKey ?? column.key, recordKey: rowKey,
        })}
      />
    </View>
  );

  const addLanguageCell = () => (
    <View style={{ width: DATA_COLUMN_WIDTH, flexShrink: 0, paddingHorizontal: theme.number('space-xs') }}>
      {addingLanguage() ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs') }}>
          <OcFieldInput
            accessibilityLabel="New language key" size="sm" mono style={{ flex: 1, minWidth: 0 }}
            placeholder="en_US" invalid={newLanguageKey() !== '' && !canAddLanguage()}
            value={newLanguageKey()} onChange={(v) => newLanguageKey.set(v)}
          />
          <OcButton size="sm" label="Create language" disabled={!canAddLanguage()} onPress={submitLanguage} />
        </View>
      ) : (
        <OcButton
          iconOnly size="sm" variant="ghost" icon="mdiPlus" label="Add language"
          onPress={() => { addingLanguage.set(true); addingRecord.set(false); }}
        />
      )}
    </View>
  );

  const grid = () => {
    const projection = props.projection!;
    const rows = visibleRows();
    return (
      <Scroll horizontal testID="dictionary-columns" style={{ flex: 1, minHeight: 0 }}>
        <View style={{ width: KEY_COLUMN_WIDTH + DATA_COLUMN_WIDTH * (projection.columns.length + 1), height: '100%' }}>
        <View style={{
          flexDirection: 'row', alignItems: 'center', paddingVertical: theme.number('space-xs'),
          borderBottomWidth: hairline(), borderColor: theme.color('border-muted'),
        }}>
          <View style={{ width: KEY_COLUMN_WIDTH, flexShrink: 0, paddingHorizontal: theme.number('space-sm') }}>
            <OcText size="sm" bold>Key</OcText>
          </View>
          {columns().map((column) => headerCell(column))}
          {addLanguageCell()}
        </View>
        <Scroll style={{ flex: 1, minHeight: 0 }}>
          <View>
            {rows.length === 0 ? (
              <View style={{ padding: theme.number('space-md') }}>
                <OcText tone="muted" size="sm">
                  {projection.rows.length === 0 ? 'No records yet.' : 'No records match the search.'}
                </OcText>
              </View>
            ) : rows.map((row) => (
              <View style={{
                flexDirection: 'row', alignItems: 'center',
                paddingVertical: theme.number('space-2xs'),
                borderBottomWidth: hairline(), borderColor: theme.color('border-muted'),
              }}>
                <View style={{
                  width: KEY_COLUMN_WIDTH, flexShrink: 0, flexDirection: 'row',
                  alignItems: 'center', gap: theme.number('space-2xs'),
                  paddingHorizontal: theme.number('space-sm'),
                }}>
                  <OcText size="sm" mono truncate>{row.key}</OcText>
                  <OcButton
                    iconOnly size="sm" variant="ghost" icon="mdiTrashCanOutline" iconTone="danger"
                    label={`Delete record ${row.key}`}
                    onPress={() => emit({ type: 'delete-record', recordKey: row.key })}
                  />
                </View>
                {columns().map((column) => {
                  const cell = row.cells.find((c) => c.columnKey === column.key);
                  return cell ? dataCell(column, row.key, cell) : null;
                })}
              </View>
            ))}
            <View style={{
              flexDirection: 'row', alignItems: 'center', padding: theme.number('space-sm'),
              gap: theme.number('space-xs'),
            }}>
              {addingRecord() ? (
                <>
                  <View style={{ width: KEY_COLUMN_WIDTH }}>
                    <OcFieldInput
                      accessibilityLabel="New record key" size="sm" mono fullWidth
                      placeholder="record_key" invalid={newRecordKey() !== '' && !canAddRecord()}
                      value={newRecordKey()} onChange={(v) => newRecordKey.set(v)}
                    />
                  </View>
                  <OcButton size="sm" label="Create record" disabled={!canAddRecord()} onPress={submitRecord} />
                  <OcButton size="sm" variant="ghost" label="Cancel" onPress={() => {
                    addingRecord.set(false); newRecordKey.set('');
                  }} />
                </>
              ) : (
                <OcButton
                  size="sm" variant="ghost" icon="mdiPlus" label="Add record"
                  onPress={() => { addingRecord.set(true); addingLanguage.set(false); }}
                />
              )}
            </View>
          </View>
        </Scroll>
        </View>
      </Scroll>
    );
  };

  const invalidView = () => (
    <View style={{ padding: theme.number('space-lg'), gap: theme.number('space-sm') }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.number('space-sm') }}>
        <OcIcon name="mdiAlertCircleOutline" tone="danger" />
        <View style={{ gap: theme.number('space-2xs') }}>
          <OcText bold>This dictionary file is invalid.</OcText>
          <OcText tone="muted" size="sm">
            Fix the JSON source; recognized fields are active, base and languages.
          </OcText>
        </View>
      </View>
      {props.rawText ? (
        <View style={{
          padding: theme.number('space-md'), borderWidth: hairline(),
          borderColor: theme.color('border-muted'), borderRadius: theme.number('radius-control'),
          backgroundColor: theme.color('bg-raised'),
        }}>
          <OcText size="sm" mono>{props.rawText}</OcText>
        </View>
      ) : null}
    </View>
  );

  const toolbar = () => (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: theme.number('space-sm'),
      paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs'),
      borderBottomWidth: hairline(), borderColor: theme.color('border-muted'),
    }}>
      <View style={{ width: 260 }}>
        <OcFieldInput
          accessibilityLabel="Search dictionary" size="sm" fullWidth
          placeholder="Search keys and values" value={query()} onChange={(v) => query.set(v)}
        />
      </View>
      <OcText size="sm" tone="muted">
        {props.projection?.activeLanguage
          ? `Active: ${props.projection.activeLanguage}` : 'Active: Base'}
      </OcText>
      <View style={{ flex: 1 }} />
      <OcButton
        size="sm" variant="ghost" icon="mdiImport" label="Import workbook"
        disabled={busy()} onPress={() => emit({ type: 'request-workbook-import' })}
      />
      <OcButton
        size="sm" variant="ghost" icon="mdiExport" label="Export workbook"
        disabled={busy() || !props.projection?.canExportWorkbook}
        onPress={() => emit({ type: 'export-workbook' })}
      />
    </View>
  );

  return (
    <View style={{
      flex: 1, minHeight: 0, backgroundColor: theme.color('bg-base'),
    }}>
      {props.projection ? (
        <View style={{ flex: 1, minHeight: 0 }}>
          {toolbar()}
          {props.workbookError && !props.workbookPreview ? <OcText tone="danger">{props.workbookError}</OcText> : null}
          {props.projection.missingActiveLanguage ? (
            <View style={{
              flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
              paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs'),
            }}>
              <OcIcon name="mdiAlertOutline" tone="warning" />
              <OcText size="sm" tone="warning">
                Active language is missing; showing base values.
              </OcText>
            </View>
          ) : null}
          {grid()}
        </View>
      ) : invalidView()}
      <DictionaryWorkbookImportDialog
        preview={props.workbookPreview ?? null}
        busy={busy()} error={props.workbookError}
        onConfirm={(importId) => emit({ type: 'apply-workbook-import', importId })}
        onCancel={(importId) => emit({ type: 'cancel-workbook-import', importId })}
      />
    </View>
  );
}

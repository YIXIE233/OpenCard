import { effect, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcCheckbox } from '../../components/base/OcCheckbox';
import { OcEmpty } from '../../components/base/OcEmpty';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { publishAppOutput } from '../logging/appOutput';
import type { ProjectTemplateHost, TemplateErrorHandler } from './host';
import {
  PROJECT_TEMPLATE_PACKAGE_SUFFIX,
  describeTemplateFailure,
  resolveTemplateErrorMessage,
  validateTemplateDescription,
  validateTemplateName,
} from './projectTemplate';
import type { TemplateProjectInspection } from './projectTemplate';
import {
  RUNTIME_CACHE_PATH,
  isExportPathExcluded,
  isProtectedExportPath,
  safeTemplateFileName,
  toggleExportCover,
  toggleExportEntry,
  toggleExportPathIncluded,
} from './templateCatalog';
import type { ExportSelectionState } from './templateCatalog';

export interface ExportTemplateFormProps {
  host: ProjectTemplateHost;
  inspection: TemplateProjectInspection | null;
  sourcePath?: string;
  /** Extra project-relative paths shown in the include/exclude tree. */
  treePaths?: readonly string[];
  busy?: boolean;
  testID?: string;
  onExported: (path: string) => void;
  onError?: TemplateErrorHandler;
}

function initialSelection(inspection: TemplateProjectInspection | null): ExportSelectionState {
  return {
    entries: inspection ? inspection.entries.slice(0, 1) : [],
    covers: [],
    excludedPaths: [],
  };
}

/**
 * Export-as-template form: name/description, entry + cover toggles,
 * tree include/exclude toggles (protected files and the runtime cache are
 * never excludable), then host pick-path + export.
 */
export function ExportTemplateForm(props: ExportTemplateFormProps) {
  const theme = useOcTheme();
  const name = signal(props.inspection?.suggestedName ?? '');
  const description = signal('');
  const selection = signal<ExportSelectionState>(initialSelection(props.inspection));
  const exporting = signal(false);
  let seenInspection: TemplateProjectInspection | null = props.inspection;
  effect(() => {
    if (props.inspection !== seenInspection) {
      seenInspection = props.inspection;
      name.set(props.inspection?.suggestedName ?? '');
      description.set('');
      selection.set(initialSelection(props.inspection));
    }
  });
  const inspection = () => props.inspection;
  const nameError = () => name().length > 0 && validateTemplateName(name()) !== null;
  const descError = () => validateTemplateDescription(description()) !== null;
  const busy = () => exporting() || !!props.busy;
  const canExport = () => !!inspection()
    && selection().entries.length > 0
    && validateTemplateName(name()) === null
    && validateTemplateDescription(description()) === null
    && !busy();
  const report = (cause: unknown) => {
    const message = resolveTemplateErrorMessage(cause);
    const detail = describeTemplateFailure(cause);
    if (props.onError) props.onError(message, detail);
    else publishAppOutput({ severity: 'error', message, detail });
  };
  const exportNow = async () => {
    const current = inspection();
    const sourcePath = props.sourcePath ?? current?.sourcePath ?? '';
    if (!canExport() || !current || !sourcePath) return;
    const snapshot = selection();
    const requestName = name();
    exporting.set(true);
    try {
      const fileName = safeTemplateFileName(requestName) + PROJECT_TEMPLATE_PACKAGE_SUFFIX;
      const outputPath = await props.host.pickExportPath(
        fileName, t('templateExport.dialogs.chooseOutput'));
      if (!outputPath) return;
      const exported = await props.host.exportTemplate({
        sourcePath,
        name: requestName,
        description: description(),
        entry: snapshot.entries[0]!,
        entries: [...snapshot.entries],
        covers: [...snapshot.covers],
        excludedPaths: [...snapshot.excludedPaths],
        outputPath,
      });
      props.onExported(exported);
    } catch (cause) {
      report(cause);
    } finally {
      exporting.set(false);
    }
  };
  const applyToggle = (key: 'entry' | 'cover' | 'path', path: string) => {
    const current = inspection();
    if (key === 'entry' && current) {
      selection.set(toggleExportEntry(selection(), current.entries, path));
    } else if (key === 'cover' && current) {
      selection.set(toggleExportCover(selection(), current.coverCandidates, path));
    } else if (key === 'path') {
      selection.set(toggleExportPathIncluded(selection(), path));
    }
  };
  const treeRows = () => {
    const paths = props.treePaths ?? [];
    return paths.map(path => {
      const protectedPath = isProtectedExportPath(path);
      const runtimeCache = path === RUNTIME_CACHE_PATH;
      const excluded = isExportPathExcluded(selection(), path);
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs') }}>
          <OcCheckbox
            checked={!excluded}
            disabled={protectedPath || runtimeCache || busy()}
            label={path}
            testID={'export-tree-' + path}
            onChange={() => applyToggle('path', path)}
          />
          {runtimeCache ? (
            <OcText size="xs" tone="muted">{t('templateExport.tree.runtimeCache')}</OcText>
          ) : protectedPath ? (
            <OcText size="xs" tone="muted">{t('templateExport.excluded')}</OcText>
          ) : null}
        </View>
      );
    });
  };
  const current = inspection();
  return (
    <View testID={props.testID ?? 'export-template-form'} style={{ gap: theme.number('space-md'), minWidth: 0 }}>
      <OcText size="lg" bold>{t('templateExport.title')}</OcText>
      {!current ? (
        <OcEmpty label={t('templateExport.status.inspecting')} testID="export-inspecting" />
      ) : (
        <View style={{ gap: theme.number('space-md') }}>
          <View style={{ gap: theme.number('space-xs') }}>
            <OcText size="sm" bold>{t('projectTemplates.fields.templateName')}</OcText>
            <OcFieldInput
              testID="export-name" value={name()} maxLength={80} invalid={nameError()}
              disabled={busy()} onChange={value => name.set(value)}
            />
            {nameError() ? (
              <OcText size="sm" tone="danger">{t('projectTemplates.errors.invalidTemplateName')}</OcText>
            ) : null}
          </View>
          <View style={{ gap: theme.number('space-xs') }}>
            <OcText size="sm" bold>{t('projectTemplates.fields.description')}</OcText>
            <OcFieldInput
              as="textarea" testID="export-description" value={description()} maxLength={200}
              invalid={descError()} disabled={busy()}
              onChange={value => description.set(value)}
            />
            {descError() ? (
              <OcText size="sm" tone="danger">{t('projectTemplates.errors.descriptionTooLong')}</OcText>
            ) : null}
          </View>
          <View style={{ gap: theme.number('space-xs') }}>
            <OcText size="sm" bold>{t('projectTemplates.fields.entry')}</OcText>
            {current.entries.length === 0 ? (
              <OcText size="sm" tone="muted">{t('templateExport.selectEntry')}</OcText>
            ) : current.entries.map(entry => (
              <OcCheckbox
                checked={selection().entries.includes(entry)}
                disabled={busy() || isExportPathExcluded(selection(), entry)}
                label={current.entryNames[entry] ?? entry}
                testID={'export-entry-' + entry}
                onChange={() => applyToggle('entry', entry)}
              />
            ))}
            {selection().entries.length === 0 ? (
              <OcText size="sm" tone="muted" testID="export-no-entries">
                {t('templateExport.noSelectedEntries')}
              </OcText>
            ) : null}
          </View>
          <View style={{ gap: theme.number('space-xs') }}>
            <OcText size="sm" bold>{t('projectTemplates.fields.covers')}</OcText>
            {current.coverCandidates.length === 0 ? (
              <OcText size="sm" tone="muted">{t('projectTemplates.status.noCoverCandidates')}</OcText>
            ) : current.coverCandidates.map(cover => (
              <OcCheckbox
                checked={selection().covers.includes(cover)}
                disabled={busy() || isExportPathExcluded(selection(), cover)}
                label={cover}
                testID={'export-cover-' + cover}
                onChange={() => applyToggle('cover', cover)}
              />
            ))}
          </View>
          {props.treePaths && props.treePaths.length > 0 ? (
            <View style={{ gap: theme.number('space-xs') }}>
              <OcText size="sm" bold>{t('templateExport.selectionHint')}</OcText>
              {treeRows()}
            </View>
          ) : null}
          {selection().excludedPaths.length > 0 ? (
            <OcText size="sm" tone="muted" testID="export-excluded-summary">
              {t('templateExport.excluded') + ': ' + selection().excludedPaths.join(', ')}
            </OcText>
          ) : null}
          <View>
            <OcButton
              variant="solid" block icon="mdiExport" testID="export-submit"
              label={exporting() ? t('templateExport.status.exporting') : t('templateExport.actions.export')}
              disabled={!canExport()}
              onPress={() => void exportNow()}
            />
          </View>
        </View>
      )}
    </View>
  );
}

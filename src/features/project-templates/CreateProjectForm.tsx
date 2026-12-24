import { signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { getLocale, t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { publishAppOutput } from '../logging/appOutput';
import type { ProjectTemplateHost, TemplateErrorHandler } from './host';
import {
  describeTemplateFailure,
  resolveProjectTemplateDescription,
  resolveProjectTemplateName,
  resolveTemplateErrorMessage,
  validateProjectName,
} from './projectTemplate';
import type {
  CreatedProject,
  ProjectTemplate,
} from './projectTemplate';
import { findTemplate, targetPreview } from './templateCatalog';
import { TemplateSelector } from './TemplateSelector';

export interface CreateProjectFormOptions {
  host: ProjectTemplateHost;
  templates: readonly ProjectTemplate[];
  selectedKey: string | null;
  externalBusy?: boolean;
  initialParentPath?: string;
  initialName?: string;
  resourcePackageKeys?: readonly string[];
  onTemplateDeleted?: (template: ProjectTemplate) => void;
  onSelectTemplate: (key: string) => void;
  onCreated: (project: CreatedProject) => boolean | void | Promise<boolean | void>;
  onTemplateImported?: (template: ProjectTemplate) => void;
  onParentChosen?: (path: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onError?: TemplateErrorHandler;
}

export interface ResourcePackageOption {
  key: string;
  name: string;
  attached: boolean;
}

export interface CreateProjectFormProps extends Omit<CreateProjectFormOptions,
  'initialName' | 'initialParentPath'> {
  initialParentPath?: string;
  initialProjectName?: string;
  packages?: readonly ResourcePackageOption[];
  onTogglePackage?: (key: string, attached: boolean) => void;
  onImportPackage?: () => void;
  onRemovePackage?: (key: string) => void;
  testID?: string;
  showCreateButton?: boolean;
}

function defaultReportError(options: CreateProjectFormOptions) {
  return (message: string, detail: string) => {
    if (options.onError) options.onError(message, detail);
    else publishAppOutput({ severity: 'error', message, detail });
  };
}

export function reportTemplateFailure(options: CreateProjectFormOptions, cause: unknown): void {
  defaultReportError(options)(resolveTemplateErrorMessage(cause), describeTemplateFailure(cause));
}

/** Shared create-project state used by both the page form and the dialog. */
export function useCreateProjectForm(options: CreateProjectFormOptions) {
  const projectName = signal(options.initialName ?? t('projectTemplates.defaults.projectName'));
  const parentPath = signal(options.initialParentPath ?? '');
  const creating = signal(false);
  const importing = signal(false);
  const choosingParent = signal(false);
  const deleting = signal<ProjectTemplate | null>(null);
  const localBusy = () => creating() || importing() || choosingParent();
  const isBusy = () => localBusy() || !!options.externalBusy;
  const selectedTemplate = () => findTemplate(options.templates, options.selectedKey);
  const nameError = () => projectName().length > 0 && validateProjectName(projectName()) !== null;
  const preview = () => targetPreview(parentPath(), projectName());
  const canCreate = () => !!selectedTemplate()
    && !!parentPath()
    && !!projectName().trim()
    && !nameError()
    && !isBusy();

  const chooseParent = async () => {
    if (isBusy()) return;
    choosingParent.set(true);
    try {
      const selected = await options.host.pickParentDirectory(t('projectTemplates.dialogs.chooseParent'));
      if (selected) {
        parentPath.set(selected);
        options.onParentChosen?.(selected);
      }
    } catch (cause) {
      reportTemplateFailure(options, cause);
    } finally {
      choosingParent.set(false);
    }
  };

  const importTemplate = async () => {
    if (isBusy()) return;
    importing.set(true);
    try {
      const sourcePath = await options.host.pickTemplatePackage(
        t('projectTemplates.dialogs.chooseTemplatePackage'));
      if (!sourcePath) return;
      const imported = await options.host.importTemplate(sourcePath);
      options.onSelectTemplate(imported.key);
      options.onTemplateImported?.(imported);
    } catch (cause) {
      reportTemplateFailure(options, cause);
    } finally {
      importing.set(false);
    }
  };

  const deleteTemplate = async () => {
    const item = deleting();
    if (!item || item.source !== 'user' || isBusy()) return;
    importing.set(true);
    try {
      await options.host.deleteTemplate(item);
      options.onTemplateDeleted?.(item);
    } catch (cause) {
      reportTemplateFailure(options, cause);
    } finally {
      deleting.set(null);
      importing.set(false);
    }
  };

  const create = async (): Promise<boolean> => {
    const template = selectedTemplate();
    if (!canCreate() || !template) return false;
    creating.set(true);
    try {
      const project = await options.host.createProject({
        template,
        parentPath: parentPath(),
        projectName: projectName(),
        resourcePackageKeys: options.resourcePackageKeys,
      });
      return await options.onCreated(project) !== false;
    } catch (cause) {
      reportTemplateFailure(options, cause);
      return false;
    } finally {
      creating.set(false);
    }
  };

  return {
    projectName, parentPath, creating, importing, choosingParent,
    isBusy, selectedTemplate, nameError, preview, canCreate,
    chooseParent, importTemplate, create, deleting, deleteTemplate,
  };
}

function fieldLabel(label: string) {
  return <OcText size="sm" bold>{label}</OcText>;
}

/** Page port of the original create-project content (without shell chrome). */
export function CreateProjectForm(props: CreateProjectFormProps) {
  const theme = useOcTheme();
  const form = useCreateProjectForm({
    host: props.host,
    get templates() { return props.templates; },
    get selectedKey() { return props.selectedKey; },
    get externalBusy() { return props.externalBusy; },
    initialParentPath: props.initialParentPath,
    initialName: props.initialProjectName,
    onSelectTemplate: props.onSelectTemplate,
    onCreated: props.onCreated,
    onTemplateImported: props.onTemplateImported,
    onTemplateDeleted: props.onTemplateDeleted,
    get resourcePackageKeys() { return props.packages?.filter(pkg => pkg.attached).map(pkg => pkg.key); },
    onParentChosen: props.onParentChosen,
    onError: props.onError,
  });
  const selected = form.selectedTemplate;
  const showCreate = props.showCreateButton !== false;
  return (
    <View testID={props.testID ?? 'create-project-form'} style={{ gap: theme.number('space-md'), minWidth: 0 }}>
      <OcText size="lg" bold>{t('projectTemplates.formTitle')}</OcText>
      <TemplateSelector
        templates={props.templates}
        selectedKey={props.selectedKey}
        busy={form.isBusy()}
        onSelect={props.onSelectTemplate}
        onImport={() => void form.importTemplate()}
        onDelete={form.deleting.set}
      />
      {form.deleting() && <DeleteTemplatePrompt busy={form.isBusy()} cancel={() => form.deleting.set(null)}
        confirm={() => void form.deleteTemplate()} />}
      {selected() ? (
        <View style={{ gap: theme.number('space-2xs') }}>
          <OcText size="sm" bold>{resolveProjectTemplateName(selected()!, getLocale())}</OcText>
          <OcText size="sm" tone="muted">{resolveProjectTemplateDescription(selected()!, getLocale())}</OcText>
        </View>
      ) : null}
      {props.packages && props.packages.length > 0 ? (
        <View style={{ gap: theme.number('space-xs') }}>
          {fieldLabel(t('projectTemplates.fields.resourcePackages'))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-xs') }}>
            {props.packages.map(pkg => (
              <OcButton
                size="sm"
                variant={pkg.attached ? 'solid' : 'soft'}
                label={pkg.name}
                testID={'resource-package-' + pkg.key}
                onPress={() => props.onTogglePackage?.(pkg.key, !pkg.attached)}
              />
            ))}
          </View>
        </View>
      ) : null}
      <View style={{ gap: theme.number('space-xs') }}>
        {fieldLabel(t('projectTemplates.fields.projectName'))}
        <OcFieldInput
          testID="create-project-name"
          value={form.projectName()}
          maxLength={80}
          invalid={form.nameError()}
          disabled={form.isBusy()}
          onChange={value => form.projectName.set(value)}
        />
        {form.nameError() ? (
          <OcText size="sm" tone="danger" testID="create-project-name-error">
            {t('projectTemplates.errors.invalidProjectName')}
          </OcText>
        ) : null}
      </View>
      <View style={{ gap: theme.number('space-xs') }}>
        {fieldLabel(t('projectTemplates.fields.location'))}
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs'), alignItems: 'center' }}>
          <OcText size="sm" tone="muted" style={{ flex: 1 }} testID="create-project-parent">
            {form.parentPath() || t('projectTemplates.status.chooseLocation')}
          </OcText>
          <OcButton
            variant="outline" size="sm" icon="mdiFolderOpenOutline"
            label={t('projectTemplates.actions.browse')} testID="create-project-browse"
            disabled={form.isBusy()}
            onPress={() => void form.chooseParent()}
          />
        </View>
      </View>
      {form.preview() ? (
        <View style={{ gap: theme.number('space-2xs') }}>
          {fieldLabel(t('projectTemplates.fields.target'))}
          <OcText size="sm" mono tone="muted" testID="create-project-target">{form.preview()}</OcText>
        </View>
      ) : null}
      {showCreate ? (
        <View>
          <OcButton
            variant="solid" block testID="create-project-submit"
            label={form.creating() ? t('projectTemplates.status.creating') : t('projectTemplates.actions.create')}
            disabled={!form.canCreate()}
            onPress={() => void form.create()}
          />
        </View>
      ) : null}
    </View>
  );
}

export function DeleteTemplatePrompt(props: { busy: boolean; cancel(): void; confirm(): void }) {
  return <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
    <OcText>{t('projectTemplates.confirmDelete')}</OcText>
    <OcButton disabled={props.busy} label={t('projectTemplates.actions.cancel')} onPress={props.cancel} />
    <OcButton testID="confirm-delete-template" disabled={props.busy} label={t('projectTemplates.actions.delete')}
      onPress={props.confirm} />
  </View>;
}

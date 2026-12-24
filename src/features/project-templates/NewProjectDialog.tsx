import { signal, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcDialog } from '../../components/standard/OcDialog';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { ProjectTemplateHost } from './host';
import { DeleteTemplatePrompt, reportTemplateFailure, useCreateProjectForm } from './CreateProjectForm';
import type { CreateProjectFormOptions } from './CreateProjectForm';
import type { CreatedProject, ProjectTemplate } from './projectTemplate';
import { TemplateSelector } from './TemplateSelector';

export interface NewProjectDialogProps {
  open: boolean;
  host: ProjectTemplateHost;
  templates: readonly ProjectTemplate[];
  selectedKey: string | null;
  externalBusy?: boolean;
  initialParentPath?: string;
  initialProjectName?: string;
  testID?: string;
  onSelectTemplate: (key: string) => void;
  onCreated: (project: CreatedProject) => boolean | void | Promise<boolean | void>;
  onTemplateImported?: (template: ProjectTemplate) => void;
  onTemplateDeleted?: (template: ProjectTemplate) => void;
  anchor?: (key: string) => (node: ViewRef | null) => void;
  onParentChosen?: (path: string) => void;
  onError?: (message: string, detail: string) => void;
  onRequestClose: () => void;
}

function dialogForm(props: NewProjectDialogProps) {
  const theme = useOcTheme();
  const attached = signal<string[]>([]);
  const options: CreateProjectFormOptions = {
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
    get resourcePackageKeys() { return attached(); },
    onParentChosen: props.onParentChosen,
    onError: props.onError,
  };
  const form = useCreateProjectForm(options);
  const packages = () => props.host.packages?.() ?? [];
  const importPackage = async () => {
    if (form.isBusy()) return;
    form.importing.set(true);
    try { await props.host.importResourcePackage?.(); }
    catch (error) { reportTemplateFailure(options, error); }
    finally { form.importing.set(false); }
  };
  const submit = async () => {
    if (await form.create()) props.onRequestClose();
  };
  const footer = (
    <View style={{ flexDirection: 'row', gap: theme.number('space-sm') }}>
      <OcButton
        variant="ghost" label={t('projectTemplates.actions.cancel')} testID="new-project-cancel"
        disabled={form.creating()} onPress={() => props.onRequestClose()}
      />
      <OcButton
        variant="solid" testID="new-project-create" ref={node => props.anchor?.('create-project.submit')(node)}
        label={form.creating() ? t('projectTemplates.status.creating') : t('projectTemplates.actions.create')}
        disabled={!form.canCreate()} onPress={() => void submit()}
      />
    </View>
  );
  return (
    <OcDialog
      open={props.open}
      testID={props.testID ?? 'new-project-dialog'}
      title={t('projectTemplates.title')}
      size="lg"
      as="form"
      dismissible={!form.creating()}
      footer={footer}
      onRequestClose={() => { if (!form.creating()) props.onRequestClose(); }}
      onSubmit={() => void submit()}
    >
      <View style={{ gap: theme.number('space-md') }}>
        <View ref={props.anchor?.('create-project.templates')}>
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
        </View>
        <View ref={props.anchor?.('create-project.packages')} style={{ gap: theme.number('space-xs') }}>
          <OcText size="sm" bold>{t('projectTemplates.sections.resourcePackages')}</OcText>
          {!packages().length && <OcText size="sm" tone="muted">{t('projectTemplates.status.noResourcePackages')}</OcText>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-xs') }}>
            {packages().map(pkg => <OcButton size="sm" active={attached().includes(pkg.key)} disabled={form.isBusy()}
              icon={attached().includes(pkg.key) ? 'mdiMinus' : 'mdiPlus'} label={pkg.name} onPress={() =>
                attached.set(attached().includes(pkg.key) ? attached().filter(id => id !== pkg.key) : [...attached(), pkg.key])} />)}
            {props.host.importResourcePackage && <OcButton disabled={form.isBusy()} icon="mdiImport" size="sm"
              label={t('projectTemplates.actions.importResourcePackage')} onPress={() => void importPackage()} />}
          </View>
        </View>
        <View ref={props.anchor?.('create-project.name')} style={{ gap: theme.number('space-xs') }}>
          <OcText size="sm" bold>{t('projectTemplates.fields.projectName')}</OcText>
          <OcFieldInput
            testID="new-project-name"
            value={form.projectName()}
            maxLength={80}
            invalid={form.nameError()}
            disabled={form.isBusy()}
            onChange={value => form.projectName.set(value)}
          />
          {form.nameError() ? (
            <OcText size="sm" tone="danger" testID="new-project-name-error">
              {t('projectTemplates.errors.invalidProjectName')}
            </OcText>
          ) : null}
        </View>
        <View ref={props.anchor?.('create-project.location')} style={{ gap: theme.number('space-xs') }}>
          <OcText size="sm" bold>{t('projectTemplates.fields.location')}</OcText>
          <View style={{ flexDirection: 'row', gap: theme.number('space-xs'), alignItems: 'center' }}>
            <OcText size="sm" tone="muted" style={{ flex: 1 }} testID="new-project-parent">
              {form.parentPath() || t('projectTemplates.status.chooseLocation')}
            </OcText>
            <OcButton
              variant="outline" size="sm" icon="mdiFolderOpenOutline"
              label={t('projectTemplates.actions.browse')} testID="new-project-browse"
              disabled={form.isBusy()}
              onPress={() => void form.chooseParent()}
            />
          </View>
        </View>
        {form.preview() ? (
          <View style={{ gap: theme.number('space-2xs') }}>
            <OcText size="sm" bold>{t('projectTemplates.fields.target')}</OcText>
            <OcText size="sm" mono tone="muted" testID="new-project-target">{form.preview()}</OcText>
          </View>
        ) : null}
      </View>
    </OcDialog>
  );
}

/** New-project dialog: template selector + name/parent fields + create. */
export function NewProjectDialog(props: NewProjectDialogProps) {
  return <>{props.open ? dialogForm(props) : null}</>;
}

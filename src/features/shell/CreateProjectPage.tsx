import { Scroll, signal, View } from 'nsh';
import { OcButton, OcFieldInput, OcText } from '../../components';
import { getLocale, t } from '../../foundation';
import { useOcTheme } from '../../theme';
import { resolveProjectTemplateDescription, resolveProjectTemplateName } from '../project-templates';
import { DeleteTemplatePrompt, reportTemplateFailure, useCreateProjectForm } from '../project-templates/CreateProjectForm';
import type { CreateProjectFormOptions } from '../project-templates/CreateProjectForm';
import { shellText, WorkbenchLayout } from './WorkbenchLayout';
import type { FrameProps } from './WorkbenchLayout';

export function CreateProjectPage(props: FrameProps & CreateProjectFormOptions) {
  const { shell, host } = props;
  const theme = useOcTheme();
  const attached = signal<string[]>([]);
  const options: CreateProjectFormOptions = {
    ...props, get templates() { return props.templates; }, get selectedKey() { return props.selectedKey; },
    get resourcePackageKeys() { return attached(); },
  };
  const form = useCreateProjectForm(options);
  const selected = form.selectedTemplate;
  const packages = () => host.packages?.() ?? [];
  const collapsed = signal<string[]>([]);
  const toggle = (id: string) => collapsed.set(collapsed().includes(id)
    ? collapsed().filter(key => key !== id) : [...collapsed(), id]);
  const title = (id: string) => t('projectTemplates.sections.' + id);
  const left = { justifyContent: 'flex-start' as const, paddingHorizontal: 8, height: 28 };
  async function importPackage() {
    if (!host.importResourcePackage || form.isBusy()) return;
    form.importing.set(true);
    try { await host.importResourcePackage(); }
    catch (error) { reportTemplateFailure(options, error); }
    finally { form.importing.set(false); }
  }
  const section = (id: string, action?: () => void) => <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    <OcButton variant="ghost" label={title(id)} iconSide="right"
      icon={collapsed().includes(id) ? 'mdiChevronRight' : 'mdiChevronDown'} onPress={() => toggle(id)} style={left} />
    <View style={{ flex: 1 }} />
    {action && <OcButton iconOnly icon="mdiImport" size="sm" disabled={form.isBusy()} onPress={action}
      accessibilityLabel={t('projectTemplates.actions.' + (id === 'templates' ? 'import' : 'importResourcePackage'))} />}
  </View>;
  const group = (user: boolean) => {
    const key = user ? 'userTemplates' : 'builtinTemplates';
    const templates = () => props.templates.filter(template => (template.source === 'user') === user);
    return <View style={{ gap: 4 }}>
      {section(key)}
      {!collapsed().includes(key) && <View style={{ paddingLeft: 16, gap: 4 }}>
        {!templates().length && <OcText tone="subtle" size="sm">{t('projectTemplates.status.noUserTemplates')}</OcText>}
        {templates().map(item => <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <OcButton testID={'template:' + item.key} icon="mdiFileDocumentOutline" style={{ ...left, flex: 1 }}
            label={resolveProjectTemplateName(item, getLocale())} active={props.selectedKey === item.key}
            disabled={form.isBusy()} onPress={() => props.onSelectTemplate(item.key)} />
          {user && <OcButton iconOnly size="sm" icon="mdiTrashCanOutline" disabled={form.isBusy()}
            accessibilityLabel={t('projectTemplates.actions.delete')} onPress={() => form.deleting.set(item)} />}
        </View>)}
      </View>}
    </View>;
  };
  const sidebar = <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
    <OcButton label={shellText('返回', 'Back')} icon="mdiArrowLeft" testID="new-project-cancel"
      style={left} disabled={form.creating()} onPress={shell.closePage} />
    <View ref={shell.anchor('create-project.templates')} style={{ flex: collapsed().includes('templates') ? 0 : 1, minHeight: 28 }}>
      {section('templates', () => void form.importTemplate())}
      {!collapsed().includes('templates') && <Scroll style={{ flex: 1 }}>
        {group(false)}{group(true)}
        {!!form.deleting() && <DeleteTemplatePrompt busy={form.isBusy()} cancel={() => form.deleting.set(null)}
          confirm={() => void form.deleteTemplate()} />}
      </Scroll>}
    </View>
    <View ref={shell.anchor('create-project.packages')} style={{ flex: collapsed().includes('resourcePackages') ? 0 : 1, minHeight: 28 }}>
      {section('resourcePackages', host.importResourcePackage ? () => void importPackage() : undefined)}
      {!collapsed().includes('resourcePackages') && <Scroll style={{ flex: 1 }}>
        {section('builtinPackages')}
        {!collapsed().includes('builtinPackages') && <OcText tone="subtle" size="sm">
          {t('projectTemplates.status.noBuiltinResourcePackages')}
        </OcText>}
        {section('storedPackages')}
        {!collapsed().includes('storedPackages') && <>
          {!packages().length && <OcText tone="subtle" size="sm">{t('projectTemplates.status.noStoredResourcePackages')}</OcText>}
          {packages().map(pkg => <OcButton label={pkg.name} active={attached().includes(pkg.key)} disabled={form.isBusy()}
            icon={attached().includes(pkg.key) ? 'mdiMinus' : 'mdiPlus'} style={left}
            onPress={() => attached.set(attached().includes(pkg.key)
              ? attached().filter(key => key !== pkg.key) : [...attached(), pkg.key])} />)}
        </>}
      </Scroll>}
    </View>
  </View>;
  return <WorkbenchLayout shell={shell} sidebar={sidebar}>
    <View testID="create-project-page" style={{ flex: 1, backgroundColor: theme.color('bg-surface') }}>
      <View style={{ height: 32, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 6 }}>
        <View style={{ width: 2, height: 10, backgroundColor: theme.color('accent') }} />
        <OcText>{t('projectTemplates.title')}</OcText>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>
        <View style={{ flex: 1, padding: 24, justifyContent: 'flex-end', gap: 8 }}>
          {!!selected() && <>
            <OcText bold size="lg">{resolveProjectTemplateName(selected()!, getLocale())}</OcText>
            <OcText tone="muted">{resolveProjectTemplateDescription(selected()!, getLocale())}</OcText>
          </>}
        </View>
        <View style={{ width: 400, maxWidth: '64%', backgroundColor: theme.color('bg-glass'), padding: 16, gap: 16 }}>
          <Scroll style={{ flex: 1, minHeight: 0 }}>
            <View style={{ gap: 16 }}>
              <View ref={shell.anchor('create-project.name')} style={{ gap: 6 }}>
                <OcText>{t('projectTemplates.fields.projectName')}</OcText>
                <OcFieldInput testID="new-project-name" value={form.projectName()} maxLength={80} fullWidth
                  invalid={form.nameError()} disabled={form.isBusy()} onChange={form.projectName.set}
                  onSubmit={() => void form.create()} />
                {form.nameError() && <OcText tone="danger">{t('projectTemplates.errors.invalidProjectName')}</OcText>}
              </View>
              <View ref={shell.anchor('create-project.location')} style={{ gap: 6 }}>
                <OcText>{t('projectTemplates.fields.location')}</OcText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <OcText tone="muted" testID="new-project-parent" style={{ flex: 1 }}>
                    {form.parentPath() || t('projectTemplates.status.chooseLocation')}
                  </OcText>
                  <OcButton variant="outline" icon="mdiFolderOpenOutline" testID="new-project-browse"
                    disabled={form.isBusy()} label={t('projectTemplates.actions.browse')} onPress={() => void form.chooseParent()} />
                </View>
              </View>
              <View style={{ gap: 6 }}>
                <OcText>{t('projectTemplates.fields.target')}</OcText>
                <OcText testID="new-project-target" tone="muted">{form.preview() || '—'}</OcText>
              </View>
            </View>
          </Scroll>
          <OcButton variant="solid" block testID="new-project-create" ref={shell.anchor('create-project.submit')}
            label={form.creating() ? t('projectTemplates.status.creating') : t('projectTemplates.actions.create')}
            disabled={!form.canCreate()} onPress={() => void form.create()} />
        </View>
      </View>
    </View>
  </WorkbenchLayout>;
}

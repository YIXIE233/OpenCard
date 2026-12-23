import { cleanup, effect, platform, signal, untracked, View } from 'nsh';
import { OcButton, OcDialog, OcText } from '../../components';
import { getLocale, t } from '../../foundation';
import { useOcTheme } from '../../theme';
import { FeedbackDialog } from '../feedback';
import { LogViewer } from '../logging';
import { RemoteResourcePolicyDialog } from '../network-resources';
import {
  BUILTIN_TEMPLATES, NewProjectDialog, STANDARD_TEMPLATE_KEY, TemplateSelector, TUTORIAL_TEMPLATE_KEY,
} from '../project-templates';
import type { ProjectTemplate } from '../project-templates';
import { SettingsDialog } from '../settings';
import type { FrameProps } from './WorkbenchLayout';

function ReviewChanges(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const review = shell.review()!;
  const single = review.tabs.length === 1;
  const choices = signal(new Map<string, 'save' | 'discard'>());
  const choose = (id: string, choice: 'save' | 'discard') => {
    const next = new Map(choices()).set(id, choice);
    if (single) review.decide(next);
    else choices.set(next);
  };
  const cancel = () => review.decide();
  return <OcDialog open testID="review-changes" onRequestClose={cancel}
    title={single ? t('app.unsavedEditors.singleTitle', { name: review.tabs[0]!.title }) : t('app.unsavedEditors.titles.sessions')}
    description={t(single ? 'app.unsavedEditors.singleDirtyDescription' : 'app.unsavedEditors.description')}
    footer={<View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
      <OcButton testID="cancel-close" label={t('app.unsavedEditors.cancel')} onPress={cancel} />
      {!single && <OcButton variant="solid" label={t('app.unsavedEditors.confirm')}
        disabled={choices().size < review.tabs.length} onPress={() => review.decide(choices())} />}
    </View>}>
    {review.tabs.map(tab => <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs') }}>
      <OcText truncate style={{ flex: 1 }}>{tab.path || tab.title}</OcText>
      <OcButton testID={'discard:' + tab.id} active={choices().get(tab.id) === 'discard'} label={t('app.unsavedEditors.singleDiscard')}
        onPress={() => choose(tab.id, 'discard')} />
      <OcButton testID={'save:' + tab.id} active={choices().get(tab.id) === 'save'} variant="solid"
        label={t('app.unsavedEditors.singleSave')} onPress={() => choose(tab.id, 'save')} />
    </View>)}
  </OcDialog>;
}

function ProjectDialog(props: FrameProps) {
  const { shell } = props;
  const { store, bridge, tutorials } = shell;
  const host = bridge.templates;
  const catalog = signal<readonly ProjectTemplate[]>(BUILTIN_TEMPLATES);
  const selected = signal(STANDARD_TEMPLATE_KEY);
  const close = () => {
    if (tutorials.session()?.tutorialId === 'welcome') tutorials.exit();
    shell.dialog.set(null);
  };
  function select(key: string) {
    selected.set(key);
  }
  effect(() => {
    const session = tutorials.session();
    if (session?.tutorialId === 'welcome' && session.step.id === 'template' && selected() === TUTORIAL_TEMPLATE_KEY) {
      untracked(() => tutorials.completeStep('welcome', 'template', session.run));
    }
  });
  if (!host) {
    return <OcDialog open title={t('projectTemplates.catalogLabel')} onRequestClose={close}>
      <TemplateSelector templates={catalog()} selectedKey={selected()} onSelect={select} />
      <OcText tone="muted">{t('app.shell.space.comingSoon')}</OcText>
    </OcDialog>;
  }
  let disposed = false;
  cleanup(() => { disposed = true; });
  void shell.run(async () => {
    const { templates, warnings } = await host.loadCatalog();
    if (disposed) return;
    const merged = new Map(BUILTIN_TEMPLATES.map(item => [item.key, item]));
    for (const item of templates) merged.set(item.key, item);
    catalog.set([...merged.values()]);
    for (const warning of warnings) shell.notifications.notifyWarning(warning.reason);
  });
  return <NewProjectDialog open host={host} templates={catalog()} selectedKey={selected()} anchor={shell.anchor}
    onSelectTemplate={select} initialParentPath={store.state().projects.lastParentPath}
    onParentChosen={lastParentPath => store.updateProjects({ lastParentPath })}
    onTemplateDeleted={item => {
      catalog.set(catalog().filter(existing => existing.key !== item.key));
      if (item.key === selected()) select(STANDARD_TEMPLATE_KEY);
    }}
    onTemplateImported={item => {
      catalog.set([...catalog().filter(existing => existing.key !== item.key), item]);
      select(item.key);
    }}
    onError={message => shell.fail(message)} onRequestClose={close}
    onCreated={async project => {
      const run = tutorials.session()?.run;
      await shell.openProject(project.path);
      if (store.project() !== project.path) return;
      if (run !== undefined) {
        for (const step of ['overview', 'template', 'packages', 'name', 'location']) tutorials.completeStep('welcome', step, run);
        if (tutorials.completeStep('welcome', 'create-project', run)) {
          shell.notifications.notifySuccess(t('tutorial.createProject.completed'));
        }
      }
      if (project.entry) await shell.openFile(project.entry);
      if (selected() === TUTORIAL_TEMPLATE_KEY) tutorials.start('blueprint');
    }} />;
}

export function ShellDialogs(props: FrameProps) {
  const { shell } = props;
  const { dialog, bridge, store } = shell;
  const close = () => dialog.set(null);
  const settings = () => store.state().settings;
  const feedback = bridge.feedback;
  const settingsPage = (): 'about' | 'updates' | 'general' => {
    const key = dialog();
    return key === 'updates' || key === 'about' ? key : 'general';
  };
  return <>
    {shell.review() && <ReviewChanges shell={shell} />}
    {(dialog() === 'settings' || dialog() === 'about' || dialog() === 'updates') &&
      <SettingsDialog open initialPage={settingsPage()} value={settings()} onChange={store.updateSettings}
        onClose={close} ports={{ ...bridge.settings, materialAvailable: shell.materialAvailable(), projectOpen: !!store.project(),
          seenTutorials: store.state().seenTutorials.map(id => ({ id, title: t(shell.tutorials.definitions[id]?.title ?? id) })),
          forgetTutorial: store.forgetTutorial,
          onOpenExternal: target => {
            if (target === 'feedback' || target === 'history') shell.command(target);
            else bridge.settings?.onOpenExternal?.(target);
          } }} />}
    {(dialog() === 'new' || dialog() === 'templates') && <ProjectDialog shell={shell} />}
    {dialog() === 'network' && <RemoteResourcePolicyDialog open onRequestClose={close}
      policy={{ mode: settings().networkMode, allowedHosts: settings().allowedHosts }}
      onSave={policy => {
        const allowedHosts = policy.mode === 'allowlist' ? [...policy.allowedHosts] : settings().allowedHosts;
        store.updateSettings({ ...settings(), networkMode: policy.mode, allowedHosts });
        close();
      }} />}
    {dialog() === 'logs' && <OcDialog open title={t('app.problems.outputTab')} onRequestClose={close} size="lg">
      <LogViewer onCopyEntry={(_, value) => bridge.copyText?.(value)} />
    </OcDialog>}
    <FeedbackDialog open={dialog() === 'feedback' || dialog() === 'history'} configured={feedback?.configured ?? false}
      activePage={dialog() === 'history' ? 'history' : 'submit'} developerMode={feedback?.developerMode}
      environment={{ platform: platform.os, appVersion: '0.5.0', locale: getLocale() }}
      history={feedback?.history} diagnostics={feedback?.diagnostics} onRequestClose={close}
      onPageChange={page => shell.dialog.set(page === 'history' ? 'history' : 'feedback')}
      onSubmit={async submission => {
        if (!feedback) throw new Error(t('app.feedback.unavailable'));
        return feedback.onSubmit(submission);
      }} />
  </>;
}

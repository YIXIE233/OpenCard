import { cleanup, effect, platform, Scroll, signal, untracked, View } from 'nsh';
import { OcButton, OcDialog, OcText } from '../../components';
import { getLocale, t } from '../../foundation';
import { useOcTheme } from '../../theme';
import { FeedbackDialog } from '../feedback';
import { LogViewer } from '../logging';
import { RemoteResourcePolicyDialog } from '../network-resources';
import {
  BUILTIN_TEMPLATES, STANDARD_TEMPLATE_KEY, TemplateSelector, TUTORIAL_TEMPLATE_KEY,
} from '../project-templates';
import type { ProjectTemplate } from '../project-templates';
import { SettingsDialog } from '../settings';
import { AboutPage, ReleaseNotes } from '../settings/UpdatesAboutPage';
import { OPEN_CARD_VERSION } from '../settings/releaseNotes';
import { shellText, WorkbenchLayout } from './WorkbenchLayout';
import type { FrameProps } from './WorkbenchLayout';
import { CreateProjectPage } from './CreateProjectPage';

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
    description={t(!single ? 'app.unsavedEditors.description' :
      review.tabs[0]!.path ? 'app.unsavedEditors.singleDirtyDescription' : 'app.unsavedEditors.singleDraftDescription')}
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

export function ProjectRoute(props: FrameProps) {
  const { shell } = props;
  const { store, bridge, tutorials } = shell;
  const host = bridge.templates;
  const catalog = signal<readonly ProjectTemplate[]>(BUILTIN_TEMPLATES);
  const selected = signal(STANDARD_TEMPLATE_KEY);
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
    return <WorkbenchLayout shell={shell} sidebar={<View>
      <OcButton icon="mdiArrowLeft" label={shellText('返回', 'Back')} testID="new-project-cancel" onPress={shell.closePage} />
      <TemplateSelector templates={catalog()} selectedKey={selected()} onSelect={select} />
    </View>}>
      <View testID="create-project-page"><OcText tone="muted">{t('app.shell.space.comingSoon')}</OcText></View>
    </WorkbenchLayout>;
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
  return <CreateProjectPage shell={shell} host={host} templates={catalog()} selectedKey={selected()}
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
    onError={message => shell.fail(message)}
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

function ReleaseNotesDialog(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const settings = shell.bridge.settings;
  const close = () => shell.closeReleaseNotes();
  return <OcDialog open testID="release-notes-dialog" title={t('app.about.releaseNotes')} size="lg"
    onRequestClose={close} footer={<View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
      {settings?.updateAvailableVersion && settings.onDownloadUpdate && <OcButton variant="solid" icon="mdiDownload"
        label={t('app.updater.available', { version: settings.updateAvailableVersion })}
        onPress={() => settings.onDownloadUpdate?.()} />}
      <OcButton variant="soft" label={t('app.updater.releaseNotesClose')} onPress={close} />
    </View>}>
    <Scroll style={{ maxHeight: 560 }}>
      <View style={{ flexDirection: 'column', gap: theme.number('space-md'), padding: theme.number('space-sm') }}>
        <OcText numeric bold>{t('app.about.version', { version: OPEN_CARD_VERSION })}</OcText>
        <ReleaseNotes source={settings?.releaseNotes} />
      </View>
    </Scroll>
  </OcDialog>;
}

export function ShellDialogs(props: FrameProps) {
  const { shell } = props;
  const { dialog, bridge, store } = shell;
  const close = () => dialog.set(null);
  const settings = () => store.state().settings;
  const feedback = bridge.feedback;
  return <>
    {shell.releaseNotesOpen() && <ReleaseNotesDialog shell={shell} />}
    {shell.review() && <ReviewChanges shell={shell} />}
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

export function SettingsRoute(props: FrameProps & { page: 'general' | 'about' }) {
  const { shell } = props;
  const { bridge, store } = shell;
  const theme = useOcTheme();
  if (props.page === 'about') return <WorkbenchLayout shell={shell} sidebar={
    <OcButton icon="mdiArrowLeft" testID="about-back" label={shellText('返回', 'Back')}
      style={{ justifyContent: 'flex-start' }} onPress={shell.closePage} />}>
    <View style={{ flex: 1, backgroundColor: theme.color('bg-surface') }}>
      <View style={{ height: 32, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 6 }}>
        <View style={{ width: 2, height: 10, backgroundColor: theme.color('accent') }} />
        <OcText>{t('app.about.title')}</OcText>
      </View>
      <Scroll style={{ flex: 1, minHeight: 0 }}>
        <View style={{ alignItems: 'center' }}>
          <View style={{ maxWidth: 720, width: '100%', padding: 16, paddingTop: 48 }}>
            <AboutPage value={store.state().settings} patch={() => {}} focusKey="" back={shell.closePage}
              ports={{ ...bridge.settings, onOpenExternal: target => {
                if (target === 'feedback' || target === 'history') shell.command(target);
                else bridge.settings?.onOpenExternal?.(target);
              } }} />
          </View>
        </View>
      </Scroll>
    </View>
  </WorkbenchLayout>;
  return <SettingsDialog fullPage open initialPage={props.page} value={store.state().settings}
    renderPage={(sidebar, content) => <WorkbenchLayout shell={shell} sidebar={sidebar}>{content}</WorkbenchLayout>}
    onSave={async () => {
      try { await store.flush(); }
      catch (error) { shell.fail(error); return false; }
    }}
    onChange={store.updateSettings} onClose={shell.closePage}
    ports={{ ...bridge.settings, materialAvailable: shell.materialAvailable(), projectOpen: !!store.project(),
      onResetProjectWorkspace: bridge.settings?.onResetProjectWorkspace && !shell.busy() ? shell.resetProjectWorkspace : undefined,
      onAdaptProject: bridge.settings?.onAdaptProject && !shell.busy()
        ? () => shell.exclusive(() => store.project() ? bridge.settings?.onAdaptProject?.() : undefined) : undefined,
      seenTutorials: store.state().seenTutorials.map(id => ({ id, title: t(shell.tutorials.definitions[id]?.title ?? id) })),
      forgetTutorial: store.forgetTutorial,
      onOpenExternal: target => {
        if (target === 'feedback' || target === 'history') shell.command(target);
        else bridge.settings?.onOpenExternal?.(target);
      },
      updateAvailableVersion: bridge.settings?.updateAvailableVersion,
      checkingUpdates: bridge.settings?.checkingUpdates,
      updateMessage: bridge.settings?.updateMessage,
      releaseNotes: bridge.settings?.releaseNotes,
    }} />;
}

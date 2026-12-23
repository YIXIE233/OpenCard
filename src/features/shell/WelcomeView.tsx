import { computed, effect, Scroll, shadersAvailable, signal, View } from 'nsh';
import type { ViewRef } from 'nsh';
import {
  OcButton, OcContextMenu, OcIcon, OcPhaseImage, OcText, useOcContextMenu, WelcomeCoverWall, WelcomeGravityField,
} from '../../components';
import { t } from '../../foundation';
import { useOcTheme } from '../../theme';
import type { RecentProject } from '../app-state';
import { shellText, WorkbenchLayout } from './WorkbenchLayout';
import type { FrameProps } from './WorkbenchLayout';

interface WelcomeSelection {
  selected(): string;
  select(path: string): void;
  hover(path: string): void;
  projects(): (RecentProject & { available?: boolean })[];
}
function RecentProjects(props: FrameProps & { selection: WelcomeSelection }) {
  const { shell, selection } = props;
  const theme = useOcTheme();
  const menu = useOcContextMenu();
  const refs = new Map<string, ViewRef>();
  const activate = (project: RecentProject & { available?: boolean }) => {
    if (project.available !== false) void shell.openProject(project.path);
    else void shell.openProject(undefined, project.path);
  };
  const pinLabel = (pinned: boolean) => pinned ? shellText('取消置顶', 'Unpin') : shellText('置顶', 'Pin');
  const row = (project: RecentProject & { available?: boolean }) => {
    const path = project.path;
    const select = () => selection.select(path);
    const active = () => selection.selected() === path;
    const menuItems = () => [
      { key: 'open', title: t('sidebar.openRecentProject'), disabled: project.available === false },
      { key: 'pin', title: pinLabel(project.pinned) },
      { key: 'relocate', title: t('sidebar.relocateRecentProject'), disabled: !shell.bridge.chooseFolder },
      { key: 'reveal', title: t('sidebar.fileActions.reveal'), disabled: !shell.bridge.reveal },
      { key: 'remove', title: t('sidebar.removeRecentProject') },
    ];
    const choose = (key: string) => {
      if (key === 'open') activate(project);
      if (key === 'pin') shell.store.pinRecentProject(path, !project.pinned);
      if (key === 'relocate') void shell.openProject(undefined, path);
      if (key === 'reveal') void shell.run(() => shell.bridge.reveal?.(path));
      if (key === 'remove') { shell.store.forgetRecentProject(path); selection.select(''); selection.hover(''); }
    };
    return <View testID={'recent:' + path} role="button" accessibilityLabel={project.name}
      ref={node => { if (node) refs.set(path, node); else refs.delete(path); }}
      focusable onFocus={select} onMouseEnter={() => selection.hover(path)} onMouseLeave={() => selection.hover('')}
      onPress={event => { select(); if (event.clickCount >= 2) activate(project); }}
      onContextMenu={event => menu.trigger(event, menuItems, choose)}
      captureKeys={['up', 'down', 'home', 'end', 'enter', 'space', 'shift+f10']}
      onKeyDown={event => {
        const list = selection.projects();
        const index = list.findIndex(item => item.path === path);
        if (event.key === 'Enter') activate(project);
        else if (event.key === 'F10') menu.triggerAt(refs.get(path) ?? null, menuItems, choose);
        else {
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1
            : index + (event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0);
          const item = list[(next + list.length) % list.length];
          if (item) refs.get(item.path)?.focus();
        }
      }}
      hoverStyle={{ backgroundColor: theme.color('bg-hover') }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'), padding: theme.number('space-xs'),
        borderRadius: theme.number('radius-control'), backgroundColor: active() ? theme.color('bg-active') : undefined }}>
      <OcIcon name={project.available === false ? 'mdiFolderAlertOutline' : 'mdiFolderOutline'} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <OcText truncate tone={project.available === false ? 'muted' : 'default'}>{project.name}</OcText>
        <OcText truncate size="xs" tone="subtle">{path}</OcText>
      </View>
      <OcButton iconOnly icon={project.pinned ? 'mdiPin' : 'mdiPinOutline'} size="sm" active={project.pinned}
        accessibilityLabel={pinLabel(project.pinned)} onPress={() => choose('pin')} />
      <OcButton iconOnly icon="mdiChevronRight" size="sm" accessibilityLabel={t('sidebar.openRecentProject')}
        testID={'open-recent:' + path} onPress={() => activate(project)} />
    </View>;
  };
  return <>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <OcText bold truncate style={{ flex: 1 }}>{t('sidebar.recentProjects')}</OcText>
      <OcButton iconOnly icon="mdiFolderPlusOutline" accessibilityLabel={t('app.menu.newProject')} onPress={() => shell.command('new')} />
      <OcButton iconOnly icon="mdiFolderOpenOutline" accessibilityLabel={t('sidebar.openProject')}
        onPress={() => shell.command('open-project')} />
    </View>
    <Scroll style={{ flex: 1 }}>
      {selection.projects().map(row)}
      {!selection.projects().length && <OcText tone="subtle">{t('sidebar.noRecentProjects')}</OcText>}
    </Scroll>
    <OcButton block variant="outline" icon="mdiFileMultipleOutline" testID="open-template"
      label={t('projectTemplates.catalogLabel')} onPress={() => shell.command('templates')} />
    <OcContextMenu menu={menu} />
  </>;
}

export function WelcomeView(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const selected = signal('');
  const hovered = signal('');
  const drift = signal({ x: 0, y: 0 });
  let size = { width: 1, height: 1 };
  const projects = computed(() => shell.store.recent().map(p => ({ ...p, ...shell.snapshots().get(p.path) })));
  const covers = computed(() => projects().flatMap(p => p.available === false || !p.cover ? [] : [{ projectKey: p.path, src: p.cover }]));
  const emphasized = computed(() => covers().find(p => p.projectKey === (hovered() || selected()))?.projectKey);
  const settings = () => shell.store.state().settings;
  const visible = () => settings().showWelcomeBackground;
  const selection = { projects, selected, select: selected.set, hover: hovered.set };
  effect(() => {
    const recent = shell.store.recent();
    if (recent.length) void shell.refreshRecent();
  });
  return <WorkbenchLayout shell={shell} sidebar={<RecentProjects shell={shell} selection={selection} />}>
    <View testID="welcome" accessibilityLabel={t('app.welcome.title')}
      onLayout={event => { size = event.bounds.size; }}
      onMouseMove={({ position }) => {
        if (visible() && shadersAvailable() && !theme.reduced() && size.width && size.height) {
          drift.set({ x: 20 * (position.x / size.width - 0.5), y: 20 * (position.y / size.height - 0.5) });
        }
      }}
      onMouseLeave={() => drift.set({ x: 0, y: 0 })} style={{
      flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', padding: theme.number('space-lg'),
    }}>
      {visible() && <View testID={'welcome-wall:' + (emphasized() ?? '')}
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, pointerEvents: 'none', overflow: 'hidden' }}>
        <WelcomeCoverWall testID="welcome-covers" covers={covers()} highlightKeys={emphasized() ? [emphasized()!] : []} />
        <WelcomeGravityField testID="welcome-gravity" style={{
          opacity: shadersAvailable() ? 1 : 0.75,
          transform: [{ translateX: drift().x }, { translateY: drift().y }],
        }} />
      </View>}
      <View style={{ alignItems: 'center', gap: theme.number('space-xs'), maxWidth: '100%' }}>
        <OcPhaseImage testID="welcome-logo" alt="OpenCard" logo style={{ width: 72, height: 72, marginBottom: theme.number('space-xs') }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs') }}>
          <OcText bold size="lg">{t('app.welcome.prefix')}</OcText>
          <OcPhaseImage testID="welcome-wordmark" alt="OpenCard" logo={false} durationMs={12000} direction="reverse"
            style={{ width: 99, height: 33 }} />
        </View>
        <OcText tone="muted" style={{ maxWidth: 360, textAlign: 'center' }}>{t('app.welcome.subtitle')}</OcText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center',
          gap: theme.number('space-xs'), marginTop: theme.number('space-sm') }}>
          <OcButton testID="welcome-new" ref={shell.anchor('welcome.new-project')} icon="mdiPlus" variant="solid" size="lg"
            label={t('app.menu.newProject')} onPress={() => shell.command('new')} />
          <OcButton testID="welcome-open" icon="mdiFolderOpenOutline" variant="outline" size="lg"
            label={t('sidebar.openProject')} onPress={() => shell.command('open-project')} />
          {shell.bridge.openTutorial && <OcButton testID="welcome-tutorial" icon="mdiSchoolOutline" variant="outline" size="lg"
            label={shellText('体验教程', 'Try tutorial')} onPress={() => void shell.run(() => shell.bridge.openTutorial?.())} />}
        </View>
      </View>
      <OcButton testID="welcome-background" iconOnly icon="mdiPanoramaVariantOutline" variant={visible() ? 'soft' : 'ghost'}
        accessibilityLabel={t('app.welcome.backgroundToggle')} accessibilityState={{ selected: visible() }}
        style={{ position: 'absolute', left: theme.number('space-md'), bottom: theme.number('space-md') }}
        onPress={() => shell.store.updateSettings({ ...settings(), showWelcomeBackground: !visible() })} />
    </View>
  </WorkbenchLayout>;
}

import { signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { OcButton, OcResizeHandle, OcText } from '../../components';
import { getLocale, t } from '../../foundation';
import { useOcTheme } from '../../theme';
import { MAX_SIDEBAR_WIDTH, SIDEBAR_COLLAPSE_THRESHOLD } from '../app-state';
import type { ShellController } from './controller';
import type { ShellCommand } from './ports';

export function shellText(zh: string, en: string) {
  return getLocale() === 'zh-CN' ? zh : en;
}
export interface FrameProps { shell: ShellController }

export function SpaceRail(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const action = (key: ShellCommand, icon: string, label: string, disabled = false) =>
    <View ref={key === 'collaboration' ? shell.anchor('shell.collaboration') : undefined}
      tooltip={<View style={{ padding: 6, backgroundColor: theme.color('bg-raised') }}>
        <OcText size="sm">{t(label)}</OcText>
      </View>}>
      <OcButton iconOnly icon={icon} size="lg" active={shell.route() === key || shell.dialog() === key}
        testID={'rail-' + key} accessibilityLabel={t(label)} disabled={disabled} onPress={() => shell.command(key)} />
    </View>;
  return <View ref={shell.anchor('shell.navigation')} accessibilityLabel={t('app.shell.space.navigation')}
    style={{ alignItems: 'center', paddingHorizontal: theme.number('space-xs'), gap: theme.number('space-xs') }}>
    {action('welcome', 'mdiHumanGreeting', 'app.shell.space.welcome')}
    {action('workbench', 'mdiFileMultipleOutline', 'app.shell.space.workbench')}
    {action('collaboration', 'mdiSourceBranch', 'app.shell.space.collaboration',
      !shell.ports.navigate && !shell.highlights('shell.collaboration'))}
    {action('export', 'mdiExport', 'app.shell.space.export', !shell.ports.navigate)}
    <View style={{ flex: 1 }} />
    {action('tutorial', 'mdiHelpCircleOutline', 'settings.cards.tutorials')}
    {action('settings', 'mdiCogOutline', 'settings.title')}
  </View>;
}

export function WorkbenchLayout(props: FrameProps & { sidebar: JSX.Element; children?: JSX.Element }) {
  const shell = props.shell;
  const theme = useOcTheme();
  const width = signal<number | undefined>(undefined);
  const sidebarWidth = () => width() ?? shell.layout().sidebarWidth;
  return <View style={{ flex: 1, flexDirection: 'row', minHeight: 0, paddingVertical: theme.number('space-xs') }}>
    <SpaceRail shell={shell} />
    {shell.sidebarVisible() && <View testID="shell-sidebar" ref={shell.anchor('shell.sidebar')}
      style={{ flexDirection: 'row', width: sidebarWidth(), minHeight: 0, overflow: 'hidden' }}>
      <View style={{ flex: 1, minWidth: 0, padding: theme.number('space-xs'), gap: theme.number('space-xs'),
        backgroundColor: theme.color('bg-surface'), borderRadius: theme.number('radius-surface') }}>
        {props.sidebar}
      </View>
      <OcResizeHandle testID="sidebar-resize" orientation="vertical" minimum={SIDEBAR_COLLAPSE_THRESHOLD}
        maximum={MAX_SIDEBAR_WIDTH} value={sidebarWidth()} label={t('app.shell.resizeSidebar')}
        onUpdateValue={width.set} onResizeCancel={() => width.set(undefined)}
        onResizeEnd={e => { shell.store.resizeSidebar(e.value); width.set(undefined); }} />
    </View>}
    <View ref={shell.anchor('shell.content')} style={{ flex: 1, minWidth: 0, minHeight: 0,
      marginRight: theme.number('space-xs'), overflow: 'hidden', borderRadius: theme.number('radius-surface') }}>
      {props.children}
    </View>
  </View>;
}

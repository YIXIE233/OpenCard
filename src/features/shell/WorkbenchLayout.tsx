import { computed, signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { OcButton, OcResizeHandle, OcText } from '../../components';
import { getLocale, t } from '../../foundation';
import { useOcTheme } from '../../theme';
import { hairline } from '../../theme/ThemeProvider';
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
  const selected = () => ['about', 'create-project'].includes(shell.route()) ? shell.returnRoute() : shell.route();
  const action = (key: ShellCommand, icon: string, label: string, disabled = false) =>
    <View ref={key === 'collaboration' ? shell.anchor('shell.collaboration') : undefined}
      tooltip={<View style={{ padding: 6, backgroundColor: theme.color('bg-raised') }}>
        <OcText size="sm">{t(label)}</OcText>
      </View>}>
      <OcButton iconOnly icon={icon} size="lg" style={{ width: 36, height: 36, borderWidth: 0 }}
        active={selected() === key} iconTone={selected() === key ? 'accent' : 'muted'}
        testID={'rail-' + key} accessibilityLabel={t(label)} disabled={disabled} onPress={() => shell.command(key)} />
    </View>;
  return <View ref={shell.anchor('shell.navigation')} accessibilityLabel={t('app.shell.space.navigation')}
    style={{ alignItems: 'center', padding: 6, width: 48, gap: 6, backgroundColor: theme.color('bg-surface'),
      borderTopRightRadius: 12, borderBottomRightRadius: 12 }}>
    {action('welcome', 'mdiHumanGreeting', 'app.shell.space.welcome')}
    {action('workbench', 'mdiPencilRuler', 'app.shell.space.workbench')}
    {!!shell.store.project() && action('collaboration', 'mdiAccountGroup', 'app.shell.space.collaboration')}
    {!!shell.store.project() && action('export', 'mdiPrinter', 'app.shell.space.export', !shell.ports.navigate && !shell.ports.exportPage)}
    {action('test', 'mdiCheckerboard', 'app.shell.space.test')}
    <View style={{ flex: 1 }} />
    {action('market', 'mdiStorefront', 'app.shell.space.market')}
    {action('settings', 'mdiCog', 'settings.title')}
  </View>;
}

export function WorkbenchLayout(props: FrameProps & { sidebar: JSX.Element; children?: JSX.Element }) {
  const shell = props.shell;
  const theme = useOcTheme();
  const width = signal<number | undefined>(undefined);
  const sidebarWidth = () => width() ?? shell.layout().sidebarWidth;
  // Workspace writes (e.g. expanding a list for search) must not remount the sidebar.
  const visible = computed(() => shell.sidebarVisible());
  return <View style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>
    <SpaceRail shell={shell} />
    {visible() && props.sidebar != null && <View testID="shell-sidebar" ref={shell.anchor('shell.sidebar')}
      style={{ flexDirection: 'row', width: sidebarWidth(), minHeight: 0, overflow: 'hidden' }}>
      <View style={{ flex: 1, minWidth: 0, padding: theme.number('space-sm'), gap: 4 }}>
        {props.sidebar}
      </View>
      <OcResizeHandle testID="sidebar-resize" appearance="gradient" orientation="vertical" minimum={SIDEBAR_COLLAPSE_THRESHOLD}
        style={{ position: 'absolute', right: 0, top: 0, width: (theme.number('space-sm') + theme.number('space-2xs')) / 2 }}
        maximum={MAX_SIDEBAR_WIDTH} value={sidebarWidth()} label={t('app.shell.resizeSidebar')}
        onUpdateValue={width.set} onResizeCancel={() => width.set(undefined)}
        onResizeEnd={e => { shell.store.resizeSidebar(e.value); width.set(undefined); }} />
    </View>}
    <View ref={shell.anchor('shell.content')} style={{ flex: 1, minWidth: 0, minHeight: 0,
      backgroundColor: theme.color('bg-surface'), borderLeftWidth: hairline(), borderLeftColor: theme.staticColor('border-muted'),
      overflow: 'hidden', borderTopLeftRadius: visible() ? 12 : 0, borderBottomLeftRadius: visible() ? 12 : 0 }}>
      {props.children}
    </View>
  </View>;
}

import { computed, createAnimatedValue, effect, LayoutAnimation, signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { OcButton, OcResizeHandle, OcText } from '../../components';
import { getLocale, t } from '../../foundation';
import { useOcTheme } from '../../theme';
import { hairline } from '../../theme/ThemeProvider';
import { OcMotion } from '../../theme/OcMotion';
import { MAX_SIDEBAR_WIDTH, SIDEBAR_COLLAPSE_THRESHOLD } from '../app-state';
import type { ShellController } from './controller';
import type { ShellCommand } from './ports';

export function shellText(zh: string, en: string) {
  return getLocale() === 'zh-CN' ? zh : en;
}
export interface FrameProps { shell: ShellController }

type RailGroup = 'primary' | 'secondary';
type RailItem = { key: ShellCommand; icon: string; label: string; group?: RailGroup; requiresProject?: boolean };

const railItems: readonly RailItem[] = [
  { key: 'welcome', icon: 'mdiHumanGreeting', label: 'app.shell.space.welcome' },
  { key: 'workbench', icon: 'mdiPencilRuler', label: 'app.shell.space.workbench' },
  { key: 'collaboration', icon: 'mdiAccountGroup', label: 'app.shell.space.collaboration', requiresProject: true },
  { key: 'export', icon: 'mdiPrinter', label: 'app.shell.space.export', requiresProject: true },
  { key: 'test', icon: 'mdiCheckerboard', label: 'app.shell.space.test' },
  { key: 'market', icon: 'mdiStorefront', label: 'app.shell.space.market', group: 'secondary' },
  { key: 'settings', icon: 'mdiCog', label: 'settings.title', group: 'secondary' },
];

function SpaceRailItem(props: FrameProps & { item: RailItem; available: () => boolean; selected: () => boolean; disabled: boolean }) {
  const { shell, item } = props;
  const theme = useOcTheme();
  const opacity = createAnimatedValue(props.available() ? 1 : 0);
  effect(() => {
    const visible = props.available();
    const duration = theme.duration(theme.number('duration-layout'));
    if (!duration) { opacity.set(visible ? 1 : 0); return; }
    void opacity.timing(visible ? 1 : 0, { duration, easing: OcMotion.ease });
  });
  const visible = () => props.available();
  return <View ref={item.key === 'collaboration' ? shell.anchor('shell.collaboration') : undefined}
    importantForAccessibility={visible() ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!visible()}
    style={{ width: theme.number('size-lg'), height: visible() ? theme.number('size-lg') : 0,
      marginBottom: visible() ? theme.number('space-xs') : 0, overflow: 'hidden', opacity }}>
    <View tooltip={<View style={{ padding: 6, backgroundColor: theme.color('bg-raised') }}>
      <OcText size="sm">{t(item.label)}</OcText>
    </View>}>
      <OcButton iconOnly icon={item.icon} size="lg" style={{ width: 36, height: 36, borderWidth: 0 }}
        active={props.selected()} iconTone={props.selected() ? 'accent' : 'muted'}
        testID={'rail-' + item.key} accessibilityLabel={t(item.label)} accessibilityState={{ selected: props.selected() }}
        disabled={props.disabled || !visible()} onPress={() => shell.command(item.key)} />
    </View>
  </View>;
}

export function SpaceRail(props: FrameProps) {
  const { shell } = props;
  const theme = useOcTheme();
  const selected = () => ['about', 'create-project'].includes(shell.route()) ? shell.returnRoute() : shell.route();
  // The source shell transitions rail items in the same commit that opens or closes a project.
  let projectPresent = !!shell.store.project();
  effect(() => {
    const next = !!shell.store.project();
    if (next !== projectPresent) {
      const duration = theme.duration(theme.number('duration-layout'));
      if (duration) LayoutAnimation.configureNext({
        duration,
        create: { duration, type: 'bezier', bezier: [0.2, 0, 0, 1] },
        update: { duration, type: 'bezier', bezier: [0.2, 0, 0, 1] },
        delete: { duration, type: 'bezier', bezier: [0.2, 0, 0, 1] },
      });
      projectPresent = next;
    }
  });
  const action = (item: RailItem) => <SpaceRailItem shell={shell} item={item}
    available={() => !item.requiresProject || !!shell.store.project()} selected={() => selected() === item.key}
    disabled={item.key === 'export' && !shell.ports.navigate && !shell.ports.exportPage} />;
  const group = (key: RailGroup) => railItems.filter(item => (item.group ?? 'primary') === key);
  return <View ref={shell.anchor('shell.navigation')} accessibilityLabel={t('app.shell.space.navigation')}
    style={{ alignItems: 'center', width: 48, backgroundColor: theme.color('bg-surface'),
      borderTopRightRadius: 12, borderBottomRightRadius: 12 }}>
    <View style={{ paddingTop: theme.number('space-xs'), paddingHorizontal: theme.number('space-xs') }}>
      {group('primary').map(action)}
    </View>
    <View style={{ flex: 1 }} />
    <View style={{ paddingTop: theme.number('space-xs'), paddingHorizontal: theme.number('space-xs') }}>
      {group('secondary').map(action)}
    </View>
  </View>;
}

export function WorkbenchLayout(props: FrameProps & { sidebar: JSX.Element; children?: JSX.Element }) {
  const shell = props.shell;
  const theme = useOcTheme();
  const width = signal<number | undefined>(undefined);
  const sidebarWidth = () => width() ?? shell.layout().sidebarWidth;
  // Workspace writes (e.g. expanding a list for search) must not remount the sidebar.
  const visible = computed(() => shell.sidebarVisible());
  const opacity = createAnimatedValue(visible() ? 1 : 0);
  let wasVisible = visible();
  effect(() => {
    const next = visible();
    if (next === wasVisible) return;
    const layoutDuration = theme.duration(theme.number('duration-layout'));
    if (layoutDuration) LayoutAnimation.configureNext({
      duration: layoutDuration,
      update: { duration: layoutDuration, type: 'bezier', bezier: [0.2, 0, 0, 1] },
    });
    const fadeDuration = theme.duration(theme.number('duration'));
    if (!fadeDuration) opacity.set(next ? 1 : 0);
    else void opacity.timing(next ? 1 : 0, { duration: fadeDuration, easing: OcMotion.ease });
    wasVisible = next;
  });
  return <View style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>
    <SpaceRail shell={shell} />
    {props.sidebar != null && <View testID="shell-sidebar" ref={shell.anchor('shell.sidebar')}
      importantForAccessibility={visible() ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!visible()}
      style={{ flexDirection: 'row', width: visible() ? sidebarWidth() : 0, minWidth: 0, minHeight: 0,
        flexShrink: 0, overflow: 'hidden', opacity, pointerEvents: visible() ? 'auto' : 'none' }}>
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

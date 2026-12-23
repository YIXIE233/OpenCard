import { cleanup, linkedSignal, Scroll, signal, View, windowSize } from 'nsh';
import type { JSX, ScrollRef, ViewRef } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { OcDialog } from '../../components/standard/OcDialog';
import { OcRow } from '../../components/standard/OcRow';
import { AppearancePage } from './AppearancePage';
import { AppearancePreview } from './AppearancePreview';
import { GeneralPage } from './GeneralPage';
import { NetworkPage, StoragePage } from './StorageNetworkPage';
import { patchSettings } from './model';
import type { SettingsCategoryKey, SettingsPorts, SettingsState } from './model';
import { langText, SettingsRows } from './rows';
import { AboutPage, UpdatesPage } from './UpdatesAboutPage';
import { VersionControlPage } from './VersionControlPage';
import { WorkspacePage } from './WorkspacePage';

export interface SettingsDialogProps {
  open: boolean;
  initialPage?: SettingsCategoryKey;
  value: SettingsState;
  onChange: (value: SettingsState) => void;
  onClose: () => void;
  ports?: SettingsPorts;
  /** Render inside the shell page stack instead of a modal. */
  fullPage?: boolean;
  renderPage?: (sidebar: JSX.Element, content: JSX.Element) => JSX.Element;
  onSave?: () => Promise<void | boolean>;
}

interface CategoryDef {
  key: SettingsCategoryKey;
  icon: string;
  labelKey: string;
  zh: string;
  en: string;
}

const CATEGORIES: readonly CategoryDef[] = [
  { key: 'general', icon: 'mdiCogOutline', labelKey: 'settings.categories.general', zh: '常规', en: 'General' },
  { key: 'appearance', icon: 'mdiPaletteOutline', labelKey: 'settings.categories.appearance', zh: '外观', en: 'Appearance' },
  { key: 'workspace', icon: 'mdiPencilRulerOutline', labelKey: 'settings.categories.workspace', zh: '工作区', en: 'Workspace' },
  { key: 'versionControl', icon: 'mdiAccountGroupOutline', labelKey: 'settings.categories.versionControl',
    zh: '协作', en: 'Version control' },
];

interface SearchEntry {
  page: SettingsCategoryKey;
  focusKey: string;
  zh: string;
  en: string;
}

/** Search index: every row worth jumping to, with page + focus pulse target. */
const SEARCH_INDEX: readonly SearchEntry[] = [
  { page: 'general', focusKey: 'language', zh: '语言', en: 'Language' },
  { page: 'general', focusKey: 'tipsEnabled', zh: '显示小贴士', en: 'Tips' },
  { page: 'general', focusKey: 'seenTutorials', zh: '看过的教程', en: 'Seen tutorials' },
  { page: 'general', focusKey: 'dragHints', zh: '拖动提示', en: 'Drag hints' },
  { page: 'appearance', focusKey: 'theme', zh: '主题 深色 浅色 跟随系统', en: 'Theme dark light system' },
  ...(['dark', 'light'] as const).flatMap(id => [
    ['--oc-accent', '主题色', 'Accent color'], ['--oc-bg-base', '背景色', 'Background color'],
    ['--oc-fg-default', '前景色', 'Foreground color'], ['angle', '次级颜色相位角', 'Accent neighbor angle'],
    ['name', '主题名称', 'Theme name'], ['font', '界面字体', 'UI font'], ['preset', '预设', 'Preset'],
  ].map(([key, zh, en]) => ({ page: 'appearance' as const, focusKey: id + ':' + key,
    zh: (id === 'dark' ? '深色 ' : '浅色 ') + zh, en: id + ' ' + en }))),
  { page: 'appearance', focusKey: 'phaseImageSpeed', zh: '相位动画速度', en: 'Phase animation speed' },
  { page: 'appearance', focusKey: 'glassIntensity', zh: '玻璃效果强度', en: 'Glass intensity' },
  { page: 'appearance', focusKey: 'backdrop', zh: '窗口材质 云母', en: 'Window material Mica Vibrancy' },
  { page: 'appearance', focusKey: 'speed', zh: '过渡速度', en: 'Transition speed' },
  { page: 'appearance', focusKey: 'baseFontSize', zh: '基准字号', en: 'Base font size' },
  { page: 'workspace', focusKey: 'autoSave', zh: '自动保存', en: 'Auto save' },
  { page: 'workspace', focusKey: 'autoSaveIntervalSeconds', zh: '自动保存间隔', en: 'Auto save interval' },
  { page: 'workspace', focusKey: 'historyEntryLimit', zh: '历史记录上限', en: 'History limit' },
  { page: 'workspace', focusKey: 'hideDotFiles', zh: '隐藏点开头的文件', en: 'Hide dot files' },
  { page: 'versionControl', focusKey: 'publisherKey', zh: '作者 ID', en: 'Author ID' },
  { page: 'versionControl', focusKey: 'committerName', zh: '提交者名称', en: 'Committer name' },
  { page: 'versionControl', focusKey: 'committerEmail', zh: '提交者邮箱', en: 'Committer email' },
  { page: 'versionControl', focusKey: 'createInitialCommit', zh: '首次提交', en: 'Initial commit' },
  { page: 'general', focusKey: 'cachePackageLimitGb', zh: '包缓存上限', en: 'Package cache limit' },
  { page: 'general', focusKey: 'cacheNetworkLimitGb', zh: '图片缓存上限', en: 'Image cache limit' },
  { page: 'general', focusKey: 'networkMode', zh: '网络访问策略 白名单', en: 'Network allowlist' },
  { page: 'general', focusKey: 'allowedHosts', zh: '允许的主机', en: 'Allowed hosts' },
  { page: 'general', focusKey: 'showReleaseNotesAfterUpdate', zh: '更新后展示版本说明', en: 'Release notes after update' },
];

const FOCUS_PULSE_MS = 1600;

export function SettingsDialog(props: SettingsDialogProps) {
  const theme = useOcTheme();
  const page = linkedSignal<SettingsCategoryKey>(() => props.initialPage ?? 'general');
  const activeTab = linkedSignal(() => page());
  const listFocused = signal(false);
  let tabList: ViewRef | null = null;
  const tabs = new Map<SettingsCategoryKey, ViewRef>();
  const query = signal('');
  const search = signal(false);
  const collapsed = signal(false);
  const headingHover = signal(false);
  const dirty = signal(false);
  const focusKey = signal('');
  const scrollPosition = signal(0);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let revealTimer: ReturnType<typeof setTimeout> | null = null;
  let scrollRef: ScrollRef | null = null;
  let scrollTop = 0;
  const rowRefs = new Map<string, ViewRef>();
  cleanup(() => { if (timer) clearTimeout(timer); timer = null; });
  cleanup(() => { if (revealTimer) clearTimeout(revealTimer); revealTimer = null; rowRefs.clear(); });

  async function reveal(key: string) {
    if (!props.fullPage || !scrollRef) return;
    const scroll = scrollRef;
    const row = await rowRefs.get(key)?.measure().catch(() => null);
    const viewport = await scroll.measure().catch(() => null);
    if (!row || !viewport || scroll !== scrollRef || focusKey() !== key) return;
    const offset = row.pagePosition.y - viewport.pagePosition.y;
    const y = Math.max(0, scrollTop + offset - (viewport.bounds.size.height - row.bounds.size.height) / 2);
    scrollRef.scrollTo({ y, animated: !theme.reduced() });
  }

  const patch = (p: Partial<SettingsState>) => {
    props.onChange(patchSettings(props.value, p));
    dirty.set(true);
  };
  const save = async () => {
    const value = props.value;
    if (await props.onSave?.() === false) return;
    if (value === props.value) dirty.set(false);
  };
  const kind = (zh: string, en: string) => langText(props.value, zh, en);
  const labelOf = (c: CategoryDef): string => {
    if (!c.labelKey) return kind(c.zh, c.en);
    const label = t(c.labelKey);
    return label === c.labelKey ? kind(c.zh, c.en) : label;
  };
  const go = (target: SettingsCategoryKey, focus = '') => {
    if (target !== page()) {
      scrollRef?.scrollTo({ y: 0, animated: false });
      scrollPosition.set(0);
      scrollTop = 0;
    }
    page.set(target);
    focusKey.set(focus);
    if (timer) clearTimeout(timer);
    if (focus) {
      timer = setTimeout(() => { focusKey.set(''); timer = null; }, FOCUS_PULSE_MS);
      if (revealTimer) clearTimeout(revealTimer);
      revealTimer = setTimeout(() => { void reveal(focus); revealTimer = null; }, 0);
    }
  };
  const results = () => {
    const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, '');
    const q = normalize(query());
    if (!q) return [] as SearchEntry[];
    return SEARCH_INDEX.filter(e =>
      normalize(e.zh).includes(q) || normalize(e.en).includes(q) || normalize(e.focusKey).includes(q));
  };
  // Keep native focus on one tab stop. Moving the list cursor must not unmount
  // the focused target or race an Enter press against a pending focus change.
  const onCategoryKey = (key: string) => {
    const i = CATEGORIES.findIndex(c => c.key === activeTab());
    const count = CATEGORIES.length;
    if (key === 'ArrowDown') activeTab.set(CATEGORIES[(i + 1) % count]!.key);
    else if (key === 'ArrowUp') activeTab.set(CATEGORIES[(i + count - 1) % count]!.key);
    else if (key === 'Home') activeTab.set(CATEGORIES[0]!.key);
    else if (key === 'End') activeTab.set(CATEGORIES[count - 1]!.key);
    else if ((key === 'Enter' || key === ' ') && i >= 0) go(activeTab());
  };
  const sidebar = (
    <View style={{ flexDirection: 'column', gap: theme.number('space-2xs'), minWidth: 0,
      paddingVertical: props.fullPage ? theme.number('space-xs') : 0 }}>
      {props.fullPage && <View style={{ flexDirection: 'row' }} onMouseEnter={() => headingHover.set(true)}
        onMouseLeave={() => headingHover.set(false)} onFocusIn={() => headingHover.set(true)} onFocusOut={() => headingHover.set(false)}>
        <OcButton variant="ghost" size="sm" testID="settings-list-toggle" accessibilityLabel={t('settings.title')}
          accessibilityState={{ expanded: !collapsed() }}
          style={{ paddingHorizontal: theme.number('space-xs'), flexShrink: 1, borderWidth: 0 }}
          onPress={event => collapsed.set(event.clickCount === 2 ? false : !collapsed())}>
          <OcText truncate style={{ fontWeight: '500', flexShrink: 1 }}>{t('settings.title')}</OcText>
          <OcIcon name="mdiChevronDown" size="sm" style={{
            transform: [{ rotate: collapsed() ? '-90deg' : '0deg' }], transitionProperty: 'transform',
            transitionDuration: theme.duration(theme.number('duration')), transitionTimingFunction: 'cubic-bezier(0.2, 0, 0, 1)',
          }} />
        </OcButton>
        <View style={{ flex: 1 }} />
        <OcButton variant="ghost" size="sm" icon="mdiMagnify" iconOnly accessibilityLabel={kind('搜索设置', 'Search settings')}
          style={{ opacity: headingHover() || search() ? 1 : 0 }}
          onPress={() => { search.set(!search()); query.set(''); }} />
      </View>}
      {(!props.fullPage || search()) && <OcFieldInput
        value={query()} placeholder={kind('搜索设置', 'Search settings')}
        accessibilityLabel={kind('搜索设置', 'Search settings')} fullWidth
        onChange={s => query.set(s)}
      />}
      {query().trim() ? (
        <View style={{ flexDirection: 'column', gap: theme.number('space-2xs') }}>
          {results().length === 0 ? (
            <OcText size="sm" tone="muted">{kind('没有匹配的设置', 'No matching settings')}</OcText>
          ) : results().map(entry => (
            <OcButton
              variant="ghost" block size="sm"
              label={kind(entry.zh, entry.en)} accessibilityLabel={kind(entry.zh, entry.en)}
              onPress={() => go(entry.page, entry.focusKey)}
            />
          ))}
        </View>
      ) : null}
      {!collapsed() && <View role="listbox" accessibilityLabel={t('settings.title')} style={{ gap: theme.number('space-2xs') }}
        ref={node => { tabList = node; }} focusable
        onFocus={() => listFocused.set(true)} onBlur={() => listFocused.set(false)}
        accessibilityActiveDescendant={listFocused() ? tabs.get(activeTab()) : undefined}
        captureKeys={['up', 'down', 'home', 'end', 'enter', 'space']}
        onKeyDown={event => { if (!event.isComposing) onCategoryKey(event.key); }}>
        {CATEGORIES.map(c => (
          <OcRow testID={'settings-tab-' + c.key} role="option" selected={page() === c.key}
            ref={node => { if (node) tabs.set(c.key, node); else tabs.delete(c.key); }}
            focusable={false} active={listFocused() && activeTab() === c.key}
            accessibilityLabel={labelOf(c)} leading={<OcIcon name={c.icon} />} title={<OcText truncate>{labelOf(c)}</OcText>}
            onPress={() => {
              go(c.key);
              activeTab.set(c.key);
              queueMicrotask(() => tabList?.focus());
            }} />
        ))}
      </View>}
    </View>
  );
  const body = () => {
    const Page = {
      appearance: AppearancePage, workspace: WorkspacePage, versionControl: VersionControlPage,
      storage: StoragePage, network: NetworkPage, updates: UpdatesPage, about: AboutPage, general: GeneralPage,
    }[page()];
    return <SettingsRows.Provider value={(key, node) => {
      if (node) rowRefs.set(key, node); else rowRefs.delete(key);
    }}><Page value={props.value} patch={patch} ports={props.ports} focusKey={focusKey()} /></SettingsRows.Provider>;
  };
  if (props.fullPage) {
    const category = () => CATEGORIES.find(c => c.key === page()) ?? CATEGORIES[0]!;
    const inset = () => theme.number(windowSize().width <= 680 ? 'space-md' : 'space-lg');
    // WorkbenchLayout owns the page surface and its single left border.
    const content = <View testID="settings-page" style={{ flex: 1, minHeight: 0,
      backgroundColor: props.renderPage ? undefined : theme.color('bg-surface') }}>
      <View style={{ minHeight: 32, flexDirection: 'row', alignItems: 'center', paddingVertical: 2,
        paddingLeft: theme.number('space-md'), paddingRight: theme.number('space-sm'), gap: theme.number('space-xs') }}>
        <View style={{ width: 2, height: 10, borderRadius: 1, backgroundColor: theme.color('border-accent', 0.75) }} />
        <OcText style={{ fontWeight: '500', lineHeight: theme.number('text-base') }}>{labelOf(category())}</OcText>
        <View style={{ flex: 1 }} />
        <OcButton variant="ghost" size="sm" testID="settings-save" iconOnly icon="mdiContentSaveOutline"
          accessibilityLabel={t('settings.actions.save')}
          disabled={!dirty() || !props.onSave} onPress={() => void save()} />
      </View>
      <View style={{ flex: 1, minHeight: 0 }}>
        <Scroll testID="settings-scroll" ref={node => { scrollRef = node; }} style={{ flex: 1, minWidth: 0, minHeight: 0 }}
          onScroll={event => { scrollTop = event.offset.y; scrollPosition.set(event.offset.y); }}>
          <View style={{ alignItems: 'center' }}>
            <View style={{ padding: inset(), paddingTop: page() === 'appearance' ? 376 : inset(),
              maxWidth: theme.number('content-width-md'), width: '100%' }}>
              {body()}
            </View>
          </View>
        </Scroll>
        {page() === 'appearance' && <View style={{ position: 'absolute', left: 0, right: 0, top: 0, pointerEvents: 'none' }}>
          <AppearancePreview scrollTop={scrollPosition()} />
        </View>}
      </View>
    </View>;
    if (!props.open) return null;
    return props.renderPage ? props.renderPage(sidebar, content) : <View style={{ flex: 1, flexDirection: 'row' }}>
      <View style={{ width: 292, padding: 8 }}>{sidebar}</View>{content}
    </View>;
  }
  return (
    <OcDialog
      open={props.open} title={t('settings.title')} size="xl"
      heightMode="fixed" height="workspace" sidebar sidebarTitle={t('settings.title')}
      sidebarTooltip={t('editorUi.settingsNav')} sidebarContent={sidebar}
      footer={<OcButton testID="settings-close" variant="soft" label={t('app.shell.close')} onPress={() => props.onClose()} />}
      onRequestClose={() => props.onClose()}
    >
      {body()}
    </OcDialog>
  );
}

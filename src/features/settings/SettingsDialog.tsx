import { cleanup, linkedSignal, Scroll, signal, View } from 'nsh';
import type { JSX, ScrollRef, ViewRef } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcDialog } from '../../components/standard/OcDialog';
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
  onSave?: () => Promise<void>;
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
  { key: 'workspace', icon: 'mdiPencilRuler', labelKey: 'settings.categories.workspace', zh: '工作区', en: 'Workspace' },
  { key: 'versionControl', icon: 'mdiAccountGroup', labelKey: 'settings.categories.versionControl', zh: '协作', en: 'Version control' },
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
  { page: 'versionControl', focusKey: 'publisherKey', zh: '作者ID', en: 'Publisher key' },
  { page: 'versionControl', focusKey: 'committerName', zh: '提交者名称', en: 'Committer name' },
  { page: 'versionControl', focusKey: 'committerEmail', zh: '提交者邮箱', en: 'Committer email' },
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
    await props.onSave?.();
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
    const q = query().trim().toLowerCase();
    if (!q) return [] as SearchEntry[];
    return SEARCH_INDEX.filter(e =>
      e.zh.toLowerCase().includes(q) || e.en.toLowerCase().includes(q));
  };
  const sidebar = (
    <View style={{ flexDirection: 'column', gap: 4, minWidth: 0 }}>
      {props.fullPage && <View style={{ flexDirection: 'row' }} onMouseEnter={() => headingHover.set(true)}
        onMouseLeave={() => headingHover.set(false)} onFocusIn={() => headingHover.set(true)} onFocusOut={() => headingHover.set(false)}>
        <OcButton variant="ghost" icon={collapsed() ? 'mdiChevronRight' : 'mdiChevronDown'} iconSide="right"
          label={t('settings.title')} style={{ paddingHorizontal: 6, gap: 5, borderWidth: 0 }}
          iconSize={12} onPress={() => collapsed.set(!collapsed())} />
        <View style={{ flex: 1 }} />
        <OcButton variant="ghost" icon="mdiMagnify" iconOnly accessibilityLabel={kind('搜索设置', 'Search settings')}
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
      {!collapsed() && <View style={{ flexDirection: 'column', gap: 4 }}>
        {CATEGORIES.map(c => (
          <OcButton
            testID={'settings-tab-' + c.key} variant="ghost" block active={page() === c.key} icon={c.icon}
            style={{ justifyContent: 'flex-start', height: 28, paddingHorizontal: 8, gap: 6, borderWidth: 0,
              ...(page() === c.key ? { backgroundColor: theme.color('bg-selected') } : {}) }}
            label={labelOf(c)} accessibilityLabel={labelOf(c)}
            onPress={() => go(c.key)}
          />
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
    const content = <View testID="settings-page" style={{ flex: 1, minHeight: 0, backgroundColor: theme.color('bg-surface'),
      borderLeftWidth: 1, borderLeftColor: theme.staticColor('border-muted') }}>
      <View style={{ height: 32, flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 5, gap: 6 }}>
        <View style={{ width: 2, height: 10, backgroundColor: theme.color('accent') }} />
        <OcText>{labelOf(category())}</OcText>
        <View style={{ flex: 1 }} />
        <OcButton variant="ghost" iconOnly icon="mdiContentSaveOutline" accessibilityLabel={t('settings.actions.save')}
          disabled={!dirty() || !props.onSave} onPress={() => void save()} />
      </View>
      <View style={{ flex: 1, minHeight: 0 }}>
        <Scroll testID="settings-scroll" ref={node => { scrollRef = node; }} style={{ flex: 1, minWidth: 0, minHeight: 0 }}
          onScroll={event => { scrollTop = event.offset.y; scrollPosition.set(event.offset.y); }}>
          <View style={{ alignItems: 'center' }}>
            <View style={{ padding: 16, paddingTop: page() === 'appearance' ? 376 : 16, maxWidth: 720, width: '100%' }}>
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

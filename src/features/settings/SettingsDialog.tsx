import { cleanup, signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcDialog } from '../../components/standard/OcDialog';
import { AppearancePage } from './AppearancePage';
import { GeneralPage } from './GeneralPage';
import { NetworkPage, StoragePage } from './StorageNetworkPage';
import { patchSettings } from './model';
import type { SettingsCategoryKey, SettingsPorts, SettingsState } from './model';
import { langText } from './rows';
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
  { key: 'versionControl', icon: 'mdiSourceBranch', labelKey: 'settings.categories.versionControl', zh: '协作', en: 'Version control' },
  { key: 'storage', icon: 'mdiDatabaseOutline', labelKey: '', zh: '存储', en: 'Storage' },
  { key: 'network', icon: 'mdiEyeOutline', labelKey: '', zh: '网络', en: 'Network' },
  { key: 'updates', icon: 'mdiRocketLaunchOutline', labelKey: '', zh: '更新', en: 'Updates' },
  { key: 'about', icon: 'mdiLanguageMarkdownOutline', labelKey: '', zh: '关于', en: 'About' },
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
  { page: 'general', focusKey: 'launchOnStartup', zh: '开机自启', en: 'Launch on startup' },
  { page: 'general', focusKey: 'reopenLastProject', zh: '启动时重新打开上次的项目', en: 'Reopen last project on startup' },
  { page: 'general', focusKey: 'watchFiles', zh: '监视文件变化', en: 'Watch files' },
  { page: 'general', focusKey: 'tipsEnabled', zh: '显示小贴士', en: 'Tips' },
  { page: 'general', focusKey: 'seenTutorials', zh: '看过的教程', en: 'Seen tutorials' },
  { page: 'general', focusKey: 'dragHints', zh: '拖动提示', en: 'Drag hints' },
  { page: 'appearance', focusKey: 'theme', zh: '主题 深色 浅色 跟随系统', en: 'Theme dark light system' },
  { page: 'appearance', focusKey: '--oc-accent', zh: '主题色', en: 'Accent color' },
  { page: 'appearance', focusKey: '--oc-bg-base', zh: '背景色', en: 'Background color' },
  { page: 'appearance', focusKey: '--oc-fg-default', zh: '前景色', en: 'Foreground color' },
  { page: 'appearance', focusKey: 'accentNeighborAngle', zh: '次级颜色相位角', en: 'Accent neighbor angle' },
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
  { page: 'storage', focusKey: 'cachePackageLimitGb', zh: '包缓存上限', en: 'Package cache limit' },
  { page: 'storage', focusKey: 'cacheNetworkLimitGb', zh: '图片缓存上限', en: 'Image cache limit' },
  { page: 'network', focusKey: 'networkMode', zh: '网络访问策略 白名单', en: 'Network allowlist' },
  { page: 'network', focusKey: 'allowedHosts', zh: '允许的主机', en: 'Allowed hosts' },
  { page: 'updates', focusKey: 'showReleaseNotesAfterUpdate', zh: '更新后展示版本说明', en: 'Release notes after update' },
];

const FOCUS_PULSE_MS = 1600;

export function SettingsDialog(props: SettingsDialogProps) {
  const theme = useOcTheme();
  const page = signal<SettingsCategoryKey>(props.initialPage ?? 'general');
  const query = signal('');
  const focusKey = signal('');
  let timer: ReturnType<typeof setTimeout> | null = null;
  cleanup(() => { if (timer) clearTimeout(timer); timer = null; });

  const patch = (p: Partial<SettingsState>) => props.onChange(patchSettings(props.value, p));
  const kind = (zh: string, en: string) => langText(props.value, zh, en);
  const labelOf = (c: CategoryDef): string => {
    if (!c.labelKey) return kind(c.zh, c.en);
    const label = t(c.labelKey);
    return label === c.labelKey ? kind(c.zh, c.en) : label;
  };
  const go = (target: SettingsCategoryKey, focus = '') => {
    page.set(target);
    focusKey.set(focus);
    if (timer) clearTimeout(timer);
    if (focus) {
      timer = setTimeout(() => { focusKey.set(''); timer = null; }, FOCUS_PULSE_MS);
    }
  };
  const results = () => {
    const q = query().trim().toLowerCase();
    if (!q) return [] as SearchEntry[];
    return SEARCH_INDEX.filter(e =>
      e.zh.toLowerCase().includes(q) || e.en.toLowerCase().includes(q));
  };
  const sidebar = (
    <View style={{ flexDirection: 'column', gap: theme.number('space-md'), minWidth: 0 }}>
      <OcFieldInput
        value={query()} placeholder={kind('搜索设置', 'Search settings')}
        accessibilityLabel={kind('搜索设置', 'Search settings')} fullWidth
        onChange={s => query.set(s)}
      />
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
      <View style={{ flexDirection: 'column', gap: theme.number('space-2xs') }}>
        {CATEGORIES.map(c => (
          <OcButton
            testID={'settings-tab-' + c.key} variant="ghost" block active={page() === c.key} icon={c.icon}
            label={labelOf(c)} accessibilityLabel={labelOf(c)}
            onPress={() => go(c.key)}
          />
        ))}
      </View>
    </View>
  );
  const body = () => {
    const Page = {
      appearance: AppearancePage, workspace: WorkspacePage, versionControl: VersionControlPage,
      storage: StoragePage, network: NetworkPage, updates: UpdatesPage, about: AboutPage, general: GeneralPage,
    }[page()];
    return <Page value={props.value} patch={patch} ports={props.ports} focusKey={focusKey()} />;
  };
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

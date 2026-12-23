import { colorScheme, signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { OC_THEME_REGISTRY } from '../../foundation/themes';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcThemeColorOverrides, OcThemeId } from '../../foundation/themeTokens';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { AppearanceShaderPreview } from '../../components/standard/AppearanceShaderPreview';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { OcPhaseImage } from '../../components/standard/OcPhaseImage';
import { parseTheme, serializeTheme } from './model';
import { BUILTIN_THEME_PRESETS, resolvePresetId } from './presets';
import { ColorRow, langText, PageStack, SectionCard, SelectRow, SettingRow, SliderRow, SwitchRow } from './rows';
import type { SettingsPageProps } from './rows';

const SEED_ROWS = [
  { token: '--oc-accent', field: 'settings.fields.accentColor' },
  { token: '--oc-bg-base', field: 'settings.fields.baseBackgroundColor' },
  { token: '--oc-fg-default', field: 'settings.fields.primaryTextColor' },
] as const;

export function AppearancePage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const message = signal('');
  const effective = (): OcThemeId => props.value.theme === 'system' ? colorScheme() : props.value.theme;
  const kind = (zh: string, en: string) => langText(props.value, zh, en);
  const seed = (token: string): string =>
    props.value.overrides[token as keyof OcThemeColorOverrides]
      ?? OC_THEME_REGISTRY[effective()][token as keyof typeof OC_THEME_REGISTRY.dark].toUpperCase();
  const setSeed = (token: string, color: string) => {
    const overrides = { ...props.value.overrides, [token]: color.toUpperCase() };
    props.patch({
      overrides,
      presetId: resolvePresetId(effective(), overrides, props.value.accentNeighborAngle),
    });
  };
  const presetOptions = () => BUILTIN_THEME_PRESETS[effective()].map(p => {
    const label = t(p.labelKey);
    return { value: p.id, label: label === p.labelKey ? p.fallbackLabel : label };
  });
  const applyPreset = (id: string) => {
    const preset = BUILTIN_THEME_PRESETS[effective()].find(p => p.id === id);
    if (!preset) return;
    props.patch({
      overrides: { ...preset.colors },
      accentNeighborAngle: preset.accentNeighborAngle,
      presetId: preset.id,
    });
  };
  const copyTheme = () => {
    props.ports?.onCopyTheme?.(serializeTheme(props.value));
    message.set(t('settings.themeExchange.copied'));
  };
  const readTheme = async () => {
    const text = await props.ports?.onReadTheme?.();
    if (!text) { message.set(t('settings.themeExchange.emptyClipboard')); return; }
    const parsed = parseTheme(text);
    if (!parsed) { message.set(t('settings.errors.invalidThemeJson')); return; }
    props.patch(parsed);
    message.set(t('settings.themeExchange.imported'));
  };
  const previewHeight = theme.number('settings-preview-height-md') * 2 / 3;
  const column = { flexGrow: 1, flexShrink: 1, flexBasis: 375, minWidth: 0, gap: theme.number('space-md') };
  return (
    <PageStack>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-md'), alignItems: 'flex-start' }}>
      <View style={column}>
      <SectionCard title={t('settings.fields.themeSettings')} icon="mdiPaletteOutline" testID="settings-appearance-theme">
        <SettingRow title={t('settings.fields.theme')} rowKey="theme" focusKey={props.focusKey} testID="settings-theme-row">
          <OcOptionGroup
            value={props.value.theme}
            options={[
              { value: 'system', label: t('settings.values.systemTheme') },
              { value: 'dark', label: t('settings.values.dark') },
              { value: 'light', label: t('settings.values.light') },
            ]}
            onChange={s => props.patch({ theme: s as typeof props.value.theme })}
          />
        </SettingRow>
        <SelectRow
          title={t('settings.fields.themePreset')} rowKey="presetId" focusKey={props.focusKey}
          options={presetOptions()} modelValue={props.value.presetId || 'default'} onChange={applyPreset}
        />
        {SEED_ROWS.map(row => (
          <ColorRow
            title={t(row.field)} rowKey={row.token} focusKey={props.focusKey}
            value={seed(row.token)} onChange={color => setSeed(row.token, color)}
          />
        ))}
        <SliderRow
          title={t('settings.fields.accentNeighborAngle')}
          description={t('settings.descriptions.accentNeighborAngle')}
          rowKey="accentNeighborAngle" focusKey={props.focusKey} value={props.value.accentNeighborAngle}
          min={-180} max={180} ticks={[-180, -90, 0, 90, 180]}
          valueText={props.value.accentNeighborAngle + '°'}
          onChange={n => props.patch({
            accentNeighborAngle: n,
            presetId: resolvePresetId(effective(), props.value.overrides, n),
          })}
        />
        <SelectRow
          title={t('settings.fields.uiFont')} description={t('settings.descriptions.uiFont')}
          rowKey="fontFamily" focusKey={props.focusKey} modelValue={props.value.fontFamily}
          options={[
            { value: 'system', label: t('settings.values.systemFont') },
            ...(props.ports?.fonts ?? []).map(f => ({ value: f, label: f })),
          ]}
          onChange={s => props.patch({ fontFamily: s })}
        />
        <View style={{
          flexDirection: 'row', gap: theme.number('space-xs'), paddingTop: theme.number('space-sm'),
        }}>
          <OcButton size="sm" variant="outline" icon="mdiContentCopy" label={t('settings.actions.copyThemePreset')}
            disabled={!props.ports?.onCopyTheme} onPress={copyTheme} />
          <OcButton size="sm" variant="ghost" icon="mdiImport" label={t('settings.actions.readThemePreset')}
            disabled={!props.ports?.onReadTheme} onPress={readTheme} />
        </View>
        {message() ? (
          <View style={{ paddingTop: theme.number('space-xs') }}>
            <OcText size="sm" tone="muted">{message()}</OcText>
          </View>
        ) : null}
      </SectionCard>

      </View>
      <View style={column}>
      <SectionCard title={kind('预览', 'Preview')} icon="mdiEyeOutline" testID="settings-appearance-preview">
        <View style={{
          position: 'relative', height: previewHeight, overflow: 'hidden',
          borderRadius: theme.number('radius-surface'),
          borderWidth: theme.number('border-width'), borderColor: theme.color('border-default'),
          padding: theme.number('space-md'),
        }}>
          <AppearanceShaderPreview
            testID="settings-preview-waterfall" progress={0.64} variant="waterfall"
            base={seed('--oc-bg-base')} accent={seed('--oc-accent')}
          />
          <View style={{ position: 'relative', flexDirection: 'column', gap: theme.number('space-sm') }}>
            <View style={{ width: 48, height: 48 }}>
              <OcPhaseImage logo alt="OpenCard" durationMs={12000} direction="reverse" fit="contain" />
            </View>
            <OcText bold>{kind('主题预览', 'Theme preview')}</OcText>
            <OcText tone="muted" size="sm">{kind('瀑布着色预览当前配色。', 'Waterfall shader preview of the current colors.')}</OcText>
          </View>
        </View>
        <View style={{
          position: 'relative', height: theme.number('size-lg'), marginTop: theme.number('space-sm'),
          overflow: 'hidden', borderRadius: theme.number('radius-control'),
          borderWidth: theme.number('border-width'), borderColor: theme.color('border-default'),
        }}>
          <AppearanceShaderPreview
            testID="settings-preview-dots" progress={1} variant="dot-noise"
            base={seed('--oc-bg-base')} ink={seed('--oc-fg-default')}
          />
        </View>
      </SectionCard>

      <SectionCard title={kind('动效与材质', 'Motion & material')} icon="mdiTune" testID="settings-appearance-motion">
        <SettingRow title={t('settings.fields.transitionSpeed')} rowKey="speed" focusKey={props.focusKey}>
          <OcOptionGroup
            value={props.value.speed}
            options={[
              { value: '0.5x', label: '0.5x' },
              { value: '1x', label: '1x' },
              { value: '2x', label: '2x' },
              { value: 'off', label: t('settings.values.transitionsOff') },
            ]}
            onChange={s => props.patch({ speed: s as typeof props.value.speed })}
          />
        </SettingRow>
        <SliderRow
          title={t('settings.fields.glassIntensity')} rowKey="glassIntensity" focusKey={props.focusKey}
          value={props.value.glassIntensity} min={0} max={100} valueText={String(props.value.glassIntensity)}
          onChange={n => props.patch({ glassIntensity: n })}
        />
        <SwitchRow
          title={t('settings.fields.micaBackground')}
          description={t('settings.descriptions.micaBackground') + ' '
            + kind('Windows 使用 Mica Alt，macOS 使用 Vibrancy。', 'Mica Alt on Windows, Vibrancy on macOS.')}
          rowKey="backdrop" focusKey={props.focusKey} checked={props.value.backdrop && props.ports?.materialAvailable !== false}
          disabled={props.ports?.materialAvailable === false}
          onChange={b => props.patch({ backdrop: b })}
        />
        <SliderRow
          title={t('settings.fields.baseFontSize')} rowKey="baseFontSize" focusKey={props.focusKey}
          value={props.value.baseFontSize} min={13} max={19} ticks={[13, 16, 19]}
          valueText={String(props.value.baseFontSize) + 'pt'}
          onChange={n => props.patch({ baseFontSize: n })}
        />
        <SliderRow
          title={t('settings.fields.phaseImageSpeed')} rowKey="phaseImageSpeed" focusKey={props.focusKey}
          value={props.value.phaseImageSpeed} min={25} max={400} step={5}
          onChange={n => props.patch({ phaseImageSpeed: n })}
        />
      </SectionCard>
      </View>
      </View>
    </PageStack>
  );
}

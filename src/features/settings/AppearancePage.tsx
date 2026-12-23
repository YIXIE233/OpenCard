import { linkedSignal, signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import type { OcThemeId } from '../../foundation/themeTokens';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcCard } from '../../components/standard/OcCard';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { deletePreset, parseTheme, savePreset, serializeTheme } from './model';
import type { ThemeSettings } from './model';
import { BUILTIN_THEME_PRESETS, importedPreset } from './presets';
import { ColorRow, PageStack, SectionCard, SelectRow, SettingRow, SliderRow, SwitchRow } from './rows';
import type { SettingsPageProps } from './rows';

const SEEDS = [
  ['--oc-accent', 'settings.fields.accentColor'],
  ['--oc-bg-base', 'settings.fields.baseBackgroundColor'],
  ['--oc-fg-default', 'settings.fields.primaryTextColor'],
] as const;

function ThemeCard(props: SettingsPageProps & { id: OcThemeId }) {
  const id = props.id;
  const builtins = BUILTIN_THEME_PRESETS[id];
  const value = () => props.value.themes[id];
  const selected = () => value().presetId;
  const name = linkedSignal(() => selected().startsWith('user:') ? selected().slice(5) : '');
  const message = signal('');
  const update = (patch: Partial<ThemeSettings>) => {
    const next = { ...value(), ...patch };
    if (patch.presetId === undefined && (next.fontFamily !== value().fontFamily
      || next.accentNeighborAngle !== value().accentNeighborAngle
      || SEEDS.some(([key]) => next.colors[key] !== value().colors[key]))) next.presetId = '';
    props.patch({ themes: { ...props.value.themes, [id]: next } });
  };
  const save = () => update(savePreset(value(), name()));
  const options = () => [
    ...builtins.map(p => ({ value: p.id, label: t(p.labelKey) === p.labelKey ? p.fallbackLabel : t(p.labelKey) })),
    ...value().presets.map(p => ({ value: 'user:' + p.name, label: p.name })),
  ];
  function apply(presetId: string) {
    const builtin = builtins.find(p => p.id === presetId);
    if (builtin) update({ colors: builtin.colors, accentNeighborAngle: builtin.accentNeighborAngle, fontFamily: 'system', presetId });
    else {
      const user = value().presets.find(p => 'user:' + p.name === presetId);
      if (user) update({ ...user.definition, presetId });
    }
  }
  async function action(key: string) {
    if (key === 'delete') return update(deletePreset(value()));
    if (key === 'copy') {
      const { colors, accentNeighborAngle, fontFamily } = value();
      await props.ports?.onCopyTheme?.(serializeTheme({ ...props.value, overrides: colors, accentNeighborAngle, fontFamily }));
      message.set(t('settings.themeExchange.copied'));
      return;
    }
    const text = await props.ports?.onReadTheme?.();
    if (!text) return message.set(t('settings.themeExchange.emptyClipboard'));
    const parsed = parseTheme(text);
    if (!parsed) return message.set(t('settings.errors.invalidThemeJson'));
    update(importedPreset(id, { colors: { ...value().colors, ...parsed.overrides },
      accentNeighborAngle: parsed.accentNeighborAngle!, fontFamily: parsed.fontFamily! },
      value().presets, t('settings.values.importedTheme')));
    message.set(t('settings.themeExchange.imported'));
  }
  return <OcCard variant="plain" title={t('settings.fields.' + id + 'ThemeColors')} icon="mdiPaletteOutline"
    testID={'settings-theme-' + id} actions={[
      { key: 'copy', title: t('settings.actions.copyThemePreset'), icon: 'mdiContentCopy', disabled: !props.ports?.onCopyTheme },
      { key: 'read', title: t('settings.actions.readThemePreset'), icon: 'mdiImport', disabled: !props.ports?.onReadTheme },
      { key: 'delete', title: t('settings.actions.deleteThemePreset'), icon: 'mdiTrashCanOutline',
        disabled: !selected().startsWith('user:') },
    ]} onAction={e => void action(e.key)}>
    <SelectRow title={t('settings.fields.themePreset')} rowKey={id + ':preset'} focusKey={props.focusKey}
      options={options()} modelValue={selected()} onChange={apply} />
    <SettingRow title={t('settings.fields.themeName')} rowKey={id + ':name'} focusKey={props.focusKey}>
      <View style={{ width: 220 }}>
        <OcFieldInput fullWidth accessibilityLabel={t('settings.fields.themeName')} value={name()}
          placeholder={options().find(o => o.value === selected())?.label || t('settings.values.customTheme')}
          onChange={name.set} onBlur={save} onSubmit={save} />
      </View>
    </SettingRow>
    {SEEDS.map(([key, field]) => <ColorRow title={t(field)} rowKey={id + ':' + key} focusKey={props.focusKey}
      label={t('settings.fields.' + id + 'ThemeColors') + ': ' + t(field)}
      value={value().colors[key]} onChange={color => update({ colors: { ...value().colors, [key]: color.toUpperCase() } })} />)}
    <SelectRow title={t('settings.fields.uiFont')} description={t('settings.descriptions.uiFont')}
      rowKey={id + ':font'} focusKey={props.focusKey} modelValue={value().fontFamily}
      options={[{ value: 'system', label: t('settings.values.systemFont') },
        ...(props.ports?.fonts ?? []).map(f => ({ value: f, label: f }))]}
      onChange={fontFamily => update({ fontFamily })} />
    <SliderRow title={t('settings.fields.accentNeighborAngle')} description={t('settings.descriptions.accentNeighborAngle')}
      rowKey={id + ':angle'} focusKey={props.focusKey} value={value().accentNeighborAngle}
      min={-180} max={180} valueText={value().accentNeighborAngle + '°'}
      onChange={accentNeighborAngle => update({ accentNeighborAngle })} />
    {!!message() && <OcText size="sm" tone="muted">{message()}</OcText>}
  </OcCard>;
}

export function AppearancePage(props: SettingsPageProps) {
  return <PageStack>
    <ThemeCard {...props} id="dark" />
    <ThemeCard {...props} id="light" />
    <SectionCard title={t('settings.cards.interface')} icon="mdiCogOutline" testID="settings-appearance-theme">
      <SettingRow title={t('settings.fields.theme')} rowKey="theme" focusKey={props.focusKey} testID="settings-theme-row">
        <OcOptionGroup value={props.value.theme} options={[
          { value: 'system', label: t('settings.values.systemTheme') },
          { value: 'dark', label: t('settings.values.dark') }, { value: 'light', label: t('settings.values.light') },
        ]} onChange={s => props.patch({ theme: s as typeof props.value.theme })} />
      </SettingRow>
      <SliderRow title={t('settings.fields.baseFontSize')} rowKey="baseFontSize" focusKey={props.focusKey}
        value={props.value.baseFontSize} min={13} max={19} ticks={[13, 14, 15, 16, 17, 18, 19]} valueText={props.value.baseFontSize + 'px'}
        onChange={baseFontSize => props.patch({ baseFontSize })} />
      <SliderRow title={t('settings.fields.phaseImageSpeed')} rowKey="phaseImageSpeed" focusKey={props.focusKey}
        value={props.value.phaseImageSpeed} min={25} max={400} step={5} valueText={props.value.phaseImageSpeed + '%'}
        onChange={phaseImageSpeed => props.patch({ phaseImageSpeed })} />
      <SettingRow title={t('settings.fields.transitionSpeed')} rowKey="speed" focusKey={props.focusKey}>
        <OcOptionGroup value={props.value.speed} options={[
          { value: '0.5x', label: '0.5x' }, { value: '1x', label: '1x' }, { value: '2x', label: '2x' },
          { value: 'off', label: t('settings.values.transitionsOff') },
        ]} onChange={s => props.patch({ speed: s as typeof props.value.speed })} />
      </SettingRow>
      <SliderRow title={t('settings.fields.glassIntensity')} rowKey="glassIntensity" focusKey={props.focusKey}
        value={props.value.glassIntensity} min={0} max={100} valueText={String(props.value.glassIntensity)}
        onChange={glassIntensity => props.patch({ glassIntensity })} />
      <SwitchRow title={t('settings.fields.micaBackground')} description={t('settings.descriptions.micaBackground')}
        rowKey="backdrop" focusKey={props.focusKey} checked={props.value.backdrop && props.ports?.materialAvailable !== false}
        disabled={props.ports?.materialAvailable === false} onChange={backdrop => props.patch({ backdrop })} />
    </SectionCard>
  </PageStack>;
}

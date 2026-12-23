import { signal, View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { OcProgressBar } from '../../components/standard/OcProgressBar';
import { normalizeHost } from './model';
import { formatBytes, langText, PageStack, SectionCard, SettingRow, SliderRow, TextRow } from './rows';
import type { SettingsPageProps } from './rows';

const GiB = 1024 * 1024 * 1024;

export function StoragePage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const usage = () => props.ports?.cacheUsage ?? { packages: 0, network: 0, staged: 0 };
  const kind = (zh: string, en: string) => langText(props.value, zh, en);
  const pkgMax = () => props.value.cachePackageLimitGb * GiB;
  const netMax = () => props.value.cacheNetworkLimitGb * GiB;
  const total = () => usage().packages + usage().network + usage().staged;
  return (
    <PageStack>
      <SectionCard title={kind('缓存用量', 'Cache usage')} icon="mdiDatabaseOutline" testID="settings-storage">
        <View style={{ flexDirection: 'column', gap: theme.number('space-sm') }}>
          <View>
            <OcText size="sm" tone="muted">{kind('解开的包', 'Unpacked packages')}</OcText>
            <OcProgressBar value={usage().packages} max={pkgMax()}
              text={formatBytes(usage().packages) + ' / ' + formatBytes(pkgMax())} />
          </View>
          <View>
            <OcText size="sm" tone="muted">{kind('网络图片', 'Network images')}</OcText>
            <OcProgressBar value={usage().network} max={netMax()}
              text={formatBytes(usage().network) + ' / ' + formatBytes(netMax())} />
          </View>
          <View>
            <OcText size="sm" tone="muted">{kind('撤销暂存', 'Undo staging')}</OcText>
            <OcText>{formatBytes(usage().staged)}</OcText>
          </View>
          <OcText size="sm" tone="muted">
            {kind('合计', 'Total') + ' ' + formatBytes(total())}
          </OcText>
          {props.ports?.cacheUsage?.directories?.map(item =>
            <View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
              <OcText size="sm" mono truncate style={{ flex: 1 }}>{item.path}</OcText>
              <OcText size="sm" numeric>{formatBytes(item.bytes) + ' (' + item.bytes + ' B)'}</OcText>
            </View>)}
        </View>
        <SliderRow
          title={kind('包缓存上限', 'Package cache limit')} rowKey="cachePackageLimitGb" focusKey={props.focusKey}
          value={props.value.cachePackageLimitGb} min={1} max={32} valueText={String(props.value.cachePackageLimitGb) + ' GiB'}
          onChange={n => props.patch({ cachePackageLimitGb: n })}
        />
        <SliderRow
          title={kind('图片缓存上限', 'Image cache limit')} rowKey="cacheNetworkLimitGb" focusKey={props.focusKey}
          value={props.value.cacheNetworkLimitGb} min={1} max={32} valueText={String(props.value.cacheNetworkLimitGb) + ' GiB'}
          onChange={n => props.patch({ cacheNetworkLimitGb: n })}
        />
        <View style={{ paddingTop: theme.number('space-sm') }}>
          <OcButton size="sm" variant="outline" icon="mdiTrashCanOutline"
            label={kind('清理缓存', 'Clear cache')}
            disabled={!props.ports?.onClearCache || props.ports.projectOpen === true}
            onPress={() => { if (!props.ports?.projectOpen) props.ports?.onClearCache?.(); }} />
        </View>
        {props.ports?.projectOpen === true ? (
          <OcText size="sm" tone="muted" style={{ marginTop: theme.number('space-xs') }}>
            {kind('项目打开时不能清理缓存。', 'Cache cannot be cleared while a project is open.')}
          </OcText>
        ) : null}
      </SectionCard>
    </PageStack>
  );
}

export function NetworkPage(props: SettingsPageProps) {
  const theme = useOcTheme();
  const draft = signal('');
  const error = signal('');
  const kind = (zh: string, en: string) => langText(props.value, zh, en);
  const addHost = () => {
    const host = normalizeHost(draft());
    if (!host) { error.set(kind('主机名无效，请输入如 example.com 或 *.example.com', 'Invalid host, use example.com or *.example.com')); return; }
    error.set('');
    draft.set('');
    if (!props.value.allowedHosts.includes(host)) {
      props.patch({ allowedHosts: [...props.value.allowedHosts, host] });
    }
  };
  return (
    <PageStack>
      <SectionCard title={kind('远程资源访问', 'Remote resource access')} icon="mdiEyeOutline" testID="settings-network">
        <SettingRow
          title={kind('访问策略', 'Access policy')} rowKey="networkMode" focusKey={props.focusKey} testID="settings-network-mode"
        >
          <OcOptionGroup
            value={props.value.networkMode}
            options={[
              { value: 'deny', label: kind('拒绝', 'Deny') },
              { value: 'allow-all', label: kind('允许全部', 'Allow all') },
              { value: 'allowlist', label: kind('仅白名单', 'Allowlist') },
            ]}
            onChange={s => props.patch({ networkMode: s as typeof props.value.networkMode })}
          />
        </SettingRow>
        <OcText tone="muted" size="sm">
          {props.value.networkMode === 'deny'
            ? kind('不从网络加载图片、字体等远程资源。', 'Remote images, fonts and other resources are blocked.')
            : props.value.networkMode === 'allow-all'
              ? kind('允许从任意主机加载远程资源。', 'Remote resources may load from any host.')
              : kind('仅允许下列主机（含通配符）加载远程资源。', 'Only the hosts below (wildcards included) may load remote resources.')}
        </OcText>
        {props.value.networkMode === 'allowlist' ? (
          <View style={{ flexDirection: 'column', gap: theme.number('space-xs') }}>
            <TextRow
              title={kind('允许的主机', 'Allowed host')} rowKey="allowedHosts" focusKey={props.focusKey}
              value={draft()} placeholder="*.example.com"
              onChange={s => { draft.set(s); error.set(''); }} onSubmit={addHost}
            />
            <View>
              <OcButton size="sm" variant="outline" icon="mdiPlus" label={kind('添加主机', 'Add host')}
                disabled={!draft().trim()} onPress={addHost} />
            </View>
            {error() ? <OcText size="sm" tone="danger">{error()}</OcText> : null}
            {props.value.allowedHosts.map(host => (
              <View style={{
                flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
                paddingVertical: theme.number('space-2xs'),
              }}>
                <View style={{ flex: 1, minWidth: 0 }}><OcText mono truncate>{host}</OcText></View>
                <OcButton size="sm" variant="ghost" iconOnly icon="mdiTrashCanOutline"
                  label={kind('移除', 'Remove')} accessibilityLabel={kind('移除', 'Remove') + ' ' + host}
                  onPress={() => props.patch({
                    allowedHosts: props.value.allowedHosts.filter(h => h !== host),
                  })} />
              </View>
            ))}
            {props.value.allowedHosts.length === 0 ? (
              <OcText size="sm" tone="muted">{kind('白名单为空时仍拒绝全部远程资源。', 'An empty allowlist still denies everything.')}</OcText>
            ) : null}
          </View>
        ) : null}
      </SectionCard>
    </PageStack>
  );
}

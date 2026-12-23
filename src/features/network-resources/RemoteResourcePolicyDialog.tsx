import { signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { OcDialog } from '../../components/standard/OcDialog';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { commitHostDrafts, isHostDraftValid, policyForMode } from './networkPolicy';
import type { RemoteResourcePolicy, RemoteResourcePolicyMode } from './networkPolicy';

export interface RemoteResourcePolicyDialogProps {
  open: boolean;
  policy?: RemoteResourcePolicy | null;
  testID?: string;
  onRequestClose: () => void;
  onSave: (policy: RemoteResourcePolicy) => void;
}

const MODE_OPTIONS = [
  { value: 'deny', key: 'deny' },
  { value: 'allowlist', key: 'allowlist' },
  { value: 'allow-all', key: 'allowAll' },
] as const;

function policyForm(props: RemoteResourcePolicyDialogProps) {
  const theme = useOcTheme();
  const initialMode: RemoteResourcePolicyMode = props.policy?.mode ?? 'deny';
  const mode = signal<RemoteResourcePolicyMode>(initialMode);
  const drafts = signal<string[]>(
    props.policy?.mode === 'allowlist' ? [...props.policy.allowedHosts] : [],
  );
  const committed = () => mode() === 'allowlist' ? commitHostDrafts(drafts()) : [];
  const canSave = () => mode() !== 'allowlist' || committed() !== null;
  const selectMode = (value: string) => {
    const next = value as RemoteResourcePolicyMode;
    mode.set(next);
    if (next === 'allowlist' && drafts().length === 0) drafts.set(['']);
  };
  const setDraft = (index: number, value: string) => {
    const next = [...drafts()];
    next[index] = value;
    drafts.set(next);
  };
  const removeDraft = (index: number) => drafts.set(drafts().filter((_, i) => i !== index));
  const addDraft = () => drafts.set([...drafts(), '']);
  const save = () => {
    if (!canSave()) return;
    const hosts = committed() ?? [];
    props.onSave(policyForMode(mode(), hosts));
    props.onRequestClose();
  };
  const footer = (
    <View style={{ flexDirection: 'row', gap: theme.number('space-sm') }}>
      <OcButton
        variant="ghost" label={t('app.feedback.actions.cancel')} testID="network-policy-cancel"
        onPress={() => props.onRequestClose()}
      />
      <OcButton
        variant="solid" label={t('settings.actions.save')} testID="network-policy-save"
        disabled={!canSave()} onPress={save}
      />
    </View>
  );
  return (
    <OcDialog
      open={props.open}
      testID={props.testID ?? 'remote-resource-policy-dialog'}
      title={t('projectConfig.remoteResources.title')}
      description={t('projectConfig.remoteResources.description')}
      size="md"
      footer={footer}
      onRequestClose={() => props.onRequestClose()}
      onSubmit={save}
      as="form"
    >
      <View style={{ gap: theme.number('space-md') }}>
        <OcOptionGroup
          appearance="sliding-outline"
          fill
          testID="network-policy-mode"
          value={mode()}
          options={MODE_OPTIONS.map(o => ({
            value: o.value,
            label: t('projectConfig.remoteResources.' + o.key),
          }))}
          onChange={selectMode}
        />
        {mode() === 'allowlist' ? (
          <View style={{ gap: theme.number('space-sm') }}>
            <OcText size="sm" bold>{t('projectConfig.remoteResources.allowedHosts')}</OcText>
            <OcText size="xs" tone="muted">{t('projectConfig.remoteResources.hostHelp')}</OcText>
            {drafts().map((draft, index) => (
              <View
                style={{ flexDirection: 'row', gap: theme.number('space-xs'), alignItems: 'center' }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <OcFieldInput
                    mono
                    testID={'network-host-' + index}
                    value={draft}
                    placeholder="example.com"
                    invalid={!isHostDraftValid(draft)}
                    accessibilityLabel={t('projectConfig.remoteResources.allowedHosts')}
                    onChange={value => setDraft(index, value)}
                  />
                </View>
                <OcButton
                  variant="ghost" size="sm" iconOnly icon="mdiTrashCanOutline"
                  accessibilityLabel={t('projectConfig.remoteResources.removeHost')}
                  label={t('projectConfig.remoteResources.removeHost')}
                  testID={'network-host-remove-' + index}
                  onPress={() => removeDraft(index)}
                />
              </View>
            ))}
            <View>
              <OcButton
                variant="outline" size="sm" icon="mdiPlus"
                label={t('projectConfig.remoteResources.addHost')}
                testID="network-host-add"
                onPress={addDraft}
              />
            </View>
          </View>
        ) : null}
      </View>
    </OcDialog>
  );
}

/**
 * Remote-resource policy editor. The form remounts on each open so drafts
 * always start from the current policy. Saving is blocked while any host
 * draft is invalid; hosts are normalized and deduped on save.
 */
export function RemoteResourcePolicyDialog(props: RemoteResourcePolicyDialogProps) {
  return <>{props.open ? policyForm(props) : null}</>;
}

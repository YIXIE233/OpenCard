import { signal, View } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcPanel } from '../base/OcPanel';
import { OcText } from '../base/OcText';
import { t } from '../../foundation/i18n';
import { OcSelect } from '../standard/OcSelect';
import { OcTree } from '../standard/OcTree';
import type { OcNode, OcNodeCollection } from '../standard/ocNode';
import {
  COMMON_GITIGNORE_PATTERNS, formatGitignoreRule, ineffectiveKeepLines,
  joinGitignoreLines, readGitignoreRules, retargetGitignoreRule,
  splitGitignoreLines,
} from './GitignoreModel';
import type { GitignoreMatch, GitignoreRule } from './GitignoreModel';

export type GitignoreEditorIntent =
  | { kind: 'update-content'; content: string }
  | { kind: 'add-rule'; pattern: string }
  | { kind: 'set-rule'; line: number; rule: GitignoreRule }
  | { kind: 'remove-rule'; line: number };

export interface GitignoreEditorProps {
  /** Whole-file projection; edits leave as structured intents. */
  content: string;
  disabled?: boolean;
  onIntent?: (intent: GitignoreEditorIntent) => void;
}

const MATCHES: readonly GitignoreMatch[] = ['extension', 'name', 'folder', 'custom'];

export function gitignoreEditorPresentation() {
  return { title: t('gitignoreEditor.title'), description: t('gitignoreEditor.description') };
}

export function GitignoreEditor(props: GitignoreEditorProps) {
  const selectedLine = signal<number | null>(null);
  const lines = () => splitGitignoreLines(props.content);
  const entries = () => readGitignoreRules(lines());
  const ineffective = () => ineffectiveKeepLines(entries());

  const emit = (intent: GitignoreEditorIntent) => { if (!props.disabled) props.onIntent?.(intent); };
  const selectedEntry = () => entries().find(e => e.line === selectedLine()) ?? entries()[0];
  const describe = (rule: GitignoreRule) =>
    t(`gitignoreEditor.describe.${rule.match}`, { name: rule.value });

  const collection = (): OcNodeCollection => {
    const items = new Map<string, OcNode>();
    const dead = ineffective();
    for (const entry of entries()) {
      const rule = entry.rule;
      const tail = dead.has(entry.line) ? t('gitignoreEditor.ineffective')
        : rule.scope ? rule.scope : rule.keep ? t('gitignoreEditor.keep') : '';
      items.set(String(entry.line), {
        label: describe(rule),
        tone: dead.has(entry.line) ? 'warning' : rule.keep ? 'accent' : 'default',
        tail: [tail, {
          key: 'gitignore.remove', icon: 'mdiTrashCanOutline',
          title: t('gitignoreEditor.remove'), alwaysVisible: true,
        }],
      });
    }
    return { rootKeys: entries().map(e => String(e.line)), items, children: new Map() };
  };

  const setRule = (patch: Partial<GitignoreRule>) => {
    const entry = selectedEntry();
    if (!entry) return;
    emit({ kind: 'set-rule', line: entry.line, rule: retargetGitignoreRule(entry.rule, patch) });
  };

  const addOptions = () => {
    const present = new Set(lines().map(line => line.trim()));
    return COMMON_GITIGNORE_PATTERNS.filter(pattern => !present.has(pattern));
  };
  const rule = () => selectedEntry()!.rule;

  return <View style={{ flex: 1, gap: 12, padding: 16, minHeight: 0 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <OcText size="lg" bold>{t('gitignoreEditor.title')}</OcText>
        <OcText tone="muted" size="sm">{t('gitignoreEditor.description')}</OcText>
      </View>
      <OcButton variant="soft" size="sm" icon={'mdiPlus'}
        label={t('gitignoreEditor.newRule')} disabled={props.disabled === true}
        onPress={() => emit({ kind: 'add-rule', pattern: '*.tmp' })} />
    </View>
    {addOptions().length ? <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
      {addOptions().map(pattern => <OcButton variant="ghost" size="sm"
        label={pattern} disabled={props.disabled === true}
        onPress={() => emit({ kind: 'add-rule', pattern })} />)}
    </View> : null}
    <View style={{ flex: 1, flexDirection: 'row', gap: 12, minHeight: 0 }}>
      <OcPanel tone="surface" border="default" padding="sm" fill
        style={{ flex: 1, minWidth: 0 }}>
        <View style={{ gap: 8, flex: 1, minHeight: 0 }}>
          <OcText bold size="sm">{t('gitignoreEditor.source')}</OcText>
          <OcFieldInput as="textarea" mono fullWidth value={joinGitignoreLines(lines())}
            disabled={props.disabled === true} placeholder={t('gitignoreEditor.empty')}
            onChange={content => emit({ kind: 'update-content', content })} />
        </View>
      </OcPanel>
      <OcPanel tone="surface" border="default" padding="sm" fill
        style={{ width: 320, flexShrink: 0 }}>
        <View style={{ gap: 8, flex: 1, minHeight: 0 }}>
          <OcText bold size="sm">{t('gitignoreEditor.rules')}</OcText>
          <OcTree data={collection()} fill actionVisibility="always" selectionMode="single"
            selectedKeys={selectedEntry() ? [String(selectedEntry()!.line)] : []}
            placeholder={t('gitignoreEditor.empty')}
            onSelectionChange={e => {
              const key = e.selectedKeys[0];
              selectedLine.set(key === undefined ? null : Number(key));
            }}
            onAction={e => {
              if (e.actionKey === 'gitignore.remove') {
                emit({ kind: 'remove-rule', line: Number(e.key) });
              }
            }} />
          {!!selectedEntry() ? <View style={{ gap: 8 }}>
            {ineffective().has(selectedEntry()!.line)
              ? <OcText tone="warning" size="sm">{t('gitignoreEditor.ineffective')}</OcText> : null}
            <OcText size="sm" tone="muted">{t('gitignoreEditor.action')}</OcText>
            <OcSelect fullWidth modelValue={rule().keep ? 'keep' : 'ignore'}
              disabled={props.disabled === true}
              options={[
                { value: 'ignore', label: t('gitignoreEditor.ignore') },
                { value: 'keep', label: t('gitignoreEditor.keep') },
              ]}
              onChange={v => setRule({ keep: v === 'keep' })} />
            <OcText size="sm" tone="muted">{t('gitignoreEditor.match')}</OcText>
            <OcSelect fullWidth modelValue={rule().match} disabled={props.disabled === true}
              options={MATCHES.map(m => ({
                value: m, label: t(`gitignoreEditor.matchKind.${m}`),
              }))}
              onChange={v => setRule({ match: v as GitignoreMatch })} />
            <OcText size="sm" tone="muted">
              {t(`gitignoreEditor.value.${rule().match}`)}
            </OcText>
            <OcFieldInput fullWidth mono value={rule().match === 'custom'
              ? formatGitignoreRule({ ...rule(), keep: false })
              : rule().value} disabled={props.disabled === true}
              onChange={v => setRule({ value: v })} />
            {rule().match !== 'custom' ? <View style={{ gap: 4 }}>
              <OcText size="sm" tone="muted">{t('gitignoreEditor.scope')}</OcText>
              <OcFieldInput fullWidth mono value={rule().scope}
                disabled={props.disabled === true}
                onChange={v => setRule({ scope: v })} />
              <OcText tone="muted" size="xs">{t('gitignoreEditor.scopeHint')}</OcText>
            </View> : null}
          </View> : <OcText tone="muted" size="sm">{t('gitignoreEditor.noSelection')}</OcText>}
        </View>
      </OcPanel>
    </View>
  </View>;
}

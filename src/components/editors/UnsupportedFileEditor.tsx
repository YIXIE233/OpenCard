import { signal, View } from 'nsh';
import { Editor } from 'nsh/base';
import type { IconTone } from '../base/OcIcon';
import { OcButton } from '../base/OcButton';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { useOcTheme } from '../../theme/ThemeProvider';
import {
  DEFAULT_UNSUPPORTED_FILE_LABELS, formatUnsupportedDescription,
  resolveUnsupportedAbsolutePath, resolveUnsupportedDisplayName,
  resolveUnsupportedFilePresentation,
} from './UnsupportedFileModel';
import type {
  UnsupportedFileLabels, UnsupportedFilePort,
} from './UnsupportedFileModel';

export type {
  UnsupportedFileLabels, UnsupportedFilePort, UnsupportedFilePresentation,
} from './UnsupportedFileModel';

export interface UnsupportedFileEditorProps extends OcViewProps {
  path?: string;
  draftId?: string;
  name?: string;
  resourceRootPath?: string;
  port: UnsupportedFilePort;
  labels?: Partial<UnsupportedFileLabels>;
  presentation?: { icon: string; tone?: string };
}

type Mode = 'prompt' | 'text';

// Native port of UnsupportedFileEditor.vue. The read-only action is the
// only path that reads through the host port; system open never reads.
// A pending guard blocks double-clicks like the Vue actionPending flag.
export function UnsupportedFileEditor(props: UnsupportedFileEditorProps) {
  const theme = useOcTheme();
  const mode = signal<Mode>('prompt');
  const text = signal('');
  const error = signal('');
  const pending = signal(false);
  let actionPending = false;

  const labels = (): UnsupportedFileLabels => ({ ...DEFAULT_UNSUPPORTED_FILE_LABELS, ...props.labels });
  const filePath = () => props.path ?? (props.draftId ? 'draft://' + props.draftId : 'Untitled');
  const displayName = () => resolveUnsupportedDisplayName(props.name, filePath());
  const absolutePath = () => resolveUnsupportedAbsolutePath(filePath(), props.resourceRootPath);
  const iconName = () => props.presentation?.icon ?? resolveUnsupportedFilePresentation(filePath()).icon;
  const iconTone = () => (props.presentation?.tone ??
    resolveUnsupportedFilePresentation(filePath()).tone) as IconTone | undefined;
  const rootId = () => props.testID ?? 'unsupported-file';

  const openAsReadonlyText = async () => {
    if (actionPending) return;
    actionPending = true;
    pending.set(true);
    error.set('');
    try {
      const content = await props.port.readTextFile(absolutePath());
      text.set(content);
      mode.set('text');
    } catch {
      error.set(labels().readFailed);
    } finally {
      actionPending = false;
      pending.set(false);
    }
  };

  const openWithSystem = async () => {
    if (actionPending) return;
    actionPending = true;
    pending.set(true);
    error.set('');
    try {
      await props.port.openWithDefaultApp(absolutePath());
    } catch {
      error.set(labels().systemOpenFailed);
    } finally {
      actionPending = false;
      pending.set(false);
    }
  };

  const promptView = () => (
    <View testID={rootId()} accessibilityLabel={labels().title} ref={props.ref}
      style={[{
        flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center',
        gap: theme.number('space-xs'), padding: theme.number('space-lg'),
        backgroundColor: theme.color('bg-base'),
      }, props.style]}>
      <OcIcon name={iconName()} tone={iconTone()} size="lg" />
      <OcText size="xl" bold>{labels().title}</OcText>
      <OcText tone="muted">{formatUnsupportedDescription(labels().description, displayName())}</OcText>
      <View style={{
        flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center',
        gap: theme.number('space-xs'), marginTop: theme.number('space-sm'),
      }}>
        <OcButton testID={rootId() + '-read'} variant="solid" icon="mdiEyeOutline"
          label={labels().openReadonly} disabled={pending()}
          onPress={() => { void openAsReadonlyText(); }} />
        <OcButton testID={rootId() + '-system'} variant="outline" icon="mdiFolderOpenOutline"
          label={labels().openWithSystem} disabled={pending()}
          onPress={() => { void openWithSystem(); }} />
      </View>
      {error() ? (
        <OcText testID={rootId() + '-error'} tone="danger" role="alert">{error()}</OcText>
      ) : null}
    </View>
  );

  const textView = () => (
    <Editor testID={rootId() + '-text'} value={text()} readOnly language="plaintext"
      lineNumbers={false} folding={false} softWrap accessibilityLabel={displayName()}
      style={[{ flex: 1, minHeight: 0 }, props.style]} />
  );

  return <View style={{ flex: 1 }}>{mode() === 'text' ? textView() : promptView()}</View>;
}

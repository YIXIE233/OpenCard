import { effect, signal, untracked, View } from 'nsh';
import { Input } from 'nsh/base';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';

// Floating inline editor for a binding expression or icon query. Enter
// commits, Escape cancels; the owner replaces the atom or inserts a new
// one through the native handle (exactly one history entry either way).
export interface BindingInlineInputProps {
  value: string;
  x: number;
  y: number;
  width: number;
  height: number;
  mode: 'binding' | 'icon';
  testID?: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
}

export function BindingInlineInput(props: BindingInlineInputProps) {
  const theme = useOcTheme();
  const draft = signal(props.value);
  let lastSynced = props.value;

  effect(() => {
    const next = props.value;
    if (next === lastSynced) return;
    lastSynced = next;
    if (next !== untracked(() => draft())) draft.set(next);
  });

  const commit = (text: string) => props.onCommit(text);

  return (
    <View
      testID={props.testID}
      style={{
        position: 'absolute',
        left: props.x,
        top: props.y,
        width: Math.max(120, props.width),
        height: Math.max(28, props.height),
        justifyContent: 'center',
        backgroundColor: theme.color('bg-active'),
        borderWidth: hairline(),
        borderColor: theme.color('border-accent'),
        borderRadius: theme.number('radius-control'),
        zIndex: 5,
      }}
    >
      <Input
        autoFocus
        selectTextOnFocus
        value={draft()}
        placeholder={props.mode === 'binding' ? 'hero.hp' : t('editorUi.iconName')}
        accessibilityLabel={
          t(props.mode === 'binding' ? 'propertyEditor.richText.bindingExpression' : 'editorUi.iconName')
        }
        style={{
          flex: 1,
          paddingHorizontal: theme.number('space-sm'),
          color: theme.color('fg-default'),
          backgroundColor: 'transparent',
        }}
        onChange={(e) => draft.set(e.value)}
        onSubmit={(e) => commit(e.text)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') props.onCancel();
        }}
      />
    </View>
  );
}

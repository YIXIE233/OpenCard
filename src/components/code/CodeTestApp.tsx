import { mount, signal, View } from 'nsh';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { OcCodeEditor } from './OcCodeEditor';
import { OcDiffEditor } from './OcDiffEditor';

const before = [
  'export function total(cards: number[]) {',
  '  let sum = 0;',
  '  for (const card of cards) {',
  '    sum += card;',
  '  }',
  '  return sum;',
  '}',
  '',
  '// keep this line',
].join('\n');

const after = before.replace('let sum = 0;', 'let sum = 17;\n  const bonus = 3;');

export function CodeTestApp() {
  const text = signal(before);
  return (
    <ThemeProvider>
      <View style={{ flex: 1, gap: 8, padding: 8 }}>
        <OcCodeEditor
          testID="oc-code-editor"
          autoFocus
          defaultValue={before}
          language="typescript"
          filename="effects.ts"
          onChange={(value) => text.set(value)}
        />
        <OcDiffEditor
          testID="diff-editor"
          oldValue={before}
          newValue={after}
          language="typescript"
          title="effects.ts"
        />
      </View>
    </ThemeProvider>
  );
}

mount(CodeTestApp);

import { View } from 'nsh';
import type { JSX } from 'nsh';
import { Editor } from 'nsh/base';

export interface CodeEditorProps {
  value: string;
  language: string;
  readOnly?: boolean;
  testID?: string;
  onChange(value: string): void;
  onSave?(): void;
}

export type CodeEditorSlot = (props: CodeEditorProps) => JSX.Element;

// Compatibility name for the "monaco" editor registration. Both the fallback and the
// optional studio slot are native editors; no embedded browser or JS editor runtime.
export function MonacoEditor(props: CodeEditorProps & { slot?: CodeEditorSlot }) {
  return <View style={{ flex: 1, minHeight: 0 }} onKeyDown={event => {
    if (event.key.toLowerCase() === 's' && (event.modifiers.control || event.modifiers.platform)) props.onSave?.();
  }}>
    {props.slot ? props.slot(props) :
      <Editor testID={props.testID} language={props.language} value={props.value} readOnly={props.readOnly}
        folding lineNumbers onChange={event => props.onChange(event.value)} style={{ flex: 1 }} />}
  </View>;
}

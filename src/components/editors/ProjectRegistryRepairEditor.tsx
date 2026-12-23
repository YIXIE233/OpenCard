import { View } from 'nsh';
import { OcButton, OcText } from '../base/index';
import { MonacoEditor } from './MonacoEditor';
import type { CodeEditorSlot } from './MonacoEditor';
import { ProjectRegistryEditorShell } from './ProjectRegistryEditorShell';

export interface RegistryRepairProps {
  heading: string;
  description: string;
  value: string;
  disabled?: boolean;
  saveLabel: string;
  codeEditor?: CodeEditorSlot;
  onChange(value: string): void;
  onSave(): void;
  testID?: string;
}

export function ProjectRegistryRepairEditor(props: RegistryRepairProps) {
  const save = () => { if (!props.disabled) props.onSave(); };
  return <ProjectRegistryEditorShell contentMode="workspace">
    <View style={{ gap: 8, padding: 12, flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <OcText bold tone="danger" role="alert">{props.heading}</OcText>
          <OcText size="sm" tone="muted">{props.description}</OcText>
        </View>
        <OcButton variant="solid" label={props.saveLabel} disabled={props.disabled} onPress={save} />
      </View>
      <MonacoEditor slot={props.codeEditor} testID={props.testID} language="json" value={props.value}
        onChange={props.onChange} onSave={save} readOnly={props.disabled} />
    </View>
  </ProjectRegistryEditorShell>;
}

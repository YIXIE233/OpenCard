import { View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';

export interface ProjectImportSourceOption {
  key: string;
  title: string;
  description: string;
  art: 'files' | 'folder' | 'sheet' | 'system' | 'empty';
}

export function ProjectImportSourceChoice(props: {
  options: readonly ProjectImportSourceOption[];
  glyph?: string;
  disabled?: boolean;
  onSelect(key: string): void;
}) {
  const theme = useOcTheme();
  const symbol = { files: '▤', folder: '📁', sheet: '⊞', system: '▣', empty: '+' };
  return <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
    {props.options.map(option => <View role="button" disabled={props.disabled} focusable={!props.disabled}
      accessibilityLabel={option.title} onPress={() => props.onSelect(option.key)}
      style={{ flex: 1, minWidth: 112, padding: 12, gap: 6, borderRadius: 10, backgroundColor: theme.color('bg-raised') }}
      activeStyle={{ backgroundColor: theme.color('bg-active') }}>
      <OcText tone="accent" size="xl">{symbol[option.art] + '  ' + (props.glyph ?? '')}</OcText>
      <OcText bold>{option.title}</OcText>
      <OcText tone="muted" size="sm">{option.description}</OcText>
    </View>)}
  </View>;
}

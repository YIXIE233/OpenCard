import { Scroll, View } from 'nsh';
import type { JSX } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';

export function ProjectRegistryEditorShell(props: { contentMode?: 'padded' | 'workspace'; children?: JSX.Element }) {
  const theme = useOcTheme();
  return <View style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
    {props.contentMode === 'workspace' ? props.children :
      <Scroll style={{ flex: 1 }}><View style={{ padding: theme.number('space-lg') }}>{props.children}</View></Scroll>}
  </View>;
}

import { List, View } from 'nsh';
import { OcText } from '../../components/base/OcText';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { DesignerIssue } from './designerPorts';

export function CdeIssuesPanel(props: { issues: readonly DesignerIssue[]; navigate(issue: DesignerIssue): void }) {
  const theme = useOcTheme();
  return <List testID="cde-diagnostics" style={{ height: Math.max(30, Math.min(props.issues.length * 30, 120)),
    backgroundColor: theme.color('bg-raised') }} each={props.issues} estimatedItemSize={30} keyExtractor={issue => issue.id}
    empty={<OcText tone="success">✓</OcText>}>
    {issue => <View role="button" focusable testID={'cde-issue:' + issue().id} onPress={() => props.navigate(issue())}
      style={{ height: 30, justifyContent: 'center', paddingHorizontal: 10 }}>
      <OcText size="sm" truncate tone={issue().severity === 'error' ? 'danger' : 'warning'}>{issue().message}</OcText>
    </View>}
  </List>;
}

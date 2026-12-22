import { mount, signal, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { OcActionBar } from './OcActionBar';
import { OcOverlayGroupHost } from './OcOverlayGroupHost';
import { OcOverlayMarker } from './OcOverlayMarker';
import { createOcTooltipController, OcTooltipHost } from './OcTooltipHost';

function OverlayTestApp() {
  const tips = createOcTooltipController();
  const expanded = signal(false);
  const active = signal(false);
  const result = signal('');
  const items = ['A', 'B', 'C', 'D'].map(key => ({ key, title: 'Item ' + key, icon: 'mdiFileOutline' }));
  let anchor: ViewRef | null = null;
  return <OcTooltipHost controller={tips}>
    <View style={{ padding: 16, gap: 8 }}>
      <OcActionBar testID="bar" items={items} moreLabel="More" onSelect={e => result.set(e.key)}
        style={{ width: expanded() ? 200 : 52 }} />
      <OcButton label="Resize" onPress={() => expanded.set(!expanded())} />
      <OcText testID="selection">{result()}</OcText>
      <OcButton ref={n => { anchor = n; }} label="Popover" onPress={() => active.set(true)} />
      <OcOverlayMarker group="test" managed anchor={anchor} open={active()} onOpenChange={active.set}>
        <OcText>Managed content</OcText>
      </OcOverlayMarker>
      <OcOverlayGroupHost group="test" />
      <OcButton label="Focus tip" onPress={() => tips.focus({ id: 'one', declaredText: 'Tip content' }, () => anchor)} />
    </View>
  </OcTooltipHost>;
}
mount(OverlayTestApp);

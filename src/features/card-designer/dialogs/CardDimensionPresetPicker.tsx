import { signal, View } from 'nsh';
import { OcButton } from '../../../components/base/OcButton';
import { OcFieldInput } from '../../../components/base/OcFieldInput';
import { OcText } from '../../../components/base/OcText';
import { OcDialog } from '../../../components/standard/OcDialog';
import { useOcTheme } from '../../../theme/ThemeProvider';
import type { CardDimensionPreset } from './cardDimensionPresets';
import { CARD_DIMENSION_PRESETS, findMatchingPreset } from './cardDimensionPresets';
import type { CardDimensionPort } from './ports';

export function CardDimensionPresetList(props: {
  width: number;
  height: number;
  onSelect: (preset: CardDimensionPreset) => void;
}) {
  const theme = useOcTheme();
  const matchedId = findMatchingPreset(props.width, props.height)?.id ?? null;
  return (
    <View style={{ flexDirection: 'column', gap: theme.number('space-2xs') }}>
      {CARD_DIMENSION_PRESETS.map((preset) => (
        <OcButton block variant={matchedId === preset.id ? 'soft' : 'ghost'}
          label={`${preset.name} · ${preset.width}×${preset.height} mm`}
          onPress={() => props.onSelect(preset)} />
      ))}
    </View>
  );
}

export function CardDimensionPresetPicker(props: {
  port: CardDimensionPort;
  onClose: () => void;
}) {
  const theme = useOcTheme();
  const widthText = signal(String(props.port.width));
  const heightText = signal(String(props.port.height));

  const parsed = (text: string): number | null => {
    const value = Number(text.trim());
    return text.trim() !== '' && Number.isFinite(value) && value > 0 ? value : null;
  };

  const selectPreset = (preset: CardDimensionPreset) => {
    widthText.set(String(preset.width));
    heightText.set(String(preset.height));
  };

  const apply = () => {
    const width = parsed(widthText());
    const height = parsed(heightText());
    if (width === null || height === null) return;
    props.port.onApply({
      width,
      height,
      presetId: findMatchingPreset(width, height)?.id ?? null,
    });
    props.onClose();
  };

  return (
    <OcDialog open title="选择卡牌尺寸" description="选择预设或输入自定义尺寸（单位：毫米）。"
      onRequestClose={props.onClose}
      footer={
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'center',
        }}>
          <OcButton variant="ghost" label="取消" onPress={props.onClose} />
          <OcButton variant="solid" label="应用尺寸"
            disabled={parsed(widthText()) === null || parsed(heightText()) === null}
            onPress={apply} />
        </View>
      }>
      <View style={{ flexDirection: 'column', gap: theme.number('space-md') }}>
        <CardDimensionPresetList width={parsed(widthText()) ?? 0}
          height={parsed(heightText()) ?? 0} onSelect={selectPreset} />
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'flex-start',
        }}>
          <View style={{
            flex: 1, minWidth: 0, flexDirection: 'column', gap: theme.number('space-2xs'),
          }}>
            <OcText size="sm" tone="muted">宽度（mm）</OcText>
            <OcFieldInput value={widthText()} mono fullWidth accessibilityLabel="宽度（mm）"
              placeholder="宽度" onChange={(value) => widthText.set(value)} />
          </View>
          <View style={{
            flex: 1, minWidth: 0, flexDirection: 'column', gap: theme.number('space-2xs'),
          }}>
            <OcText size="sm" tone="muted">高度（mm）</OcText>
            <OcFieldInput value={heightText()} mono fullWidth accessibilityLabel="高度（mm）"
              placeholder="高度" onChange={(value) => heightText.set(value)} />
          </View>
        </View>
      </View>
    </OcDialog>
  );
}

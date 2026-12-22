import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcFieldFrame } from '../base/OcFieldFrame';
import { OcFieldInput } from '../base/OcFieldInput';
import type { OcViewProps } from '../base/control';
export interface OcEnumStepperOption { value: string; label: string }
export interface OcEnumStepperProps extends OcViewProps {
  modelValue: string; options: readonly OcEnumStepperOption[]; disabled?: boolean;
  previousLabel?: string; nextLabel?: string;
  onChange?: (value: string) => void;
  onUpdateModelValue?: (value: string) => void;
}
export function OcEnumStepper(props: OcEnumStepperProps) {
  useOcTheme();
  const index = () => props.options.findIndex(o => o.value === props.modelValue);
  const label = () => props.options[index()]?.label ?? props.modelValue;
  const emit = (v: string) => { props.onChange?.(v); props.onUpdateModelValue?.(v); };
  const step = (d: -1 | 1) => {
    if (props.disabled) return;
    const o = props.options[index() + d]; if (o) emit(o.value);
  };
  return <OcFieldFrame testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    fullWidth readonly disabled={props.disabled}
    prefix={<OcButton variant="ghost" iconOnly icon="mdiArrowLeft" disabled={props.disabled || index() <= 0}
      accessibilityLabel={props.previousLabel ?? 'Previous option'} onPress={() => step(-1)} />}
    suffix={<OcButton variant="ghost" iconOnly icon="mdiArrowRight" disabled={props.disabled || index() >= props.options.length - 1}
      accessibilityLabel={props.nextLabel ?? 'Next option'} onPress={() => step(1)} />}>
    <OcFieldInput variant="plain" fullWidth readonly value={label()}
      onKeyDown={e => {
        if (e.key === 'ArrowLeft') step(-1);
        else if (e.key === 'ArrowRight') step(1);
        else return;
      }} />
  </OcFieldFrame>;
}

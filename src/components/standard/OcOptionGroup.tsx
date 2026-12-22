import { signal, View } from 'nsh';
import type { JSX, KeyEvent, ViewRef, ViewStyle } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import { controlFont, controlHeight } from '../base/control';
import type { OcSize, OcViewProps } from '../base/control';

export interface OcOption {
  value: string;
  label: string;
  shortLabel?: string;
  icon?: string;
}

export type OcOptionGroupAppearance = 'buttons' | 'sliding-outline';
export type OcOptionGroupSemantics = 'radio' | 'tabs';

// `value` is the NSH name; `modelValue` is accepted as an alias and both
// change callbacks fire. Custom option views (not OcButton) so role,
// checked/selected state and key handling match the Vue semantics.
export interface OcOptionGroupProps extends OcViewProps {
  value?: string;
  modelValue?: string;
  options: readonly OcOption[];
  size?: OcSize;
  columns?: number;
  disabled?: boolean;
  fill?: boolean;
  square?: boolean;
  iconOnly?: boolean;
  appearance?: OcOptionGroupAppearance;
  semantics?: OcOptionGroupSemantics;
  onChange?: (value: string) => void;
  onUpdateModelValue?: (value: string) => void;
  renderOption?: (option: OcOption, selected: boolean) => JSX.Element;
}

interface OcOptionButtonProps {
  option: OcOption;
  selected: boolean;
  size: OcSize;
  disabled?: boolean;
  fill?: boolean;
  grid?: boolean;
  square?: boolean;
  iconOnly?: boolean;
  sliding?: boolean;
  semantics: OcOptionGroupSemantics;
  registerRef: (node: ViewRef | null) => void;
  onSelect: () => void;
  onKeyDown: (e: KeyEvent) => void;
  renderOption?: OcOptionGroupProps['renderOption'];
}

function OcOptionButton(props: OcOptionButtonProps) {
  const theme = useOcTheme();
  const hovered = signal(false);
  const focused = signal(false);
  const solid = () => !props.sliding && props.selected;
  const textColor = () => (solid() ? theme.color('accent-fg')
    : props.sliding && props.selected ? theme.color('fg-accent') : undefined);
  const background = () => (solid() ? theme.color(hovered() ? 'bg-accent-hover' : 'bg-accent')
    : hovered() ? theme.color('bg-hover')
      : props.sliding ? 'transparent' : theme.color('bg-raised'));
  return (
    <View
      ref={props.registerRef}
      role={props.semantics === 'tabs' ? 'tab' : 'radio'}
      accessibilityLabel={props.option.label}
      accessibilityState={props.semantics === 'tabs'
        ? { selected: props.selected, disabled: props.disabled }
        : { checked: props.selected, disabled: props.disabled }}
      disabled={props.disabled}
      focusable={!props.disabled}
      tooltip={props.iconOnly ? <OcText size="xs">{props.option.label}</OcText> : undefined}
      onPress={props.onSelect}
      onKeyDown={props.onKeyDown}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onFocus={() => focused.set(true)}
      onBlur={() => focused.set(false)}
      style={[{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: theme.number('space-2xs'),
        minWidth: controlHeight(theme, props.size),
        width: props.iconOnly ? controlHeight(theme, props.size)
          : props.grid ? '100%' : props.fill ? '100%' : undefined,
        height: props.square ? '100%' : controlHeight(theme, props.size),
        flex: props.fill && !props.grid ? 1 : undefined,
        paddingHorizontal: props.iconOnly ? 0
          : theme.number(props.size === 'sm' ? 'space-xs' : 'space-sm'),
        borderRadius: theme.number('radius-control'),
        borderWidth: hairline(),
        borderColor: focused() ? theme.color('border-accent') : 'transparent',
        backgroundColor: background(),
        opacity: props.disabled ? theme.number('opacity-disabled') : 1,
        zIndex: 1,
      }]}
    >
      {props.option.icon ? (
        <OcIcon
          name={props.option.icon}
          size={props.size}
          color={solid() ? theme.color('accent-fg') : undefined}
        />
      ) : null}
      {props.iconOnly ? null : (
        props.renderOption?.(props.option, props.selected)
          ?? <OcText size={controlFont(props.size)} truncate color={textColor()}>
            {props.option.shortLabel ?? props.option.label}
          </OcText>
      )}
    </View>
  );
}

export function OcOptionGroup(props: OcOptionGroupProps) {
  const theme = useOcTheme();
  const width = signal(0);
  const refs: (ViewRef | null)[] = [];
  const current = () => props.value ?? props.modelValue ?? '';
  const isSelected = (v: string) => current() === v;
  const selectedIndex = () => {
    const i = props.options.findIndex((o) => isSelected(o.value));
    return i >= 0 ? i : 0;
  };
  const emit = (v: string) => {
    if (props.disabled) return;
    props.onChange?.(v);
    props.onUpdateModelValue?.(v);
  };
  const handleKeyDown = (e: KeyEvent, index: number) => {
    if (props.disabled || props.options.length === 0) return;
    const columnCount = props.columns ?? props.options.length;
    const movement: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: props.columns ? -columnCount : -1,
      ArrowDown: props.columns ? columnCount : 1,
    };
    let nextIndex: number | null = null;
    if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = props.options.length - 1;
    else if (movement[e.key] != null) {
      nextIndex = (index + movement[e.key]! + props.options.length) % props.options.length;
    }
    if (nextIndex == null) return;
    emit(props.options[nextIndex]!.value);
    refs[nextIndex]?.focus();
  };
  const columns = () => Math.max(1, props.columns ?? props.options.length);
  const isGrid = () => props.square || props.columns != null;
  const containerStyle = (): ViewStyle => {
    const gap = theme.number('space-2xs');
    if (props.square) {
      const rows = Math.max(1, Math.ceil(props.options.length / columns()));
      return {
        display: 'grid', gridTemplateColumns: `repeat(${columns()}, 1fr)`,
        gridAutoRows: '1fr', aspectRatio: `${columns()} / ${rows}`, gap,
      };
    }
    if (props.columns != null) {
      return { display: 'grid', gridTemplateColumns: `repeat(${columns()}, 1fr)`, gap };
    }
    return { flexDirection: 'row', gap };
  };
  const sliding = () => props.appearance === 'sliding-outline';
  const showIndicator = () => sliding() && !isGrid() && props.options.length > 0;
  const indicatorWidth = (): number | `${number}%` => {
    const n = Math.max(1, props.options.length);
    const gap = theme.number('space-2xs');
    const w = width();
    return w > 0 ? (w - gap * (n - 1)) / n : `${100 / n}%`;
  };
  const indicatorLeft = () => {
    const n = Math.max(1, props.options.length);
    const gap = theme.number('space-2xs');
    const w = width();
    if (w <= 0) return 0;
    const optionWidth = (w - gap * (n - 1)) / n;
    return selectedIndex() * (optionWidth + gap);
  };
  return (
    <View
      testID={props.testID}
      ref={props.ref}
      role={props.semantics === 'tabs' ? 'tablist' : 'radiogroup'}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onLayout={(e) => width.set(e.bounds.size.width)}
      style={[{
        position: 'relative', minWidth: 0, width: props.fill ? '100%' : undefined,
      }, containerStyle(), props.style]}
    >
      {showIndicator() ? (
        <View
          style={{
            pointerEvents: 'none', position: 'absolute', top: 0, bottom: 0, zIndex: 0,
            left: 0, width: indicatorWidth(),
            transform: [{ translateX: indicatorLeft() }],
            borderWidth: hairline(), borderColor: theme.color('border-accent'),
            borderRadius: theme.number('radius-control'),
            transitionProperty: 'transform',
            transitionDuration: theme.duration(150),
          }}
        />
      ) : null}
      <Each of={props.options} key={(option) => option.value}>
        {(option, index) => (
          <OcOptionButton
            option={option()}
            selected={isSelected(option().value)}
            size={props.size ?? 'sm'}
            disabled={props.disabled}
            fill={props.fill}
            grid={isGrid()}
            square={props.square}
            iconOnly={props.iconOnly}
            sliding={sliding()}
            semantics={props.semantics ?? 'radio'}
            registerRef={(node) => { refs[index()] = node; }}
            onSelect={() => emit(option().value)}
            onKeyDown={(e) => handleKeyDown(e, index())}
            renderOption={props.renderOption}
          />
        )}
      </Each>
    </View>
  );
}

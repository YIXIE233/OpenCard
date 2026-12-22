import { cleanup, effect, Overlay, signal, untracked, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { getReadableForegroundColor, hexToHsva, hsvaToHex } from '../../foundation/colorModel';
import type { HsvaColor } from '../../foundation/colorModel';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcFieldFrame } from '../base/OcFieldFrame';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { OcColorPanel } from './OcColorPanel';
import { AlphaChecker } from './AlphaChecker';
import {
  applyChannelValue, clampUnit, hexAlpha, nextSaturationOnKey,
  normalizePickerColor, normalizedPresets, parseChannelInput, preserveAchromaticAxes,
} from './colorPickerModel';
import type { ColorChannelKey, ColorInputMode, ColorSliderKey } from './colorPickerModel';

// Color picker ported from Vue OcColorPicker. `value` is the NSH name for
// Vue's modelValue (accepted as an alias); preview fires on every immediate
// change, commit only on explicit confirmation, and any close (toggle,
// Escape, outside press) restores an uncommitted preview and emits cancel,
// matching the Vue watch(open) behavior.
export interface OcColorPickerProps extends OcViewProps {
  value?: string;
  modelValue?: string;
  label?: string;
  disabled?: boolean;
  variant?: 'default' | 'field';
  allowAlpha?: boolean;
  mixed?: boolean;
  placeholder?: string;
  onPreview?: (value: string) => void;
  onCommit?: (value: string) => void;
  onChange?: (value: string) => void;
  onCancel?: () => void;
  onOpenChange?: (open: boolean) => void;
}

const FALLBACK_HSVA: HsvaColor = { hue: 0, saturation: 0, value: 0, alpha: 1 };

export function OcColorPicker(props: OcColorPickerProps) {
  const theme = useOcTheme();
  const allowAlpha = () => props.allowAlpha ?? true;
  const externalValue = () => props.value ?? props.modelValue ?? '#000000';
  const initial = normalizePickerColor(externalValue(), allowAlpha()) ?? '#000000';
  const hsvaS = signal<HsvaColor>(hexToHsva(initial) ?? FALLBACK_HSVA);
  const hexDraftS = signal(initial);
  const committedS = signal(initial);
  const inputModeS = signal<ColorInputMode>('hex');
  const openS = signal(false);
  const triggerFocused = signal(false);
  const inlineEditing = signal(false);
  let hovering = false;
  let dragging = false;
  let rootNode: ViewRef | null = null;
  let triggerNode: ViewRef | null = null;

  const displayColor = () => hsvaToHex(hsvaS());
  const anchor = () => (props.variant === 'field' ? rootNode : triggerNode);
  const presets = () => normalizedPresets(allowAlpha());

  const syncDraft = (value: string, preview: boolean) => {
    const normalized = normalizePickerColor(value, allowAlpha());
    const next = normalized ? hexToHsva(normalized) : null;
    if (!normalized || !next) return;
    hexDraftS.set(normalized);
    hsvaS.set(preserveAchromaticAxes(next, untracked(() => hsvaS())));
    if (preview) props.onPreview?.(normalized);
  };
  const syncColor = (value: string) => {
    const normalized = normalizePickerColor(value, allowAlpha()) ?? '#000000';
    const next = hexToHsva(normalized);
    if (!next) return;
    committedS.set(normalized);
    hexDraftS.set(normalized);
    hsvaS.set(preserveAchromaticAxes(next, untracked(() => hsvaS())));
  };
  const previewHsva = (next: HsvaColor) => {
    hsvaS.set(next);
    const hex = hsvaToHex(next);
    hexDraftS.set(hex);
    props.onPreview?.(hex);
  };
  const commitColor = (value: string = displayColor()) => {
    const normalized = normalizePickerColor(value, allowAlpha());
    if (!normalized) return;
    syncDraft(normalized, false);
    committedS.set(normalized);
    props.onCommit?.(normalized);
    props.onChange?.(normalized);
  };
  const cancelUncommitted = () => {
    dragging = false;
    if (!hovering && displayColor() === committedS()) return;
    hovering = false;
    const committed = committedS();
    syncDraft(committed, true);
    props.onCancel?.();
  };
  const setOpen = (next: boolean) => {
    if (openS() === next) return;
    openS.set(next);
    props.onOpenChange?.(next);
    if (!next) cancelUncommitted();
  };
  const closePicker = (restoreFocus: boolean) => {
    if (!openS()) return;
    setOpen(false);
    if (restoreFocus) triggerNode?.focus();
  };
  const togglePicker = () => {
    if (props.disabled) return;
    if (openS()) { closePicker(false); return; }
    if (props.variant !== 'field') syncColor(externalValue());
    setOpen(true);
  };

  effect(() => {
    const value = externalValue();
    if (openS() || dragging) return;
    const normalized = normalizePickerColor(value, allowAlpha()) ?? '#000000';
    if (normalized === untracked(committedS)) return;
    let stale = false;
    queueMicrotask(() => { if (!stale && !inlineEditing()) syncColor(normalized); });
    return () => { stale = true; };
  });
  cleanup(() => { dragging = false; });

  const handleFieldChange = (value: string) => {
    inlineEditing.set(true);
    hexDraftS.set(value);
    const normalized = normalizePickerColor(value, allowAlpha());
    // Don't expand #RGB while the user is still typing a six-digit value.
    if (normalized) {
      const next = hexToHsva(normalized);
      if (next) hsvaS.set(preserveAchromaticAxes(next, hsvaS()));
      props.onPreview?.(normalized);
    }
  };
  const restoreInlineDraft = () => {
    inlineEditing.set(false);
    const changed = displayColor() !== committedS();
    syncDraft(committedS(), changed);
    if (changed) props.onCancel?.();
  };
  const commitInlineDraft = () => {
    if (!inlineEditing()) return;
    inlineEditing.set(false);
    const normalized = normalizePickerColor(hexDraftS(), allowAlpha());
    if (normalized) commitColor(normalized);
    else restoreInlineDraft();
  };

  const fieldBackground = () => normalizePickerColor(hexDraftS(), allowAlpha()) ?? committedS();
  const mixedIdle = () => props.mixed && !openS() && !inlineEditing();
  const fieldTextColor = (): string | undefined => {
    if (mixedIdle()) return undefined;
    const bg = fieldBackground();
    return hexAlpha(bg) < 0.5 ? undefined : getReadableForegroundColor(bg.slice(0, 7));
  };

  const setRootRef = (node: ViewRef | null) => {
    rootNode = node;
    const externalRef = props.ref;
    if (typeof externalRef === 'function') {
      (externalRef as (n: ViewRef | null) => void)(node);
    }
  };
  const setTriggerRef = (node: ViewRef | null) => { triggerNode = node; };

  const handleSaturationKey = (e: { key: string; shiftKey: boolean }) => {
    const next = nextSaturationOnKey(hsvaS(), e.key, e.shiftKey);
    if (next) { previewHsva(next); commitColor(); }
  };
  const handleChannelPreview = (key: ColorSliderKey, value: number) => {
    previewHsva(applyChannelValue(hsvaS(), key, value));
  };
  const handleChannelInput = (key: ColorChannelKey, raw: string) => {
    const next = parseChannelInput(hsvaS(), key, raw);
    if (next) { previewHsva(next); commitColor(); }
  };

  const fieldTrigger = (
    <View
      ref={setTriggerRef}
      role="button"
      focusable={!props.disabled}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      accessibilityState={{ expanded: openS(), hasPopup: true, disabled: props.disabled }}
      onPress={togglePicker}
      onKeyDown={(e) => { if (e.key === 'Escape') closePicker(true); }}
      style={{
        width: theme.number('size-sm'), height: theme.number('size-sm'),
        alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
      }}
    >
      <View style={{
        width: 10, height: 10, borderRadius: theme.number('radius-pill'),
        borderWidth: hairline(), borderColor: fieldTextColor() ?? theme.color('fg-default'),
        backgroundColor: 'transparent',
      }} />
    </View>
  );

  return (
    <View
      testID={props.testID}
      ref={setRootRef}
      accessibilityLabel={props.accessibilityLabel}
      style={[{ flexDirection: 'row', minWidth: 0 }, props.style]}
    >
      {props.variant === 'field' ? (
        <OcFieldFrame
          size="md"
          fullWidth
          disabled={props.disabled}
          prefix={mixedIdle() ? null : <AlphaChecker color={fieldBackground()} />}
          suffix={fieldTrigger}
        >
          <OcFieldInput
            variant="plain"
            size="sm"
            value={mixedIdle() ? '' : hexDraftS()}
            placeholder={props.placeholder}
            disabled={props.disabled}
            accessibilityLabel={props.label}
            maxLength={allowAlpha() ? 9 : 7}
            onChange={handleFieldChange}
            onBlur={commitInlineDraft}
            onSubmit={commitInlineDraft}
            onKeyDown={(e) => { if (e.key === 'Escape') restoreInlineDraft(); }}
            style={{ color: fieldTextColor(), textTransform: 'uppercase' }}
          />
        </OcFieldFrame>
      ) : (
        <View
          ref={setTriggerRef}
          role="button"
          focusable={!props.disabled}
          disabled={props.disabled}
          accessibilityLabel={props.label}
          accessibilityState={{ expanded: openS(), hasPopup: true, disabled: props.disabled }}
          tooltip={props.label ? <OcText size="xs">{props.label}</OcText> : undefined}
          onPress={togglePicker}
          onKeyDown={(e) => { if (e.key === 'Escape') closePicker(true); }}
          onFocus={() => triggerFocused.set(true)}
          onBlur={() => triggerFocused.set(false)}
          style={{
            width: theme.number('size-md'), height: theme.number('size-md'),
            padding: 4, alignItems: 'center', justifyContent: 'center',
            borderWidth: hairline(), borderColor: theme.color('border-default'),
            borderRadius: theme.number('radius-control'),
            backgroundColor: theme.color('bg-input'),
            cursor: props.disabled ? 'not-allowed' : 'pointer',
            opacity: props.disabled ? theme.number('opacity-disabled') : 1,
            boxShadow: triggerFocused() ? theme.token('focus-ring') : undefined,
          }}
        >
          <View style={{
            flex: 1, width: '100%', borderRadius: 2,
            overflow: 'hidden',
            boxShadow: `inset 0 0 0 1px ${theme.staticColor('border-strong', 0.55)}`,
          }}>{!mixedIdle() && <AlphaChecker color={displayColor()} />}</View>
        </View>
      )}
      {openS() && anchor() ? (
        <Overlay
          anchor={anchor()}
          placement="bottom"
          align="start"
          offset={theme.number('space-2xs')}
          margin={8}
          onPressOutside={() => closePicker(false)}
          onCancel={() => closePicker(true)}
          style={{ maxHeight: 360, zIndex: theme.number('z-popover') }}
        >
          <OcColorPanel
            hsva={hsvaS()}
            inputMode={inputModeS()}
            allowAlpha={allowAlpha()}
            displayColor={displayColor()}
            presets={presets()}
            label={props.label}
            disabled={props.disabled}
            onSaturationDrag={(ratioX, ratioY) => {
              dragging = true;
              previewHsva({
                ...hsvaS(), saturation: clampUnit(ratioX), value: 1 - clampUnit(ratioY),
              });
            }}
            onSaturationDragEnd={() => { if (dragging) { dragging = false; commitColor(); } }}
            onDragCancel={cancelUncommitted}
            onSaturationKeyDown={handleSaturationKey}
            onEscape={() => closePicker(true)}
            onModeChange={(mode) => inputModeS.set(mode)}
            onChannelPreview={handleChannelPreview}
            onSliderCommit={() => commitColor()}
            onChannelInput={handleChannelInput}
            onPresetHover={color => {
              if (!color && !hovering) return;
              hovering = color !== null;
              props.onPreview?.(color ?? displayColor());
            }}
            onPreset={(color) => { hovering = false; commitColor(color); }}
          />
        </Overlay>
      ) : null}
    </View>
  );
}

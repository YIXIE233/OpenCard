import { expect, test } from 'nsh/test';
import { COLOR_PRESETS, hexToHsva, hsvaToHex } from './colorModel';
import {
  flattenMessageKeys,
  getLocale,
  listLocales,
  localeKeyPaths,
  registerProjectLocaleOverlay,
  setLocale,
  t,
  unregisterProjectLocale,
} from './i18n';
import { activateMarker, deactivateMarker, disposeGroup, getOverlayGroup } from './overlayGroups';
import { OverlayScopeStack, registerDialogRoot } from './overlayScope';
import { createOklabPalette, parseHexColor } from './palette';
import type { PlatformName } from './platform';
import { resolveScaleBar, resolveScaleBarForZoom } from './scaleBar';
import { bindingsForPlatform, getShortcut, matchesShortcut } from './shortcuts';
import {
  CONTINUOUS_COLOR_TOKENS,
  getContrastRatio,
  HALFWAY_SNAP_COLOR_TOKENS,
  resolveGlassIntensity,
  resolveMotionDuration,
  resolveOcThemeTokens,
  THEME_DURATIONS_MS,
  THEME_Z_INDEX,
} from './theme';
import { OC_THEME_TOKEN_KEYS } from './themeTokens';
import { OC_THEME_REGISTRY } from './themes';
import {
  TOOLTIP_GROUP_BRIDGE_MS,
  TOOLTIP_POINTER_DELAY_MS,
  TOOLTIP_WARM_WINDOW_MS,
  TooltipStateMachine,
  isTooltipTargetClipped,
  resolveTooltipPosition,
  resolveTooltipText,
} from './tooltipState';

test('literal interpolation decodes escaped at signs in both committer hints', () => {
  const previous = getLocale();
  for (const locale of ['zh-CN', 'en-US']) {
    setLocale(locale);
    expect(t('settings.descriptions.committerEmail')).toContain('@noreply.example');
  }
  setLocale(previous);
});

test('locale dictionaries have full key parity and project overlays inherit a complete base', () => {
  const english = localeKeyPaths('en-US');
  const chinese = localeKeyPaths('zh-CN');
  expect(english.length).toBeGreaterThan(1000);
  expect([...english].sort()).toEqual([...chinese].sort());
  expect(flattenMessageKeys({ a: { b: 'c' }, d: 'e' })).toEqual(['a.b', 'd']);
  registerProjectLocaleOverlay('test-CA', { app: { title: 'Test card app' } });
  expect(listLocales()).toContain('test-CA');
  setLocale('test-CA');
  expect(t('app.title')).toBe('Test card app');
  expect(t('tutorial.start')).toBe('Start guide');
  registerProjectLocaleOverlay('test-CA', { items: '{count} item | {count} items' });
  expect(t('items', { count: 1 })).toBe('1 item');
  expect(t('items', { count: 2 })).toBe('2 items');
  expect(getLocale()).toBe('test-CA');
  unregisterProjectLocale('test-CA');
  setLocale('en-US');
  console.log(`locale-key-count=${english.length}`);
});

test('theme token keys, defaults, transition partitions and constants match the source', () => {
  expect(OC_THEME_TOKEN_KEYS.length).toBe(186);
  expect(Object.keys(OC_THEME_REGISTRY.dark).length).toBe(186);
  expect(Object.keys(OC_THEME_REGISTRY.light).length).toBe(186);
  expect(new Set([...Object.values(OC_THEME_REGISTRY.dark), ...Object.values(OC_THEME_REGISTRY.light)]).size).toBe(197);
  expect(CONTINUOUS_COLOR_TOKENS.length).toBe(34);
  expect(HALFWAY_SNAP_COLOR_TOKENS.length).toBe(33);
  expect(new Set([...CONTINUOUS_COLOR_TOKENS, ...HALFWAY_SNAP_COLOR_TOKENS]).size).toBe(67);
  expect(THEME_DURATIONS_MS).toEqual({
    quick: 100,
    normal: 150,
    slow: 220,
    theme: 1200,
    skeleton: 1200,
    overflow: 4000,
    welcomeWall: 240000,
  });
  expect(THEME_Z_INDEX).toEqual({ shell: 10, drag: 20, popover: 100, fileDrop: 200, modal: 1000, tooltip: 2000 });
  expect(resolveMotionDuration(150, '0.5x')).toBe(300);
  expect(resolveMotionDuration(150, 'off')).toBe(0);
  expect(resolveGlassIntensity(50)).toEqual({ intensity: 50, blurPx: 12, opacityPercent: 80, saturationPercent: 120 });
  const derived = resolveOcThemeTokens('dark', { '--oc-accent': '#FFFFFF' });
  expect(derived['--oc-accent-neighbor']).toBe('#FFFFFF');
  expect(derived['--oc-focus-ring']).toBe('0 0 0 2px #FFFFFF66');
  expect(getContrastRatio(derived['--oc-fg-accent'], derived['--oc-bg-surface'])).toBeGreaterThanOrEqual(4.5);
  for (const themeId of ['dark', 'light'] as const) {
    const defaults = resolveOcThemeTokens(themeId);
    expect(getContrastRatio(defaults['--oc-fg-accent'], defaults['--oc-bg-surface'])).toBeGreaterThanOrEqual(4.5);
  }
});

test('overlay stack routes Escape to the top scope and restores saved focus in order', () => {
  const calls: string[] = [];
  const focus = {
    capture: () => `previous-${calls.length}`,
    focusInitial: (id: string) => calls.push(`focus:${id}`),
    restore: (token: unknown) => calls.push(`restore:${String(token)}`),
  };
  const scopes = new OverlayScopeStack();
  const closeFirst = scopes.register('first', {
    blockShortcuts: true,
    onEscape: () => calls.push('escape:first'),
    focus,
  });
  const closeSecond = scopes.register('second', { onEscape: () => calls.push('escape:second'), focus });
  expect(scopes.stack.map((scope) => scope.id)).toEqual(['first', 'second']);
  expect(scopes.blockShortcuts).toBe(false);
  expect(scopes.routeEscape()).toBe(true);
  expect(calls).toContain('escape:second');
  closeSecond();
  expect(scopes.blockShortcuts).toBe(true);
  expect(scopes.isBackgroundInert('background')).toBe(true);
  expect(scopes.gate('background')).toEqual({ inert: true, blockShortcuts: true });
  expect(scopes.routeEscape(true)).toBe(false);
  closeFirst();
  expect(scopes.activeScope).toBe(null);
  expect(calls).toContain('restore:previous-1');
});

test('overlay groups replace a marker without letting stale close events hide the new marker', () => {
  const layout = { anchor: { x: 4, y: 8, width: 20, height: 10 } };
  expect(activateMarker('shared', 'a', layout)).toBe(null);
  expect(activateMarker('shared', 'b', layout)).toBe('a');
  deactivateMarker('shared', 'a');
  expect(getOverlayGroup('shared')?.activeMarker).toBe('b');
  deactivateMarker('shared', 'b');
  expect(getOverlayGroup('shared')?.visible).toBe(false);
  disposeGroup('shared');
});

test('tooltip delay, warm group, bridge, focus, Escape and overlay gate are deterministic', () => {
  const machine = new TooltipStateMachine();
  const first = { id: 'one', groupId: 'toolbar', declaredText: 'Open' };
  machine.pointerEnter(first, 0);
  machine.advance(TOOLTIP_POINTER_DELAY_MS - 1);
  expect(machine.snapshot.visible).toBe(false);
  machine.advance(TOOLTIP_POINTER_DELAY_MS);
  expect(machine.snapshot.visible).toBe(true);
  machine.pointerLeave(TOOLTIP_POINTER_DELAY_MS, 'toolbar');
  machine.pointerEnter(
    { id: 'two', groupId: 'toolbar', declaredText: 'Save' },
    TOOLTIP_POINTER_DELAY_MS + TOOLTIP_GROUP_BRIDGE_MS - 1,
  );
  expect(machine.snapshot.instant).toBe(true);
  expect(machine.snapshot.text).toBe('Save');
  machine.pointerLeave(500);
  machine.advance(500 + TOOLTIP_GROUP_BRIDGE_MS);
  expect(machine.snapshot.visible).toBe(false);
  expect(TOOLTIP_WARM_WINDOW_MS).toBe(400);
  machine.focus({ id: 'focus', declaredText: 'Focused' });
  expect(machine.snapshot.visible).toBe(true);
  expect(machine.snapshot.instant).toBe(false);
  machine.advance(900, false);
  expect(machine.snapshot.visible).toBe(false);
  machine.focus({ id: 'escape', declaredText: 'Dismiss' });
  machine.escape();
  expect(machine.snapshot.visible).toBe(false);
});

test('tooltip text precedence and placement use exact declared/overflow and fallback rules', () => {
  expect(resolveTooltipText({ id: 'x', overflowText: 'Full', declaredText: 'Declared' })).toBe('Full\nDeclared');
  expect(resolveTooltipText({ id: 'x', overflowOnly: true, clipped: false, declaredText: 'Declared' })).toBe('');
  expect(resolveTooltipText({ id: 'x', overflowOnly: true, clipped: true, declaredText: 'Declared' })).toBe('Declared');
  expect(
    isTooltipTargetClipped(
      { left: 0, top: 0, right: 101, bottom: 20 },
      { left: 0, top: 0, right: 100, bottom: 20 },
      100,
      100.051,
      true,
    ),
  ).toBe(true);
  const position = resolveTooltipPosition(
    'bottom',
    { left: 40, top: 2, right: 60, bottom: 12 },
    { width: 80, height: 30 },
    { width: 120, height: 80 },
  );
  expect(position.placement).toBe('bottom');
  expect(position.left).toBe(10);
});

test('tooltip state follows the active overlay scope gate', () => {
  const close = registerDialogRoot('tooltip-modal');
  const machine = new TooltipStateMachine();
  machine.focus({ id: 'background', declaredText: 'Blocked' });
  expect(machine.snapshot.visible).toBe(false);
  machine.focus({ id: 'inside', overlayRootId: 'tooltip-modal', declaredText: 'Allowed' });
  expect(machine.snapshot.visible).toBe(true);
  close();
});

test('HSV(A), RGB and HEX conversions preserve alpha and presets remain fixed', () => {
  const color = hexToHsva('#33669980');
  expect(color).not.toBe(null);
  expect(hsvaToHex(color!)).toBe('#33669980');
  expect(hsvaToHex(hexToHsva('#336699')!)).toBe('#336699');
  expect(COLOR_PRESETS.length).toBe(10);
  expect(COLOR_PRESETS[0]).toBe('#FFFFFF');
});

test('phase color palette is a 256-entry cyclic OKLab interpolation', () => {
  const palette = createOklabPalette('#000000', '#FFFFFF')!;
  expect(palette.length).toBe(256 * 3);
  expect([...palette.slice(0, 3)]).toEqual([0, 0, 0]);
  expect(Math.max(...palette.slice(127 * 3, 128 * 3))).toBeGreaterThan(250);
  expect([...palette.slice(255 * 3)]).toEqual([0, 0, 0]);
  expect(parseHexColor('#ABC')).toEqual([170 / 255, 187 / 255, 204 / 255]);
  expect(createOklabPalette('invalid', '#FFFFFF')).toBe(null);
});

test('scale bar picks 1/2/5 powers under the 120 DIP cap', () => {
  const bar = resolveScaleBar(96 / 25.4);
  expect(bar.lengthMm).toBe(20);
  expect(bar.width).toBeLessThanOrEqual(120);
  expect(resolveScaleBarForZoom(1).lengthMm).toBe(20);
  expect(resolveScaleBar(0)).toEqual({ lengthMm: 0, width: 0 });
});

test('shortcut registry formats and matches platform-specific redo bindings', () => {
  const mac: PlatformName = 'macos';
  const windows: PlatformName = 'windows';
  const redo = getShortcut('redo')!;
  expect(bindingsForPlatform(redo, mac)).toEqual([{ key: 'z', mod: true, shift: true }]);
  expect(bindingsForPlatform(redo, windows)).toEqual([
    { key: 'z', mod: true, shift: true },
    { key: 'y', mod: true },
  ]);
  expect(matchesShortcut({ key: 'Z', metaKey: true, shiftKey: true }, bindingsForPlatform(redo, mac)[0]!, mac)).toBe(
    true,
  );
  expect(matchesShortcut({ key: 'y', ctrlKey: true }, bindingsForPlatform(redo, windows)[1]!, windows)).toBe(true);
  expect(matchesShortcut({ key: 'y', metaKey: true }, bindingsForPlatform(redo, windows)[1]!, windows)).toBe(false);
});

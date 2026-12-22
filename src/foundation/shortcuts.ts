import type { PlatformName } from './platform';
import { shortcutModLabel } from './platform';

export type ShortcutBinding = {
  key: string;
  mod?: boolean;
  shift?: boolean;
};

export type ShortcutDefinition = {
  id: string;
  bindings: readonly ShortcutBinding[];
  scopes?: readonly ('canvas' | 'instance-tree' | 'structure-tree')[];
};

const mod = { mod: true } as const;
const canvasTree = ['canvas', 'structure-tree'] as const;

export const SHORTCUT_REGISTRY: readonly ShortcutDefinition[] = [
  { id: 'save', bindings: [{ key: 's', ...mod }] },
  { id: 'undo', bindings: [{ key: 'z', ...mod }] },
  {
    id: 'redo',
    bindings: [
      { key: 'z', mod: true, shift: true },
      { key: 'y', mod: true },
    ],
  },
  { id: 'selection.fill-parent', bindings: [{ key: 'f' }], scopes: canvasTree },
  { id: 'selection.center', bindings: [{ key: 'c' }], scopes: canvasTree },
  { id: 'selection.inset', bindings: [{ key: 'i' }], scopes: canvasTree },
  { id: 'selection.outset', bindings: [{ key: 'o' }], scopes: canvasTree },
  { id: 'selection.fill-cross-axis', bindings: [{ key: 'f' }], scopes: canvasTree },
  { id: 'selection.center-cross-axis', bindings: [{ key: 'c' }], scopes: canvasTree },
  { id: 'block.rename', bindings: [{ key: 'F2' }], scopes: canvasTree },
  { id: 'block.copy', bindings: [{ key: 'c', ...mod }], scopes: canvasTree },
  { id: 'block.paste', bindings: [{ key: 'v', ...mod }], scopes: canvasTree },
  { id: 'block.duplicate', bindings: [{ key: 'd', ...mod }], scopes: canvasTree },
  { id: 'block.delete', bindings: [{ key: 'Delete' }, { key: 'Backspace' }], scopes: canvasTree },
  { id: 'block.bring-forward', bindings: [{ key: ']', ...mod }], scopes: canvasTree },
  { id: 'block.send-backward', bindings: [{ key: '[', ...mod }], scopes: canvasTree },
  { id: 'instance.rename', bindings: [{ key: 'F2' }], scopes: ['instance-tree'] },
  { id: 'instance.duplicate', bindings: [{ key: 'd', ...mod }], scopes: ['instance-tree'] },
  {
    id: 'instance.delete',
    bindings: [{ key: 'Delete' }, { key: 'Backspace' }],
    scopes: ['instance-tree'],
  },
  { id: 'viewport.fit', bindings: [{ key: '0', ...mod }] },
  {
    id: 'viewport.zoom-in',
    bindings: [
      { key: '+', mod: true, shift: true },
      { key: '=', ...mod },
    ],
  },
  { id: 'viewport.zoom-out', bindings: [{ key: '-', ...mod }] },
  { id: 'view.toggle-snapping', bindings: [{ key: 's' }], scopes: ['canvas'] },
  { id: 'view.switch-face', bindings: [{ key: 'b' }], scopes: ['canvas'] },
  { id: 'view.toggle-diff-mode', bindings: [{ key: 'v' }], scopes: ['canvas'] },
  { id: 'view.diff-divider-left', bindings: [{ key: 'a' }], scopes: ['canvas'] },
  { id: 'view.diff-divider-center', bindings: [{ key: 's' }], scopes: ['canvas'] },
  { id: 'view.diff-divider-right', bindings: [{ key: 'd' }], scopes: ['canvas'] },
];

export type ShortcutInput = {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
};

export function bindingsForPlatform(
  definition: ShortcutDefinition,
  platform: PlatformName,
): readonly ShortcutBinding[] {
  if (definition.id !== 'redo') return definition.bindings;
  return platform === 'macos'
    ? [{ key: 'z', mod: true, shift: true }]
    : [
        { key: 'z', mod: true, shift: true },
        { key: 'y', mod: true },
      ];
}

export function matchesShortcut(input: ShortcutInput, binding: ShortcutBinding, platform: PlatformName): boolean {
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  const expected = binding.key.length === 1 ? binding.key.toLowerCase() : binding.key;
  const hasMod = platform === 'macos' ? Boolean(input.metaKey) : Boolean(input.ctrlKey);
  const isShiftMatch = Boolean(input.shiftKey) === Boolean(binding.shift);
  return key === expected && hasMod === Boolean(binding.mod) && isShiftMatch;
}

export function formatShortcut(definition: ShortcutDefinition, platform: PlatformName): readonly string[] {
  const binding = bindingsForPlatform(definition, platform)[0];
  if (!binding) return [];
  const parts: string[] = [];
  if (binding.mod) parts.push(shortcutModLabel(platform));
  if (binding.shift) parts.push('Shift');
  parts.push(binding.key === 'Delete' ? 'Del' : binding.key.length === 1 ? binding.key.toUpperCase() : binding.key);
  return parts;
}

export function getShortcut(id: string): ShortcutDefinition | undefined {
  return SHORTCUT_REGISTRY.find((shortcut) => shortcut.id === id);
}

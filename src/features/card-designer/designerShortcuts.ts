import { matchesShortcut, SHORTCUT_REGISTRY } from '../../foundation/shortcuts';
import type { DesignerApi, DesignerIntent, DesignerProjection, LayerOperation } from './designerPorts';
import { BLUEPRINT_CARD_ID } from './gridModel';

export interface ShortcutContext {
  read(): DesignerProjection;
  table(): boolean;
  blocked(): boolean;
  send(intent: DesignerIntent): void;
  zoomBy(factor: number): void;
  fit(): void;
  flip(): void;
  toggleDiff(): void;
  divider(n: number): void;
  snap(): void;
  rename(kind: 'instance' | 'block', key: string): void;
}

export function shortcuts(ctx: ShortcutContext): DesignerApi['shortcut'] {
  return (scope, key, mod, shift) => {
    if (ctx.blocked() || ctx.table()) return false;
    const state = ctx.read();
    const input = { key, ctrlKey: mod, shiftKey: key === '+' ? true : shift };
    const selected = state.layers.find(item => item.id === state.selected[0]);
    const flow = state.layers.some(item => selected?.parentId === item.id && item.type === 'flow-container-block');
    for (const command of SHORTCUT_REGISTRY) {
      if (command.scopes && !command.scopes.includes(scope)) continue;
      if (!command.bindings.some(binding => matchesShortcut(input, binding, 'windows'))) continue;
      const id = command.id;
      if (id === 'viewport.fit') ctx.fit();
      else if (id === 'viewport.zoom-in') ctx.zoomBy(1.25);
      else if (id === 'viewport.zoom-out') ctx.zoomBy(0.8);
      else if (id === 'view.switch-face') ctx.flip();
      else if (state.comparison && id === 'view.toggle-diff-mode') ctx.toggleDiff();
      else if (state.comparison && id.startsWith('view.diff-divider-')) {
        ctx.divider(id.endsWith('left') ? 0 : id.endsWith('right') ? 1 : 0.5);
      } else if (state.comparison) continue;
      else if (id === 'view.toggle-snapping') ctx.snap();
      else if (state.readonly) continue;
      else if (id.startsWith('instance.') && state.cardId !== BLUEPRINT_CARD_ID && state.selectedCardKeys?.length !== 0) {
        if (id === 'instance.rename') ctx.rename('instance', state.cardId);
        else ctx.send({ type: 'instance', id: state.cardId, ids: state.selectedCardKeys,
          action: id === 'instance.duplicate' ? 'duplicate' : 'delete' });
      } else if (id.startsWith('selection.') || id.startsWith('block.')) {
        const action = id.slice(id.indexOf('.') + 1);
        if (action !== 'paste' && (!selected || selected.locked)) continue;
        if (id.startsWith('selection.') && (state.selected.length !== 1 || flow !== action.endsWith('cross-axis'))) continue;
        if (flow && (action === 'bring-forward' || action === 'send-backward')) continue;
        if (action === 'rename') ctx.rename('block', state.selected[0]);
        else ctx.send({ type: 'layer', ids: state.selected, action: action as LayerOperation });
      } else continue;
      return true;
    }
    return false;
  };
}

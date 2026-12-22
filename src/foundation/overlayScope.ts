export type OverlayScopeId = string;
export type FocusToken = unknown;

export type OverlayFocusPort = {
  capture: () => FocusToken;
  focusInitial: (scope: OverlayScopeId) => void;
  restore: (token: FocusToken) => void;
};

export type OverlayScopeOptions = {
  blockShortcuts?: boolean;
  onEscape?: () => void;
  focus?: OverlayFocusPort;
};

export type OverlayScopeSnapshot = {
  id: OverlayScopeId;
  blockShortcuts: boolean;
};

export type OverlayGate = {
  inert: boolean;
  blockShortcuts: boolean;
};

type ScopeEntry = {
  id: OverlayScopeId;
  blockShortcuts: boolean;
  onEscape?: () => void;
  focus?: OverlayFocusPort;
  previousFocus?: FocusToken;
  hasPreviousFocus: boolean;
};

export class OverlayScopeStack {
  private entries: ScopeEntry[] = [];
  private nextId = 1;
  private listeners = new Set<(stack: readonly OverlayScopeSnapshot[]) => void>();

  get activeScope(): OverlayScopeSnapshot | null {
    const top = this.entries[this.entries.length - 1];
    return top ? { id: top.id, blockShortcuts: top.blockShortcuts } : null;
  }

  get stack(): readonly OverlayScopeSnapshot[] {
    return this.entries.map(({ id, blockShortcuts }) => ({ id, blockShortcuts }));
  }

  register(id: OverlayScopeId, options: OverlayScopeOptions = {}): () => void {
    const entry: ScopeEntry = {
      id: id || `overlay-${this.nextId++}`,
      blockShortcuts: options.blockShortcuts ?? false,
      onEscape: options.onEscape,
      focus: options.focus,
      previousFocus: options.focus?.capture(),
      hasPreviousFocus: options.focus !== undefined,
    };
    this.entries = [...this.entries.filter((item) => item.id !== entry.id), entry];
    options.focus?.focusInitial(entry.id);
    this.notify();
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      this.unregisterEntry(entry);
    };
  }

  unregister(id: OverlayScopeId): void {
    const entry = this.entries.find((item) => item.id === id);
    if (entry) this.unregisterEntry(entry);
  }

  isRootActive(rootId: OverlayScopeId): boolean {
    return this.activeScope?.id === rootId || this.activeScope === null;
  }

  isBackgroundInert(rootId: OverlayScopeId): boolean {
    const active = this.activeScope;
    return active !== null && active.id !== rootId;
  }

  gate(rootId: OverlayScopeId): OverlayGate {
    const active = this.activeScope;
    return {
      inert: active !== null && active.id !== rootId,
      blockShortcuts: active?.blockShortcuts ?? false,
    };
  }

  get blockShortcuts(): boolean {
    return this.activeScope?.blockShortcuts ?? false;
  }

  routeEscape(defaultPrevented = false): boolean {
    const top = this.entries[this.entries.length - 1];
    if (!top?.onEscape || defaultPrevented) return false;
    top.onEscape();
    return true;
  }

  subscribe(listener: (stack: readonly OverlayScopeSnapshot[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.stack);
    return () => this.listeners.delete(listener);
  }

  private unregisterEntry(entry: ScopeEntry): void {
    const wasActive = this.entries[this.entries.length - 1] === entry;
    this.entries = this.entries.filter((item) => item !== entry);
    this.notify();
    if (!wasActive) return;
    if (entry.hasPreviousFocus) entry.focus?.restore(entry.previousFocus);
    else this.entries[this.entries.length - 1]?.focus?.focusInitial(this.entries[this.entries.length - 1]!.id);
  }

  private notify(): void {
    const snapshot = this.stack;
    for (const listener of this.listeners) listener(snapshot);
  }
}

export const overlayScope = new OverlayScopeStack();

export function registerDialogRoot(id: OverlayScopeId, options: OverlayScopeOptions = {}): () => void {
  return overlayScope.register(id, options);
}

export function isOverlayRootActive(rootId: OverlayScopeId): boolean {
  return overlayScope.isRootActive(rootId);
}

export function isBackgroundInert(rootId: OverlayScopeId): boolean {
  return overlayScope.isBackgroundInert(rootId);
}

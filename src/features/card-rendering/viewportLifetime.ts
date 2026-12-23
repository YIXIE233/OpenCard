// A native tile request still borrows its Instance after queuing, acquiring
// the render gate, and returning from spawn_blocking. close() invalidates
// those results; dispose() must wait for the last borrow to settle.
export function viewportLifetime(handle: { close(): void; dispose(): void }) {
  let closing = false, pending = 0;
  return {
    close() {
      if (closing) return;
      closing = true;
      handle.close();
      if (!pending) handle.dispose();
    },
    async render<T>(start: () => Promise<T>): Promise<T | undefined> {
      if (closing) return undefined;
      ++pending;
      try { return await start(); }
      finally {
        --pending;
        if (closing && !pending) handle.dispose();
      }
    },
  };
}

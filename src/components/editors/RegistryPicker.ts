import { cleanup, signal } from 'nsh';

export type PickerResult<T> = T | void | null | Promise<T | void | null>;

// Native file choosers may finish after a dialog has been closed or switched to another record.
export function registryPicker(hostBusy: () => boolean | undefined) {
  let generation = 0;
  const picking = signal(false);
  const error = signal('');
  const busy = () => picking() || !!hostBusy();
  cleanup(() => { generation++; });
  const run = async <T>(choose: () => PickerResult<T>, accept: (result: T) => void) => {
    if (busy()) return;
    const id = ++generation;
    picking.set(true);
    error.set('');
    try {
      const result = await choose();
      if (id === generation && result != null) accept(result as T);
    } catch (cause) {
      if (id === generation) error.set(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (id === generation) picking.set(false);
    }
  };
  return { run, busy, error };
}

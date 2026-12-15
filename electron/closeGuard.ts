/**
 * Keeps a window open until its unsaved edits are written. Closing a window and quitting
 * both come here; the user is asked only when something could not be saved.
 */

export const SAVE_TIMEOUT_MS = 8000;

export interface CloseGuardOptions<W> {
  /** Asks the page to save. Resolves to how many edits are still unsaved, or null when it did not answer. */
  requestSave: (win: W) => Promise<number | null>;
  /** Asks the user. True: close anyway. */
  confirmLoss: (win: W, unsaved: number | null) => Promise<boolean>;
}

export function createCloseGuard<W extends object>({ requestSave, confirmLoss }: CloseGuardOptions<W>) {
  const cleared = new WeakSet<W>();
  const asking = new Map<W, Promise<boolean>>();

  return {
    /** True when the window may close right away. */
    isCleared: (win: W) => cleared.has(win),
    /** Saves, asks if needed, and resolves to whether the window may close. Repeated calls share one question. */
    clear(win: W): Promise<boolean> {
      let running = asking.get(win);
      if (!running) {
        running = (async () => {
          const unsaved = await requestSave(win);
          const ok = unsaved === 0 || (await confirmLoss(win, unsaved));
          if (ok) cleared.add(win);
          return ok;
        })().finally(() => asking.delete(win));
        asking.set(win, running);
      }
      return running;
    },
  };
}

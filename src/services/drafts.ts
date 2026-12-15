/**
 * Unsaved edits, kept outside the editors. An editor can close at any moment (another tab, another
 * case, the window), so the edit stays here until it has really been written.
 */
import { mergeDraft } from '@/services/mergeDraft';
import { getPreferences } from '@/services/preferences';
import { clearSaveState, setSaveState } from '@/services/saveStatus';
import { describeSaveError } from '@/services/saveErrors';

export interface DraftHandlers<T> {
  /** Writes the record. Must reject when it was not written. */
  save: (record: T, opts: { auto: boolean }) => unknown;
  /** Returns the record to save, or null while the draft cannot be saved. */
  prepare?: (draft: T) => T | null;
  /** The record as stored now, or null when it was deleted. Used once its editor is closed. */
  load?: () => Promise<T | null>;
  /** Save by itself even when autosave is turned off. */
  always?: boolean;
  delayMs?: number;
}

interface Entry {
  /** What the draft started from. */
  base: object;
  draft: object;
  /** Grows with every edit, to notice typing during a save. */
  rev: number;
  handlers: DraftHandlers<any>;
  timer?: ReturnType<typeof setTimeout>;
  running: Promise<boolean> | null;
  error: string | null;
}

export type DraftState = 'clean' | 'dirty' | 'failed';

const AUTOSAVE_DELAY_MS = 1200;

/** `kind` is the tab type of the record ("entity", "note"…). */
export const draftKey = (caseId: string, kind: string, id: string) => `${caseId}/${kind}/${id}`;

export function createDraftStore(autosaveOn: () => boolean) {
  const entries = new Map<string, Entry>();
  const open = new Set<string>();
  const listeners = new Set<() => void>();

  const publish = (key: string) => {
    const e = entries.get(key);
    if (e) setSaveState(key, { error: e.error, blocked: prepared(e) === null });
    else clearSaveState(key);
    listeners.forEach((l) => l());
  };

  const prepared = (e: Entry): object | null => (e.handlers.prepare ? e.handlers.prepare(e.draft) : e.draft);
  const savesItself = (e: Entry) => !!e.handlers.always || autosaveOn();

  const remove = (key: string) => {
    clearTimeout(entries.get(key)?.timer);
    if (entries.delete(key)) publish(key);
  };

  const schedule = (key: string, e: Entry) => {
    clearTimeout(e.timer);
    if (savesItself(e)) e.timer = setTimeout(() => void save(key), e.handlers.delayMs ?? AUTOSAVE_DELAY_MS);
  };

  const write = async (key: string, e: Entry, auto: boolean, checkStored: boolean): Promise<boolean> => {
    try {
      if (checkStored && e.handlers.load) {
        const stored = await e.handlers.load();
        if (entries.get(key) !== e) return true;
        if (!stored) {
          remove(key);
          return true;
        }
        e.draft = mergeDraft(e.base, e.draft, stored);
        e.base = stored;
      }
      const record = prepared(e);
      if (!record) return false;
      const rev = e.rev;
      await e.handlers.save(record, { auto });
      if (entries.get(key) !== e) return true;
      e.error = null;
      if (e.rev === rev) {
        remove(key);
        return true;
      }
      // Typed while saving: the rest is still unsaved.
      e.base = record;
      return false;
    } catch (err) {
      if (entries.get(key) !== e) return true;
      console.error('Save failed:', err);
      e.error = describeSaveError(err);
      return false;
    }
  };

  /** Saves one draft now. Resolves to false when some of it is still unsaved. */
  async function save(key: string, { auto = true, justClosed = false } = {}): Promise<boolean> {
    const e = entries.get(key);
    if (!e) return true;
    clearTimeout(e.timer);
    if (e.running) {
      // One write at a time; anything typed since then needs another one.
      const rev = e.rev;
      const done = await e.running;
      if (done || entries.get(key) !== e) return !entries.has(key);
      if (e.error && e.rev === rev) return false;
      return save(key, { auto, justClosed });
    }
    const rev = e.rev;
    e.running = write(key, e, auto, !open.has(key) && !justClosed);
    const done = await e.running;
    e.running = null;
    if (entries.get(key) === e) {
      if (e.rev !== rev) schedule(key, e);
      publish(key);
    }
    return done;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    has: (key: string) => entries.has(key),
    state(key: string): DraftState {
      const e = entries.get(key);
      return !e ? 'clean' : e.error ? 'failed' : 'dirty';
    },

    /** The unsaved draft of a record, on top of its newest saved version. */
    rebase<T extends object>(key: string, stored: T): T | null {
      const e = entries.get(key);
      if (!e) return null;
      e.draft = mergeDraft(e.base, e.draft, stored);
      e.base = stored;
      return e.draft as T;
    },

    opened(key: string) {
      open.add(key);
    },
    /** The editor went away: do not wait for the autosave delay. */
    closed(key: string) {
      open.delete(key);
      const e = entries.get(key);
      if (e && savesItself(e)) void save(key, { justClosed: true });
    },

    /** Records an edit. `base` is what the editor started from. */
    edit<T extends object>(key: string, base: T, draft: T, handlers: DraftHandlers<T>) {
      let e = entries.get(key);
      if (e) Object.assign(e, { draft, handlers, rev: e.rev + 1 });
      else entries.set(key, (e = { base, draft, rev: 1, handlers, running: null, error: null }));
      schedule(key, e);
      publish(key);
    },

    save,

    /** Saves everything that saves by itself (`all`: everything). Resolves to the number of drafts still unsaved. */
    async flush({ all = false } = {}): Promise<number> {
      await Promise.all([...entries].filter(([, e]) => all || savesItself(e)).map(([key]) => save(key, { auto: !all })));
      return entries.size;
    },

    /** True when closing now would lose something that does not save by itself. */
    needsAttention: () => [...entries.values()].some((e) => e.error || !savesItself(e) || !prepared(e)),

    /** Forgets drafts whose record is being deleted. Wait for it, so that no late write brings the record back. */
    async discard(matches: (key: string) => boolean) {
      const running = [...entries].filter(([key]) => matches(key)).map(([key, e]) => {
        remove(key);
        return e.running;
      });
      await Promise.all(running);
    },
  };
}

export const drafts = createDraftStore(() => getPreferences().autosave);

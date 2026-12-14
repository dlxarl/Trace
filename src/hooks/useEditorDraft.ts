import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { drafts, type DraftHandlers } from '@/services/drafts';

interface EditorDraftOptions<T> {
  /** See `draftKey`. Give the editor the same `key`, so that another record starts a new editor. */
  draftKey: string;
  /** Must reject when the record was not written. */
  onSave: (value: T, opts: { auto: boolean }) => unknown;
  /** Returns the record to save, or null while the draft cannot be saved. */
  prepare?: (draft: T) => T | null;
  /** The record as stored now; null when it was deleted. */
  load?: () => Promise<T | null>;
  always?: boolean;
  delayMs?: number;
}

/**
 * Draft, dirty state, saving and autosave of a record editor. Unsaved edits live in the
 * draft store, so closing the editor does not lose them.
 */
export function useEditorDraft<T extends object>(value: T, options: EditorDraftOptions<T>) {
  const { draftKey: key } = options;
  const [draft, setDraft] = useState<T>(() => drafts.rebase(key, value) ?? { ...value });
  const draftRef = useRef(draft);
  /** The last saved version the draft is based on. */
  const baseRef = useRef<T>(value);
  const state = useSyncExternalStore(drafts.subscribe, () => drafts.state(key));

  // The store may call these after the editor has closed: they keep the last options it had.
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });
  const { always, delayMs } = options;
  const handlers = useMemo<DraftHandlers<T>>(
    () => ({
      save: async (record, opts) => {
        await optionsRef.current.onSave(record, opts);
        baseRef.current = record;
      },
      prepare: (d) => (optionsRef.current.prepare ? optionsRef.current.prepare(d) : d),
      load: async () => (optionsRef.current.load ? optionsRef.current.load() : baseRef.current),
      always,
      delayMs,
    }),
    [always, delayMs],
  );

  useEffect(() => {
    drafts.opened(key);
    return () => drafts.closed(key);
  }, [key]);

  const show = (next: T) => {
    draftRef.current = next;
    setDraft(next);
  };

  // Saved elsewhere (inspector, import), or our own save came back: follow it, but keep unsaved edits.
  const seenRef = useRef(value);
  useEffect(() => {
    if (seenRef.current === value) return;
    seenRef.current = value;
    baseRef.current = value;
    show(drafts.rebase(key, value) ?? { ...value });
  }, [key, value]);

  const update = (updates: Partial<T>) => {
    const next = { ...draftRef.current, ...updates };
    show(next);
    drafts.edit(key, baseRef.current, next, handlers);
  };

  /** Save now, as asked by the user. */
  const save = () => void drafts.save(key, { auto: false });

  /** Apply changes and save at once. Safe to call after an await, even when the editor has closed. */
  const commit = (updates: Partial<T>) => {
    update(updates);
    save();
  };

  const isDirty = state !== 'clean';
  const canSave = isDirty && (!options.prepare || options.prepare(draft) !== null);
  return { draft, isDirty, canSave, update, save, commit };
}

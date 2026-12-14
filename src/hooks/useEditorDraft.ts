import { useEffect, useRef, useState } from 'react';
import { useAutosave } from '@/hooks/useAutosave';
import { mergeDraft } from '@/services/mergeDraft';

interface EditorDraftOptions<T> {
  onSave: (value: T, opts?: { auto?: boolean }) => void;
  /** Returns the record to save, or null while the draft cannot be saved. */
  prepare?: (draft: T) => T | null;
  onDirtyChange?: (dirty: boolean) => void;
}

/** Draft, dirty state, saving and autosave of a record editor. */
export function useEditorDraft<T extends { id: string }>(value: T, { onSave, prepare = (d) => d, onDirtyChange }: EditorDraftOptions<T>) {
  const [draft, setDraft] = useState<T>({ ...value });
  const [isDirty, setIsDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = isDirty;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** The last saved version the draft is based on. */
  const baseRef = useRef<T>(value);

  const markDirty = (dirty: boolean) => {
    setIsDirty(dirty);
    onDirtyChange?.(dirty);
  };

  useEffect(() => {
    const base = baseRef.current;
    baseRef.current = value;
    if (dirtyRef.current && base.id === value.id) {
      // Saved elsewhere (inspector, import) or our own save finished while typing: keep the unsaved edits.
      setDraft((d) => mergeDraft(base, d, value));
      return;
    }
    setDraft({ ...value });
    markDirty(false);
  }, [value]);

  const update = (updates: Partial<T>) => {
    setDraft((prev) => ({ ...prev, ...updates }));
    markDirty(true);
  };

  const saveRecord = (record: T, auto: boolean) => {
    baseRef.current = record;
    onSave(record, { auto });
    markDirty(false);
  };

  const prepared = prepare(draft);
  const save = (auto = false) => {
    if (prepared) saveRecord(prepared, auto);
  };

  /** Apply changes and save at once. Safe to call after an await: text typed meanwhile is kept. */
  const commit = (updates: Partial<T>) => {
    const next = { ...draftRef.current, ...updates };
    setDraft(next);
    saveRecord(next, false);
  };

  useAutosave(isDirty && prepared !== null, draft, () => save(true));

  return { draft, isDirty, canSave: isDirty && prepared !== null, update, save: () => save(), commit };
}

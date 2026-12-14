import { useMemo } from 'react';
import { drafts } from '@/services/drafts';
import { useEditorDraft } from '@/hooks/useEditorDraft';

const SAVE_DELAY_MS = 700;

/**
 * Text of the scratchpad, saved shortly after typing stops, and at once when
 * the scratchpad goes away (another case is opened). Use one instance per case.
 */
export function useScratchText(key: string, stored: string, save: (text: string) => Promise<void>) {
  const value = useMemo(() => ({ text: stored }), [stored]);
  const { draft, update } = useEditorDraft(value, { draftKey: key, onSave: (d) => save(d.text), always: true, delayMs: SAVE_DELAY_MS });
  return { text: draft.text, change: (text: string) => update({ text }), flush: () => void drafts.save(key) };
}

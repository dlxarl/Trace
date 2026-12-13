import { useCallback, useEffect, useRef, useState } from 'react';

const SAVE_DELAY_MS = 700;

/**
 * Text of the scratchpad, saved shortly after typing stops, and at once when
 * the scratchpad goes away (another case is opened). Use one instance per case.
 */
export function useScratchText(stored: string, save: (text: string) => Promise<void>) {
  const [text, setText] = useState(stored);
  const textRef = useRef(text);
  const savedRef = useRef(stored);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  const flush = useCallback(async () => {
    const value = textRef.current;
    if (value === savedRef.current) return;
    const before = savedRef.current;
    savedRef.current = value;
    try {
      await saveRef.current(value);
    } catch {
      // Not saved: the next edit or flush tries again.
      if (savedRef.current === value) savedRef.current = before;
    }
  }, []);

  const change = useCallback((value: string) => {
    textRef.current = value;
    setText(value);
  }, []);

  // Changed elsewhere (note editor, restore): follow it unless there are unsaved edits here.
  const seenRef = useRef(stored);
  useEffect(() => {
    if (stored === seenRef.current) return;
    seenRef.current = stored;
    if (textRef.current !== savedRef.current || stored === savedRef.current) return;
    savedRef.current = stored;
    change(stored);
  }, [stored, change]);

  useEffect(() => {
    if (text === savedRef.current) return;
    const t = setTimeout(flush, SAVE_DELAY_MS);
    return () => clearTimeout(t);
  }, [text, flush]);

  useEffect(() => () => void flush(), [flush]);

  return { text, change, flush };
}

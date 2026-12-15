/**
 * Tracks whether any open editor has unsaved edits and when something was last
 * saved, so the status bar and editors can show one consistent state.
 */
import { useSyncExternalStore } from 'react';

interface SaveState {
  /** Why the last attempt failed. */
  error: string | null;
  /** A required field is empty or wrong, so it cannot be saved yet. */
  blocked: boolean;
}

interface Snapshot {
  /** Records with unsaved edits. */
  dirty: number;
  blocked: number;
  failed: number;
  error: string | null;
  lastSavedAt: number | null;
}

const unsaved = new Map<string, SaveState>();
let lastSavedAt: number | null = null;
const EMPTY: Snapshot = { dirty: 0, blocked: 0, failed: 0, error: null, lastSavedAt: null };
let snap: Snapshot = EMPTY;
const listeners = new Set<() => void>();

function publish() {
  const states = [...unsaved.values()];
  const failed = states.filter((s) => s.error);
  snap = { dirty: states.length, blocked: states.filter((s) => s.blocked).length, failed: failed.length, error: failed[0]?.error ?? null, lastSavedAt };
  listeners.forEach((l) => l());
}

export function setSaveState(id: string, state: SaveState) {
  const had = unsaved.get(id);
  if (had && had.error === state.error && had.blocked === state.blocked) return;
  unsaved.set(id, state);
  publish();
}

export function clearSaveState(id: string) {
  if (unsaved.delete(id)) publish();
}

export function markSaved(now = Date.now()) {
  lastSavedAt = now;
  publish();
}

export function useSaveStatus(): Snapshot {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snap,
    () => snap,
  );
}

/** Text for the current state. `action` is what a click on it does. */
export function describeSave(s: Snapshot, autosave: boolean, now = Date.now()): { tone: 'failed' | 'dirty' | 'saved' | 'idle'; text: string; action?: 'retry' | 'save' } {
  if (s.failed > 0) return { tone: 'failed', text: 'Not saved · Retry', action: 'retry' };
  if (s.dirty > 0) {
    if (s.blocked === s.dirty) return { tone: 'dirty', text: 'Not saved: check the required fields' };
    if (autosave) return { tone: 'dirty', text: 'Saving…' };
    return { tone: 'dirty', text: s.dirty > 1 ? `${s.dirty} unsaved changes` : 'Unsaved changes', action: 'save' };
  }
  if (s.lastSavedAt) {
    const ago = now - s.lastSavedAt;
    if (ago < 5000) return { tone: 'saved', text: 'Saved' };
    return { tone: 'idle', text: `Saved ${new Date(s.lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` };
  }
  return { tone: 'idle', text: autosave ? 'Autosave on' : 'Autosave off' };
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDraftStore, draftKey } from '@/services/drafts';
import { describeSaveError } from '@/services/saveErrors';
import { describeSave } from '@/services/saveStatus';
import { createCloseGuard } from '../../electron/closeGuard';

type Rec = { id: string; name: string; note: string };
const KEY = draftKey('case-a', 'entity', 'e1');
const base: Rec = { id: 'e1', name: 'Old', note: '' };

/** A save that finishes only when told to. */
function slowSave() {
  const calls: { record: Rec; done: () => void; fail: (e: Error) => void }[] = [];
  const save = vi.fn((record: Rec) => new Promise<void>((res, rej) => calls.push({ record, done: () => res(), fail: rej })));
  return { save, calls };
}
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('unsaved drafts', () => {
  let autosave = true;
  let store: ReturnType<typeof createDraftStore>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    autosave = true;
    store = createDraftStore(() => autosave);
    store.opened(KEY);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('saves once, after typing stops', async () => {
    const save = vi.fn(async () => {});
    store.edit(KEY, base, { ...base, name: 'N' }, { save });
    await vi.advanceTimersByTimeAsync(800);
    store.edit(KEY, base, { ...base, name: 'New' }, { save });
    await vi.advanceTimersByTimeAsync(800);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...base, name: 'New' }, { auto: true });
    expect(store.state(KEY)).toBe('clean');
  });

  it('saves at once when the editor closes before the autosave delay', async () => {
    const save = vi.fn(async () => {});
    store.edit(KEY, base, { ...base, name: 'New' }, { save });
    store.closed(KEY);
    await settle();
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...base, name: 'New' }, { auto: true });
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('keeps the draft when autosave is off and the editor closes', async () => {
    autosave = false;
    const save = vi.fn(async () => {});
    store.edit(KEY, base, { ...base, name: 'New' }, { save });
    store.closed(KEY);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
    expect(store.needsAttention()).toBe(true);
    expect(await store.flush()).toBe(1);
    // Reopened: the edit is still there, on top of what changed meanwhile.
    expect(store.rebase(KEY, { ...base, note: 'changed elsewhere' })).toEqual({ id: 'e1', name: 'New', note: 'changed elsewhere' });
    expect(await store.flush({ all: true })).toBe(0);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('stays unsaved after a failed write and can be retried', async () => {
    const save = vi.fn<(r: Rec) => Promise<void>>().mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError')).mockResolvedValue(undefined);
    store.edit(KEY, base, { ...base, name: 'New' }, { save });
    await vi.advanceTimersByTimeAsync(1300);
    expect(store.state(KEY)).toBe('failed');
    expect(store.needsAttention()).toBe(true);
    expect(await store.flush()).toBe(0);
    expect(save).toHaveBeenLastCalledWith({ ...base, name: 'New' }, { auto: true });
    expect(store.state(KEY)).toBe('clean');
  });

  it('treats an error thrown before the write the same way', async () => {
    store.edit(KEY, base, { ...base, name: 'New' }, { save: () => { throw new Error('boom'); } });
    expect(await store.save(KEY)).toBe(false);
    expect(store.state(KEY)).toBe('failed');
  });

  it('saves again what was typed during a save', async () => {
    const { save, calls } = slowSave();
    store.edit(KEY, base, { ...base, name: 'One' }, { save });
    await vi.advanceTimersByTimeAsync(1300);
    store.edit(KEY, base, { ...base, name: 'Two' }, { save });
    calls[0].done();
    await settle();
    expect(store.state(KEY)).toBe('dirty');
    await vi.advanceTimersByTimeAsync(1300);
    expect(calls[1].record.name).toBe('Two');
    calls[1].done();
    await settle();
    expect(store.state(KEY)).toBe('clean');
  });

  it('never runs two writes of one record at the same time', async () => {
    const { save, calls } = slowSave();
    store.edit(KEY, base, { ...base, name: 'One' }, { save });
    void store.save(KEY);
    await settle();
    store.edit(KEY, base, { ...base, name: 'Two' }, { save });
    store.closed(KEY);
    await settle();
    expect(calls).toHaveLength(1);
    calls[0].done();
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1].record.name).toBe('Two');
    calls[1].done();
    await settle();
    expect(store.has(KEY)).toBe(false);
  });

  it('does not write a deleted record', async () => {
    const save = vi.fn(async () => {});
    store.edit(KEY, base, { ...base, name: 'New' }, { save });
    await store.discard((k) => k === KEY);
    store.closed(KEY);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
  });

  it('waits for a running write before a delete goes on', async () => {
    const { save, calls } = slowSave();
    store.edit(KEY, base, { ...base, name: 'New' }, { save });
    void store.save(KEY);
    await settle();
    let gone = false;
    void store.discard(() => true).then(() => (gone = true));
    await settle();
    expect(gone).toBe(false);
    calls[0].done();
    await settle();
    expect(gone).toBe(true);
    expect(store.has(KEY)).toBe(false);
  });

  it('retries for a closed editor on top of the stored record, or drops it when that is gone', async () => {
    autosave = false;
    const save = vi.fn(async () => {});
    let stored: Rec | null = { ...base, note: 'from the inspector' };
    const handlers = { save, load: async () => stored };
    store.edit(KEY, base, { ...base, name: 'New' }, handlers);
    store.closed(KEY);
    await store.flush({ all: true });
    expect(save).toHaveBeenCalledExactlyOnceWith({ id: 'e1', name: 'New', note: 'from the inspector' }, { auto: false });
    stored = null;
    store.edit(KEY, base, { ...base, name: 'Newer' }, handlers);
    expect(await store.flush({ all: true })).toBe(0);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('keeps a draft that cannot be saved yet', async () => {
    const save = vi.fn(async () => {});
    const prepare = (d: Rec) => (d.name.trim() ? d : null);
    store.edit(KEY, base, { ...base, name: ' ' }, { save, prepare });
    store.closed(KEY);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
    expect(store.has(KEY)).toBe(true);
    expect(store.needsAttention()).toBe(true);
  });
});

describe('what the user is told', () => {
  const snap = { dirty: 0, blocked: 0, failed: 0, error: null, lastSavedAt: 1000 };
  it('never says Saved while something is not', () => {
    expect(describeSave({ ...snap, dirty: 1, failed: 1, error: 'x' }, true, 1500)).toMatchObject({ tone: 'failed', action: 'retry' });
    expect(describeSave({ ...snap, dirty: 1, blocked: 1 }, true, 1500).text).toMatch(/required/);
    expect(describeSave({ ...snap, dirty: 2 }, false, 1500)).toMatchObject({ text: '2 unsaved changes', action: 'save' });
    expect(describeSave(snap, true, 1500).text).toBe('Saved');
  });
  it('explains common errors', () => {
    expect(describeSaveError(new DOMException('x', 'QuotaExceededError'))).toMatch(/storage is full/);
    expect(describeSaveError(new Error("Error invoking remote method 'entities:save': Error: ENOSPC: no space left on device, write"))).toBe('The disk is full.');
    expect(describeSaveError(new Error("Error invoking remote method 'entities:save': Error: Access denied"))).toBe('Access denied');
  });
});

describe('closing a window', () => {
  const win = {};
  it('closes without a question when everything was saved', async () => {
    const confirmLoss = vi.fn();
    const guard = createCloseGuard({ requestSave: async () => 0, confirmLoss });
    expect(guard.isCleared(win)).toBe(false);
    expect(await guard.clear(win)).toBe(true);
    expect(guard.isCleared(win)).toBe(true);
    expect(confirmLoss).not.toHaveBeenCalled();
  });
  it('stays open when the user keeps unsaved edits, and asks again next time', async () => {
    const confirmLoss = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const guard = createCloseGuard({ requestSave: async () => 2, confirmLoss });
    expect(await Promise.all([guard.clear(win), guard.clear(win)])).toEqual([false, false]);
    expect(confirmLoss).toHaveBeenCalledExactlyOnceWith(win, 2);
    expect(guard.isCleared(win)).toBe(false);
    expect(await guard.clear(win)).toBe(true);
  });
  it('asks when the page does not answer', async () => {
    const confirmLoss = vi.fn().mockResolvedValue(true);
    await createCloseGuard({ requestSave: async () => null, confirmLoss }).clear(win);
    expect(confirmLoss).toHaveBeenCalledWith(win, null);
  });
});

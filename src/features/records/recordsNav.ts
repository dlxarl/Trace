export interface RecordsKeyInput {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

export interface RecordsNavState {
  rowIds: ReadonlyArray<string>;
  activeIndex: number;
  selected: ReadonlySet<string>;
  /** 1 for table view; >= 1 for card grid view. */
  columns?: number;
}

export type RecordsNavAction =
  | { type: 'move'; index: number; selected?: Set<string> }
  | { type: 'toggle-select'; id: string; selected: Set<string> }
  | { type: 'select-all'; selected: Set<string> }
  | { type: 'clear-selection' }
  | { type: 'open'; id: string }
  | { type: 'delete'; ids: string[] }
  | { type: 'merge'; primaryId: string; otherIds: string[] }
  | { type: 'focus-tag'; selected?: Set<string> }
  | { type: 'focus-filter' }
  | { type: 'create' };

function clamp(idx: number, len: number): number {
  if (len <= 0) return -1;
  return Math.max(0, Math.min(len - 1, idx));
}

function addRange(base: ReadonlySet<string>, rowIds: ReadonlyArray<string>, from: number, to: number): Set<string> {
  const next = new Set(base);
  const lo = Math.max(0, Math.min(from, to));
  const hi = Math.min(rowIds.length - 1, Math.max(from, to));
  for (let i = lo; i <= hi; i++) next.add(rowIds[i]);
  return next;
}

/** Pure keyboard reducer for the Records table and card grid. */
export function stepRecordsKey(ev: RecordsKeyInput, state: RecordsNavState): RecordsNavAction | null {
  const { rowIds, selected } = state;
  const cols = Math.max(1, state.columns ?? 1);
  const len = rowIds.length;
  const mod = !!(ev.metaKey || ev.ctrlKey);
  const plain = !mod && !ev.altKey;

  if (plain && ev.key === '/') {
    return { type: 'focus-filter' };
  }
  if (plain && !ev.shiftKey && ev.key.toLowerCase() === 'n') {
    return { type: 'create' };
  }
  if (plain && ev.key === 'Escape' && selected.size > 0) {
    return { type: 'clear-selection' };
  }

  if (len === 0) return null;

  if (mod && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'a') {
    return { type: 'select-all', selected: new Set(rowIds) };
  }

  const cur = clamp(state.activeIndex < 0 ? 0 : state.activeIndex, len);
  const activeId = rowIds[cur];
  const visibleSelected = rowIds.filter((id) => selected.has(id));

  if (!mod && !ev.altKey && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
    const delta = ev.key === 'ArrowDown' ? cols : -cols;
    const next = state.activeIndex < 0 ? 0 : clamp(cur + delta, len);
    if (ev.shiftKey) {
      return { type: 'move', index: next, selected: addRange(selected, rowIds, cur, next) };
    }
    return { type: 'move', index: next };
  }

  if (!mod && !ev.altKey && cols > 1 && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) {
    const delta = ev.key === 'ArrowRight' ? 1 : -1;
    const next = state.activeIndex < 0 ? 0 : clamp(cur + delta, len);
    if (ev.shiftKey) {
      return { type: 'move', index: next, selected: addRange(selected, rowIds, cur, next) };
    }
    return { type: 'move', index: next };
  }

  if (plain && ev.key === 'Home') {
    return { type: 'move', index: 0 };
  }
  if (plain && ev.key === 'End') {
    return { type: 'move', index: len - 1 };
  }
  if (plain && ev.key === 'PageDown') {
    return { type: 'move', index: clamp(cur + cols * 10, len) };
  }
  if (plain && ev.key === 'PageUp') {
    return { type: 'move', index: clamp(cur - cols * 10, len) };
  }

  if (plain && (ev.key === ' ' || (!ev.shiftKey && ev.key.toLowerCase() === 'x'))) {
    const next = new Set(selected);
    if (next.has(activeId)) next.delete(activeId);
    else next.add(activeId);
    return { type: 'toggle-select', id: activeId, selected: next };
  }

  if (plain && !ev.shiftKey && ev.key === 'Enter') {
    return { type: 'open', id: activeId };
  }

  if ((plain && ev.key === 'Delete') || (mod && ev.key === 'Backspace')) {
    const ids = visibleSelected.length > 0 ? visibleSelected : [activeId];
    return { type: 'delete', ids };
  }

  if (plain && !ev.shiftKey && ev.key.toLowerCase() === 'm') {
    if (visibleSelected.length > 0) {
      return { type: 'merge', primaryId: visibleSelected[0], otherIds: visibleSelected.slice(1) };
    }
    return { type: 'merge', primaryId: activeId, otherIds: [] };
  }

  if (plain && !ev.shiftKey && ev.key.toLowerCase() === 't') {
    if (visibleSelected.length > 0) {
      return { type: 'focus-tag' };
    }
    const next = new Set(selected);
    next.add(activeId);
    return { type: 'focus-tag', selected: next };
  }

  return null;
}

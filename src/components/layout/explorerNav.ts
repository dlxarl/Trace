import type { Entity, Note, QuickSource, Relationship, Source } from '@/types';

export type ExplorerView = 'entities' | 'links' | 'sources' | 'notes' | 'tools';

export const EXPLORER_VIEWS: readonly ExplorerView[] = ['entities', 'links', 'sources', 'notes', 'tools'];

export interface ExplorerGroupNavRow {
  kind: 'group';
  key: string;
  groupType: string;
  collapsed: boolean;
}

export interface ExplorerItemNavRow {
  kind: 'item';
  key: string;
  itemType: 'entity' | 'relationship' | 'source' | 'note' | 'quick';
  id: string;
  title: string;
  parentGroup?: string;
}

export type ExplorerNavRow = ExplorerGroupNavRow | ExplorerItemNavRow;

export interface BuildExplorerRowsInput {
  view: ExplorerView;
  hasFilter: boolean;
  collapsedGroups: ReadonlySet<string>;
  groupedEntities: ReadonlyArray<{ type: string; label: string; items: ReadonlyArray<Entity> }>;
  relationships: ReadonlyArray<Relationship>;
  sources: ReadonlyArray<Source>;
  notes: ReadonlyArray<Note>;
  quickSources: ReadonlyArray<QuickSource>;
}

/** Flattens the visible rows in the Explorer pane for roving keyboard focus. */
export function buildExplorerRows(input: BuildExplorerRowsInput): ExplorerNavRow[] {
  const { view, hasFilter, collapsedGroups } = input;
  if (view === 'entities') {
    const out: ExplorerNavRow[] = [];
    for (const g of input.groupedEntities) {
      const collapsed = collapsedGroups.has(g.type) && !hasFilter;
      out.push({ kind: 'group', key: `group:${g.type}`, groupType: g.type, collapsed });
      if (!collapsed) {
        for (const ent of g.items) {
          out.push({
            kind: 'item',
            key: `entity:${ent.id}`,
            itemType: 'entity',
            id: ent.id,
            title: ent.name,
            parentGroup: g.type,
          });
        }
      }
    }
    return out;
  }
  if (view === 'links') {
    return input.relationships.map((r) => ({
      kind: 'item',
      key: `relationship:${r.id}`,
      itemType: 'relationship',
      id: r.id,
      title: `Rel: ${r.type}`,
    }));
  }
  if (view === 'sources') {
    return input.sources.map((s) => ({
      kind: 'item',
      key: `source:${s.id}`,
      itemType: 'source',
      id: s.id,
      title: s.title,
    }));
  }
  if (view === 'notes') {
    return input.notes.map((n) => ({
      kind: 'item',
      key: `note:${n.id}`,
      itemType: 'note',
      id: n.id,
      title: n.title,
    }));
  }
  return input.quickSources.map((qs) => ({
    kind: 'item',
    key: `quick:${qs.id}`,
    itemType: 'quick',
    id: qs.id,
    title: qs.title,
  }));
}

export interface KeyInput {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

export type ExplorerNavAction =
  | { type: 'focus'; index: number }
  | { type: 'toggle-group'; groupType: string }
  | { type: 'open'; row: ExplorerItemNavRow; pinned: boolean }
  | { type: 'delete'; row: ExplorerItemNavRow }
  | { type: 'focus-filter' }
  | { type: 'create' };

function clampIndex(idx: number, len: number): number {
  if (len <= 0) return -1;
  return Math.max(0, Math.min(len - 1, idx));
}

/** Pure keyboard reducer for the Explorer list. */
export function stepExplorerKey(ev: KeyInput, rows: ReadonlyArray<ExplorerNavRow>, activeIndex: number): ExplorerNavAction | null {
  const mod = !!(ev.metaKey || ev.ctrlKey);
  const plain = !mod && !ev.altKey;

  if (plain && ev.key === '/') {
    return { type: 'focus-filter' };
  }
  if (plain && !ev.shiftKey && ev.key.toLowerCase() === 'n') {
    return { type: 'create' };
  }

  const len = rows.length;
  if (len === 0) return null;
  const cur = clampIndex(activeIndex < 0 ? 0 : activeIndex, len);
  const row = rows[cur];

  if (plain && ev.key === 'ArrowDown') {
    return { type: 'focus', index: activeIndex < 0 ? 0 : clampIndex(cur + 1, len) };
  }
  if (plain && ev.key === 'ArrowUp') {
    return { type: 'focus', index: activeIndex < 0 ? 0 : clampIndex(cur - 1, len) };
  }
  if (plain && ev.key === 'Home') {
    return { type: 'focus', index: 0 };
  }
  if (plain && ev.key === 'End') {
    return { type: 'focus', index: len - 1 };
  }
  if (plain && ev.key === 'PageDown') {
    return { type: 'focus', index: clampIndex(cur + 10, len) };
  }
  if (plain && ev.key === 'PageUp') {
    return { type: 'focus', index: clampIndex(cur - 10, len) };
  }

  if (plain && ev.key === 'ArrowLeft') {
    if (row.kind === 'group' && !row.collapsed) {
      return { type: 'toggle-group', groupType: row.groupType };
    }
    if (row.kind === 'item' && row.parentGroup) {
      const parentIdx = rows.findIndex((r) => r.kind === 'group' && r.groupType === row.parentGroup);
      if (parentIdx >= 0) return { type: 'focus', index: parentIdx };
    }
    return null;
  }

  if (plain && ev.key === 'ArrowRight') {
    if (row.kind === 'group') {
      if (row.collapsed) return { type: 'toggle-group', groupType: row.groupType };
      if (cur + 1 < len && rows[cur + 1].kind === 'item') return { type: 'focus', index: cur + 1 };
    }
    return null;
  }

  if (ev.key === 'Enter' || (plain && ev.key === ' ')) {
    if (row.kind === 'group') {
      return { type: 'toggle-group', groupType: row.groupType };
    }
    const pinned = ev.key === 'Enter' && !!(ev.shiftKey || mod);
    return { type: 'open', row, pinned };
  }

  if ((plain && ev.key === 'Delete') || (mod && ev.key === 'Backspace')) {
    if (row.kind === 'item') {
      return { type: 'delete', row };
    }
  }

  return null;
}

/** Horizontal arrow cycling for the Explorer section tabs. */
export function stepExplorerTabKey(key: string, current: ExplorerView): ExplorerView | null {
  const idx = EXPLORER_VIEWS.indexOf(current);
  if (idx < 0) return null;
  if (key === 'ArrowRight') return EXPLORER_VIEWS[(idx + 1) % EXPLORER_VIEWS.length];
  if (key === 'ArrowLeft') return EXPLORER_VIEWS[(idx - 1 + EXPLORER_VIEWS.length) % EXPLORER_VIEWS.length];
  if (key === 'Home') return EXPLORER_VIEWS[0];
  if (key === 'End') return EXPLORER_VIEWS[EXPLORER_VIEWS.length - 1];
  return null;
}

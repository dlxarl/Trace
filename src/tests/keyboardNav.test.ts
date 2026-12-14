import { describe, expect, it } from 'vitest';
import { buildExplorerRows, stepExplorerKey, stepExplorerTabKey } from '../components/layout/explorerNav';
import { stepRecordsKey } from '../features/records/recordsNav';
import type { Entity } from '../types';

const entity = (id: string, name: string, type: Entity['type'] = 'person'): Entity => ({
  id,
  name,
  type,
  aliases: [],
  tags: [],
  attributes: {},
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  markdownBody: '',
});

describe('Explorer keyboard navigation', () => {
  const groups = [
    { type: 'person', label: 'Person', items: [entity('e1', 'Alice'), entity('e2', 'Bob')] },
    { type: 'domain', label: 'Domain', items: [entity('e3', 'example.com', 'domain')] },
  ];

  it('builds visible rows respecting collapsed groups unless a filter is active', () => {
    const open = buildExplorerRows({
      view: 'entities',
      hasFilter: false,
      collapsedGroups: new Set(['domain']),
      groupedEntities: groups,
      relationships: [],
      sources: [],
      notes: [],
      quickSources: [],
    });
    expect(open.map((r) => r.key)).toEqual(['group:person', 'entity:e1', 'entity:e2', 'group:domain']);

    const filtered = buildExplorerRows({
      view: 'entities',
      hasFilter: true,
      collapsedGroups: new Set(['domain']),
      groupedEntities: groups,
      relationships: [],
      sources: [],
      notes: [],
      quickSources: [],
    });
    expect(filtered.map((r) => r.key)).toContain('entity:e3');
  });

  it('moves up/down, collapses/expands groups with arrows, and jumps to parent group on ArrowLeft', () => {
    const rows = buildExplorerRows({
      view: 'entities',
      hasFilter: false,
      collapsedGroups: new Set(),
      groupedEntities: groups,
      relationships: [],
      sources: [],
      notes: [],
      quickSources: [],
    });

    expect(stepExplorerKey({ key: 'ArrowDown' }, rows, 0)).toEqual({ type: 'focus', index: 1 });
    expect(stepExplorerKey({ key: 'End' }, rows, 0)).toEqual({ type: 'focus', index: rows.length - 1 });
    expect(stepExplorerKey({ key: 'Home' }, rows, 3)).toEqual({ type: 'focus', index: 0 });

    // ArrowLeft on an item jumps to its parent group header
    expect(stepExplorerKey({ key: 'ArrowLeft' }, rows, 2)).toEqual({ type: 'focus', index: 0 });
    // ArrowLeft on an expanded group header collapses it
    expect(stepExplorerKey({ key: 'ArrowLeft' }, rows, 0)).toEqual({ type: 'toggle-group', groupType: 'person' });
    // ArrowRight on an expanded group moves to its first item
    expect(stepExplorerKey({ key: 'ArrowRight' }, rows, 0)).toEqual({ type: 'focus', index: 1 });
  });

  it('opens preview on Enter, pinned on Shift+Enter, deletes on Delete/Cmd+Backspace, and triggers filter/create', () => {
    const rows = buildExplorerRows({
      view: 'entities',
      hasFilter: false,
      collapsedGroups: new Set(),
      groupedEntities: groups,
      relationships: [],
      sources: [],
      notes: [],
      quickSources: [],
    });

    expect(stepExplorerKey({ key: 'Enter' }, rows, 1)).toMatchObject({ type: 'open', pinned: false });
    expect(stepExplorerKey({ key: 'Enter', shiftKey: true }, rows, 1)).toMatchObject({ type: 'open', pinned: true });
    expect(stepExplorerKey({ key: 'Delete' }, rows, 1)).toMatchObject({ type: 'delete' });
    expect(stepExplorerKey({ key: 'Backspace', metaKey: true }, rows, 2)).toMatchObject({ type: 'delete' });
    expect(stepExplorerKey({ key: '/' }, rows, 1)).toEqual({ type: 'focus-filter' });
    expect(stepExplorerKey({ key: 'n' }, rows, 1)).toEqual({ type: 'create' });
  });

  it('cycles Explorer section tabs with Left/Right/Home/End', () => {
    expect(stepExplorerTabKey('ArrowRight', 'entities')).toBe('links');
    expect(stepExplorerTabKey('ArrowLeft', 'entities')).toBe('tools');
    expect(stepExplorerTabKey('End', 'entities')).toBe('tools');
    expect(stepExplorerTabKey('Home', 'notes')).toBe('entities');
  });
});

describe('Records keyboard navigation', () => {
  const rowIds = ['e1', 'e2', 'e3', 'e4', 'e5'];

  it('moves through table rows and supports Shift+Arrow range selection', () => {
    expect(stepRecordsKey({ key: 'ArrowDown' }, { rowIds, activeIndex: 0, selected: new Set() })).toEqual({
      type: 'move',
      index: 1,
    });
    const shift = stepRecordsKey({ key: 'ArrowDown', shiftKey: true }, { rowIds, activeIndex: 1, selected: new Set() });
    expect(shift).toEqual({
      type: 'move',
      index: 2,
      selected: new Set(['e2', 'e3']),
    });
  });

  it('moves horizontally and vertically by grid column count in Cards mode', () => {
    expect(stepRecordsKey({ key: 'ArrowRight' }, { rowIds, activeIndex: 0, selected: new Set(), columns: 3 })).toEqual({
      type: 'move',
      index: 1,
    });
    expect(stepRecordsKey({ key: 'ArrowDown' }, { rowIds, activeIndex: 1, selected: new Set(), columns: 3 })).toEqual({
      type: 'move',
      index: 4,
    });
  });

  it('toggles selection on Space, selects all on Cmd/Ctrl+A, and clears selection on Escape', () => {
    const toggled = stepRecordsKey({ key: ' ' }, { rowIds, activeIndex: 2, selected: new Set(['e1']) });
    expect(toggled).toEqual({ type: 'toggle-select', id: 'e3', selected: new Set(['e1', 'e3']) });

    const all = stepRecordsKey({ key: 'a', metaKey: true }, { rowIds, activeIndex: 0, selected: new Set() });
    expect(all).toEqual({ type: 'select-all', selected: new Set(rowIds) });

    expect(stepRecordsKey({ key: 'Escape' }, { rowIds, activeIndex: 0, selected: new Set(['e1']) })).toEqual({
      type: 'clear-selection',
    });
  });

  it('opens focused record on Enter and dispatches bulk actions (delete, merge, tag, filter)', () => {
    expect(stepRecordsKey({ key: 'Enter' }, { rowIds, activeIndex: 3, selected: new Set() })).toEqual({
      type: 'open',
      id: 'e4',
    });
    expect(stepRecordsKey({ key: 'Delete' }, { rowIds, activeIndex: 0, selected: new Set(['e2', 'e4']) })).toEqual({
      type: 'delete',
      ids: ['e2', 'e4'],
    });
    expect(stepRecordsKey({ key: 'm' }, { rowIds, activeIndex: 0, selected: new Set(['e2', 'e4']) })).toEqual({
      type: 'merge',
      primaryId: 'e2',
      otherIds: ['e4'],
    });
    expect(stepRecordsKey({ key: 't' }, { rowIds, activeIndex: 1, selected: new Set() })).toEqual({
      type: 'focus-tag',
      selected: new Set(['e2']),
    });
    expect(stepRecordsKey({ key: '/' }, { rowIds, activeIndex: 0, selected: new Set() })).toEqual({
      type: 'focus-filter',
    });
  });
});

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Columns3,
  Download,
  FileSpreadsheet,
  FileText,
  GitMerge,
  LayoutGrid,
  Plus,
  Search,
  Table2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import saveAs from 'file-saver';
import { ENTITY_TYPES, type Entity, type EntityType, type ProjectData } from '@/types';
import { EntityIcon, getEntityTypeLabel } from '@/components/common/EntityIcon';
import { ActionMenu } from '@/components/common/ActionMenu';
import { EmptyState } from '@/components/common/EmptyState';
import { Select } from '@/components/common/Select';
import { TOOL_CATALOG, type ToolId } from '@/services/tools/catalog';
import {
  allAttributeKeys,
  allTags,
  applyTag,
  buildRecords,
  DEFAULT_RECORD_COLUMNS,
  filterRecords,
  groupRecords,
  loadSavedRecordViews,
  NO_RECORD_FILTER,
  sortRecords,
  storeSavedRecordViews,
  type BuiltinColumnKey,
  type BuiltinSortKey,
  type RecordColumnsConfig,
  type RecordFilter,
  type RecordGroupBy,
  type RecordRow,
  type SavedRecordView,
  type SortKey,
} from './buildRecords';
import { recordsToCsv, recordsToXlsx } from './exportRecords';
import { stepRecordsKey } from './recordsNav';

interface Props {
  projectData: ProjectData;
  onOpenEntity: (id: string, name: string) => void;
  onCreateEntity: () => void;
  /** Saves entities that were changed in bulk (tags). */
  onSaveEntities: (entities: Entity[]) => Promise<void>;
  onDeleteEntities: (ids: string[]) => void;
  /** Opens the merge dialog with this entity as the starting point. */
  onMerge: (id: string, others: string[]) => void;
  /** Opens Tools prefilled with the selected compatible entities for batch execution. */
  onRunTool?: (toolId: ToolId, entityIds: string[]) => void;
}

const VIEW_KEY = 'trace_records_view';
const fmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString([], { year: '2-digit', month: 'short', day: 'numeric' });
};

const BUILTIN_TABLE_COLS: { key: BuiltinColumnKey & BuiltinSortKey; label: string; className: string }[] = [
  { key: 'type', label: 'Type', className: 'w-[120px]' },
  { key: 'links', label: 'Links', className: 'w-[62px] text-right' },
  { key: 'unsourced', label: 'No source', className: 'w-[78px] text-right' },
  { key: 'rating', label: 'Rating', className: 'w-[62px]' },
  { key: 'updated_at', label: 'Changed', className: 'w-[104px]' },
];

const BUILTIN_TOGGLES: { key: BuiltinColumnKey; label: string }[] = [
  { key: 'type', label: 'Type' },
  { key: 'links', label: 'Links' },
  { key: 'unsourced', label: 'No source' },
  { key: 'rating', label: 'Rating' },
  { key: 'updated_at', label: 'Changed' },
  { key: 'tags', label: 'Tags' },
];

export const RecordsView: React.FC<Props> = ({
  projectData,
  onOpenEntity,
  onCreateEntity,
  onSaveEntities,
  onDeleteEntities,
  onMerge,
  onRunTool,
}) => {
  const projectId = projectData.project.id;
  const [filter, setFilter] = useState<RecordFilter>(NO_RECORD_FILTER);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'name', dir: 'asc' });
  const [groupBy, setGroupBy] = useState<RecordGroupBy>('none');
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set());
  const [columns, setColumns] = useState<RecordColumnsConfig>(DEFAULT_RECORD_COLUMNS);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [savedViews, setSavedViews] = useState<SavedRecordView[]>(() => loadSavedRecordViews(projectId));
  const [savingViewName, setSavingViewName] = useState<string | null>(null);
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null);

  const [view, setView] = useState<'table' | 'cards'>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'table';
    } catch {
      return 'table';
    }
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [cardCols, setCardCols] = useState<number>(3);
  const [tagText, setTagText] = useState('');
  const [busy, setBusy] = useState(false);

  const filterInputRef = useRef<HTMLInputElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const cardGridRef = useRef<HTMLDivElement>(null);
  const columnsBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSavedViews(loadSavedRecordViews(projectId));
    setActiveSavedId(null);
    setClosedGroups(new Set());
  }, [projectId]);

  useEffect(() => {
    if (!columnsOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (columnsBoxRef.current && !columnsBoxRef.current.contains(e.target as Node)) {
        setColumnsOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setColumnsOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onEsc);
    };
  }, [columnsOpen]);

  const all = useMemo(() => buildRecords(projectData), [projectData]);
  const tags = useMemo(() => allTags(all), [all]);
  const attrKeys = useMemo(() => allAttributeKeys(all), [all]);
  const rows = useMemo(() => sortRecords(filterRecords(all, filter), sort.key, sort.dir), [all, filter, sort]);
  const groups = useMemo(() => groupRecords(rows, groupBy), [rows, groupBy]);

  // Unique navigable row IDs in display order across expanded groups
  const rowIds = useMemo(() => {
    if (groupBy === 'none') return rows.map((r) => r.id);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const g of groups) {
      if (closedGroups.has(g.key)) continue;
      for (const r of g.rows) {
        if (!seen.has(r.id)) {
          seen.add(r.id);
          out.push(r.id);
        }
      }
    }
    return out;
  }, [rows, groups, groupBy, closedGroups]);

  // Selection only counts what still exists and is visible.
  const picked = useMemo(() => rows.filter((r) => selected.has(r.id)), [rows, selected]);
  const typesPresent = useMemo(() => ENTITY_TYPES.filter((t) => all.some((r) => r.type === t.type)), [all]);
  const filtered = !!(filter.query || filter.type || filter.tag || filter.links !== 'all');
  const runnableTools = useMemo(
    () =>
      TOOL_CATALOG.filter((t) => t.input.kind !== 'file')
        .map((t) => ({
          spec: t,
          ids: picked.filter((r) => t.input.entityTypes.includes(r.type)).map((r) => r.id),
        }))
        .filter((x) => x.ids.length > 0),
    [picked],
  );

  useEffect(() => {
    if (view !== 'cards' || !cardGridRef.current) return;
    const el = cardGridRef.current;
    const measure = () => {
      const children = Array.from(el.children) as HTMLElement[];
      if (children.length <= 1) {
        setCardCols(1);
        return;
      }
      const firstTop = children[0].offsetTop;
      let cols = 1;
      while (cols < children.length && Math.abs(children[cols].offsetTop - firstTop) < 4) cols++;
      setCardCols(Math.max(1, cols));
    };
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [view, rows.length, groupBy]);

  const activeIndex = focusedId ? rowIds.indexOf(focusedId) : -1;

  const focusRowAt = (idx: number) => {
    const id = rowIds[idx];
    if (!id) return;
    setFocusedId(id);
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(id)}"]`);
      el?.scrollIntoView({ block: 'nearest' });
    });
  };

  const setViewMode = (v: 'table' | 'cards') => {
    setView(v);
    setActiveSavedId(null);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* session only */
    }
  };
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allVisibleSelected = rows.length > 0 && picked.length === rows.length;
  const toggleAll = () => setSelected(allVisibleSelected ? new Set() : new Set(rows.map((r) => r.id)));
  const toggleGroupSelection = (groupRows: RecordRow[]) => {
    const ids = groupRows.map((r) => r.id);
    const allIn = ids.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (allIn) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };
  const toggleGroupCollapse = (key: string) =>
    setClosedGroups((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const sortBy = (key: SortKey) => {
    setActiveSavedId(null);
    setSort((s) =>
      s.key === key
        ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'name' || key === 'type' || key.startsWith('attr:') ? 'asc' : 'desc' },
    );
  };

  const toggleBuiltinColumn = (col: BuiltinColumnKey) => {
    setActiveSavedId(null);
    setColumns((prev) => ({
      ...prev,
      builtin: prev.builtin.includes(col) ? prev.builtin.filter((c) => c !== col) : [...prev.builtin, col],
    }));
  };

  const toggleAttrColumn = (attr: string) => {
    setActiveSavedId(null);
    setColumns((prev) => ({
      ...prev,
      attributes: prev.attributes.includes(attr) ? prev.attributes.filter((a) => a !== attr) : [...prev.attributes, attr],
    }));
  };

  const persistSavedViews = (next: SavedRecordView[]) => {
    setSavedViews(next);
    storeSavedRecordViews(projectId, next);
  };

  const saveCurrentView = () => {
    const name = (savingViewName ?? '').trim();
    if (!name) return;
    const id = `rv-${Date.now().toString(36)}`;
    const entry: SavedRecordView = {
      id,
      name: name.slice(0, 60),
      filter,
      columns,
      groupBy,
      sort,
      view,
    };
    persistSavedViews([...savedViews.filter((v) => v.name !== entry.name), entry].slice(-40));
    setActiveSavedId(id);
    setSavingViewName(null);
  };

  const applySavedView = (sv: SavedRecordView) => {
    setFilter(sv.filter);
    setColumns(sv.columns);
    setGroupBy(sv.groupBy);
    setSort(sv.sort);
    setView(sv.view);
    setActiveSavedId(sv.id);
    setClosedGroups(new Set());
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    const targetRows = picked.length > 0 ? picked : rows;
    if (targetRows.length === 0) return;
    const baseSlug = (projectData.project.name || 'records').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'records';
    if (format === 'csv') {
      const csv = recordsToCsv(targetRows, columns);
      saveAs(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${baseSlug}-records.csv`);
    } else {
      const bytes = await recordsToXlsx(targetRows, columns, projectData.project.name || 'Records');
      saveAs(
        new Blob([bytes.buffer as ArrayBuffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `${baseSlug}-records.xlsx`,
      );
    }
  };

  const bulkTag = async (mode: 'add' | 'remove') => {
    const changed = applyTag(projectData.entities, new Set(picked.map((r) => r.id)), tagText, mode);
    if (changed.length === 0) return;
    setBusy(true);
    try {
      await onSaveEntities(changed);
      setTagText('');
    } finally {
      setBusy(false);
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') {
      return;
    }
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;

    const action = stepRecordsKey(e, {
      rowIds,
      activeIndex,
      selected,
      columns: view === 'cards' ? cardCols : 1,
    });
    if (!action) return;
    e.preventDefault();

    if (action.type === 'move') {
      if (action.selected) setSelected(action.selected);
      focusRowAt(action.index);
    } else if (action.type === 'toggle-select') {
      setFocusedId(action.id);
      setSelected(action.selected);
    } else if (action.type === 'select-all') {
      setSelected(action.selected);
    } else if (action.type === 'clear-selection') {
      setSelected(new Set());
    } else if (action.type === 'open') {
      const row = rows.find((r) => r.id === action.id);
      if (row) onOpenEntity(row.id, row.name);
    } else if (action.type === 'delete') {
      onDeleteEntities(action.ids);
    } else if (action.type === 'merge') {
      onMerge(action.primaryId, action.otherIds);
    } else if (action.type === 'focus-tag') {
      if (action.selected) setSelected(action.selected);
      requestAnimationFrame(() => tagInputRef.current?.focus());
    } else if (action.type === 'focus-filter') {
      filterInputRef.current?.focus();
      filterInputRef.current?.select();
    } else if (action.type === 'create') {
      onCreateEntity();
    }
  };

  const visibleBuiltinCols = useMemo(
    () => BUILTIN_TABLE_COLS.filter((c) => columns.builtin.includes(c.key)),
    [columns.builtin],
  );
  const showTagsCol = columns.builtin.includes('tags');
  const totalTableCols = 2 + visibleBuiltinCols.length + columns.attributes.length + (showTagsCol ? 1 : 0);

  const Chips: React.FC<{ r: RecordRow }> = ({ r }) => (
    <span className="flex flex-wrap gap-1">
      {r.tags.slice(0, 4).map((t) => (
        <button
          key={t}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setActiveSavedId(null);
            setFilter((f) => ({ ...f, tag: t }));
          }}
          className="px-1.5 h-[16px] rounded-full border border-[var(--t-border)] text-[10px] text-zinc-400 hover:text-zinc-100"
          title={`Show only “${t}”`}
        >
          {t}
        </button>
      ))}
      {r.tags.length > 4 && <span className="text-[10px] text-zinc-600">+{r.tags.length - 4}</span>}
    </span>
  );

  const renderTableRow = (r: RecordRow, groupKey?: string) => {
    const isSelected = selected.has(r.id);
    const isFocused = focusedId === r.id;
    return (
      <tr
        key={groupKey ? `${groupKey}:${r.id}` : r.id}
        data-record-id={r.id}
        aria-selected={isSelected}
        onClick={() => {
          setFocusedId(r.id);
          onOpenEntity(r.id, r.name);
        }}
        className={`h-[28px] border-b border-[var(--t-border-subtle)] cursor-pointer ${
          isSelected ? 'bg-[var(--t-active)]' : isFocused ? 'bg-[var(--t-hover)]' : 'hover:bg-[var(--t-hover)]'
        } ${isFocused ? 'shadow-[inset_2px_0_0_var(--t-accent-strong)]' : ''}`}
      >
        <td className="pl-3" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            tabIndex={-1}
            className="accent-[var(--t-accent)]"
            aria-label={`Select ${r.name}`}
            checked={isSelected}
            onChange={() => {
              setFocusedId(r.id);
              toggle(r.id);
            }}
          />
        </td>
        <td className="px-2 max-w-[240px]">
          <div className="flex items-center gap-2 min-w-0 text-left">
            <EntityIcon type={r.type} className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate text-zinc-100">{r.name}</span>
            {r.aliases[0] && (
              <span className="truncate text-[10.5px] text-zinc-500 max-[1280px]:hidden">
                aka {r.aliases[0]}
                {r.aliases.length > 1 ? ` +${r.aliases.length - 1}` : ''}
              </span>
            )}
          </div>
        </td>
        {columns.builtin.includes('type') && <td className="px-2 text-zinc-400 whitespace-nowrap">{getEntityTypeLabel(r.type)}</td>}
        {columns.builtin.includes('links') && <td className="px-2 text-right font-mono tabular-nums text-zinc-300 whitespace-nowrap">{r.links}</td>}
        {columns.builtin.includes('unsourced') && (
          <td className={`px-2 text-right font-mono tabular-nums whitespace-nowrap ${r.unsourced ? 'text-amber-400' : 'text-zinc-600'}`}>{r.unsourced || '–'}</td>
        )}
        {columns.builtin.includes('rating') && (
          <td className="px-2 font-mono text-zinc-300 whitespace-nowrap">{r.rating || <span className="text-zinc-600">–</span>}</td>
        )}
        {columns.builtin.includes('updated_at') && <td className="px-2 text-zinc-500 whitespace-nowrap">{fmt(r.updated_at)}</td>}
        {columns.attributes.map((attr) => (
          <td key={attr} className="px-2 max-w-[200px] truncate text-zinc-300" title={r.attributes[attr] || undefined}>
            {r.attributes[attr] || <span className="text-zinc-600">–</span>}
          </td>
        ))}
        {showTagsCol && (
          <td className="pl-2 pr-3">
            <Chips r={r} />
          </td>
        )}
      </tr>
    );
  };

  const renderCard = (r: RecordRow, groupKey?: string) => {
    const isSelected = selected.has(r.id);
    const isFocused = focusedId === r.id;
    return (
      <div
        key={groupKey ? `${groupKey}:${r.id}` : r.id}
        role="listitem"
        data-record-id={r.id}
        onClick={() => {
          setFocusedId(r.id);
          onOpenEntity(r.id, r.name);
        }}
        className={`relative rounded-[4px] border p-3 cursor-pointer ${
          isSelected
            ? 'border-[var(--t-accent)] bg-[var(--t-active)]'
            : 'border-[var(--t-border)] bg-[var(--t-panel)] hover:border-[var(--t-border-hover)]'
        } ${isFocused ? 'ring-1 ring-[var(--t-accent-strong)]' : ''}`}
      >
        <input
          type="checkbox"
          tabIndex={-1}
          className="accent-[var(--t-accent)] absolute top-2.5 right-2.5"
          aria-label={`Select ${r.name}`}
          checked={isSelected}
          onClick={(e) => e.stopPropagation()}
          onChange={() => {
            setFocusedId(r.id);
            toggle(r.id);
          }}
        />
        <div className="flex items-start gap-2 pr-6">
          <EntityIcon type={r.type} className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-[12.5px] font-semibold text-zinc-100 truncate">{r.name}</div>
            <div className="text-[11px] text-zinc-500 truncate">
              {getEntityTypeLabel(r.type)}
              {r.aliases[0] ? ` · aka ${r.aliases[0]}` : ''}
            </div>
          </div>
        </div>
        <div className="mt-2.5 flex items-center gap-3 text-[11px] text-zinc-400">
          <span>
            {r.links} link{r.links === 1 ? '' : 's'}
          </span>
          {r.unsourced > 0 && <span className="text-amber-400">{r.unsourced} without source</span>}
          {r.rating && <span className="font-mono text-zinc-300">{r.rating}</span>}
        </div>
        {columns.attributes.length > 0 && (
          <dl className="mt-2 space-y-0.5 text-[11px]">
            {columns.attributes.map((attr) =>
              r.attributes[attr] ? (
                <div key={attr} className="flex items-baseline gap-1.5 min-w-0">
                  <dt className="font-mono text-[10px] text-zinc-500 shrink-0">{attr}:</dt>
                  <dd className="text-zinc-300 truncate">{r.attributes[attr]}</dd>
                </div>
              ) : null,
            )}
          </dl>
        )}
        {showTagsCol && r.tags.length > 0 && (
          <div className="mt-2">
            <Chips r={r} />
          </div>
        )}
        <div className="mt-2 text-[10.5px] text-zinc-500">Changed {fmt(r.updated_at)}</div>
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col bg-[var(--t-bg)] text-[12px]">
      <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-2 py-1.5 border-b border-[var(--t-border)] bg-[var(--t-panel)]">
        <span className="t-label mr-1">Records</span>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={filterInputRef}
            className="t-input !h-[24px] !pl-7 w-[190px]"
            placeholder="Name, alias, tag, attr…"
            aria-label="Filter records"
            value={filter.query}
            onChange={(e) => {
              setActiveSavedId(null);
              setFilter((f) => ({ ...f, query: e.target.value }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                if (filter.query) setFilter((f) => ({ ...f, query: '' }));
                else listRef.current?.focus();
              } else if (e.key === 'ArrowDown' && rowIds.length > 0) {
                e.preventDefault();
                listRef.current?.focus();
                focusRowAt(0);
              }
            }}
          />
        </div>
        <Select
          aria-label="Type"
          className="t-input !h-[24px] !w-auto"
          value={filter.type}
          onChange={(e) => {
            setActiveSavedId(null);
            setFilter((f) => ({ ...f, type: e.target.value as EntityType | '' }));
          }}
        >
          <option value="">All types</option>
          {typesPresent.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Tag"
          className="t-input !h-[24px] !w-auto"
          value={filter.tag}
          onChange={(e) => {
            setActiveSavedId(null);
            setFilter((f) => ({ ...f, tag: e.target.value }));
          }}
          disabled={tags.length === 0}
        >
          <option value="">{tags.length ? 'All tags' : 'No tags yet'}</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Links"
          className="t-input !h-[24px] !w-auto"
          value={filter.links}
          onChange={(e) => {
            setActiveSavedId(null);
            setFilter((f) => ({ ...f, links: e.target.value as RecordFilter['links'] }));
          }}
        >
          <option value="all">Any links</option>
          <option value="none">No links at all</option>
          <option value="unsourced">Has links without a source</option>
        </Select>
        <Select
          aria-label="Group records by"
          className="t-input !h-[24px] !w-auto"
          value={groupBy}
          onChange={(e) => {
            setActiveSavedId(null);
            setGroupBy(e.target.value as RecordGroupBy);
            setClosedGroups(new Set());
          }}
        >
          <option value="none">No grouping</option>
          <option value="type">Group by type</option>
          <option value="tag">Group by tag</option>
        </Select>

        {filtered && (
          <button
            type="button"
            className="text-zinc-500 hover:text-zinc-200 px-1"
            onClick={() => {
              setActiveSavedId(null);
              setFilter(NO_RECORD_FILTER);
            }}
          >
            Reset
          </button>
        )}

        <div className="flex-1" />

        <span className="font-mono text-[10.5px] text-zinc-500 tabular-nums px-1">
          {filtered ? `${rows.length} of ${all.length}` : `${all.length} records`}
        </span>

        {/* Columns picker (built-in + case attributes) */}
        <div ref={columnsBoxRef} className="relative">
          <button
            type="button"
            className="t-btn"
            aria-expanded={columnsOpen}
            aria-haspopup="dialog"
            onClick={() => setColumnsOpen((o) => !o)}
            title="Choose visible built-in and attribute columns"
          >
            <Columns3 className="w-3 h-3" />
            Columns{columns.attributes.length > 0 ? ` (+${columns.attributes.length})` : ''}
          </button>
          {columnsOpen && (
            <div
              role="dialog"
              aria-label="Columns"
              className="absolute left-0 top-[calc(100%+4px)] z-30 w-[230px] max-h-[340px] overflow-y-auto rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)] shadow-lg p-2 space-y-2 text-[11.5px]"
            >
              <div>
                <div className="t-label px-1 pb-1">Standard columns</div>
                {BUILTIN_TOGGLES.map((col) => (
                  <label key={col.key} className="flex items-center gap-2 px-1.5 h-[24px] rounded-[3px] hover:bg-[var(--t-hover)] cursor-pointer">
                    <input
                      type="checkbox"
                      className="accent-[var(--t-accent)]"
                      checked={columns.builtin.includes(col.key)}
                      onChange={() => toggleBuiltinColumn(col.key)}
                    />
                    <span className="text-zinc-200">{col.label}</span>
                  </label>
                ))}
              </div>
              <div className="border-t border-[var(--t-border-subtle)] pt-1.5">
                <div className="flex items-center justify-between px-1 pb-1">
                  <span className="t-label">Attribute columns</span>
                  {columns.attributes.length > 0 && (
                    <button
                      type="button"
                      className="text-[10.5px] text-zinc-400 hover:text-zinc-200"
                      onClick={() => {
                        setActiveSavedId(null);
                        setColumns((p) => ({ ...p, attributes: [] }));
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {attrKeys.length === 0 ? (
                  <div className="px-1.5 py-1 text-[11px] text-zinc-500">No entity attributes in this case yet.</div>
                ) : (
                  attrKeys.map((attr) => (
                    <label key={attr} className="flex items-center gap-2 px-1.5 h-[24px] rounded-[3px] hover:bg-[var(--t-hover)] cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-[var(--t-accent)]"
                        checked={columns.attributes.includes(attr)}
                        onChange={() => toggleAttrColumn(attr)}
                      />
                      <span className="font-mono text-[11px] text-zinc-300 truncate">{attr}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Save view */}
        {savingViewName === null ? (
          <button
            type="button"
            className="t-btn"
            onClick={() => setSavingViewName(filter.type || filter.tag || (groupBy !== 'none' ? `By ${groupBy}` : 'Custom view'))}
            title="Save current filters, columns, grouping and sort as a view"
          >
            <Bookmark className="w-3 h-3" />
            Save view
          </button>
        ) : (
          <span className="flex items-center gap-1">
            <input
              className="t-input !h-[24px] w-[140px]"
              autoFocus
              value={savingViewName}
              onChange={(e) => setSavingViewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveCurrentView();
                else if (e.key === 'Escape') setSavingViewName(null);
              }}
              aria-label="Saved view name"
            />
            <button type="button" className="t-btn t-btn-primary" onClick={saveCurrentView}>
              Save
            </button>
            <button type="button" className="t-btn" onClick={() => setSavingViewName(null)}>
              Cancel
            </button>
          </span>
        )}

        {/* Export CSV / XLSX */}
        <ActionMenu
          label={
            <>
              <Download className="w-3 h-3" />
              Export
            </>
          }
          title={picked.length > 0 ? `Export ${picked.length} selected record(s)` : `Export ${rows.length} shown record(s)`}
          groups={[
            {
              heading: picked.length > 0 ? `Export ${picked.length} selected` : `Export ${rows.length} shown`,
              actions: [
                {
                  label: 'Export CSV (.csv)',
                  icon: <FileText className="w-3.5 h-3.5" />,
                  disabled: rows.length === 0,
                  onSelect: () => void handleExport('csv'),
                },
                {
                  label: 'Export Excel (.xlsx)',
                  icon: <FileSpreadsheet className="w-3.5 h-3.5" />,
                  disabled: rows.length === 0,
                  onSelect: () => void handleExport('xlsx'),
                },
              ],
            },
          ]}
        />

        <div className="flex border border-[var(--t-border)] rounded-[3px] overflow-hidden h-[24px]" role="radiogroup" aria-label="View">
          {([
            ['table', 'Table', Table2],
            ['cards', 'Cards', LayoutGrid],
          ] as const).map(([id, name, Icon]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={view === id}
              data-focus-inset
              onClick={() => setViewMode(id)}
              className={`px-2.5 flex items-center gap-1 text-[11px] border-l border-[var(--t-border)] first:border-l-0 ${
                view === id ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3 h-3" />
              {name}
            </button>
          ))}
        </div>
        <button type="button" className="t-btn t-btn-primary" onClick={onCreateEntity}>
          <Plus className="w-3 h-3" />
          Entity
        </button>
      </div>

      {savedViews.length > 0 && (
        <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-2 py-1 border-b border-[var(--t-border)] bg-[var(--t-bg)] text-[11.5px]" aria-label="Saved record views">
          <span className="t-label mr-1">Views</span>
          {savedViews.map((sv) => {
            const isActive = activeSavedId === sv.id;
            return (
              <span
                key={sv.id}
                className={`inline-flex items-center rounded-full border overflow-hidden ${
                  isActive ? 'border-[var(--t-accent)] bg-[var(--t-active)]' : 'border-[var(--t-border)]'
                }`}
              >
                <button
                  type="button"
                  className="pl-2 pr-1.5 h-[22px] text-zinc-200 hover:bg-[var(--t-hover)]"
                  onClick={() => applySavedView(sv)}
                  title={`Apply view “${sv.name}”`}
                >
                  {sv.name}
                </button>
                <button
                  type="button"
                  className="px-1.5 h-[22px] text-zinc-500 hover:text-rose-400 hover:bg-[var(--t-hover)]"
                  onClick={() => {
                    if (activeSavedId === sv.id) setActiveSavedId(null);
                    persistSavedViews(savedViews.filter((x) => x.id !== sv.id));
                  }}
                  aria-label={`Delete saved view ${sv.name}`}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      {picked.length > 0 && (
        <div
          role="region"
          aria-label="Selected records"
          className="shrink-0 flex flex-wrap items-center gap-1.5 px-2 py-1.5 border-b border-[var(--t-border)] bg-[var(--t-active)]"
        >
          <span className="text-zinc-100 font-medium">{picked.length} selected</span>
          <input
            ref={tagInputRef}
            className="t-input !h-[24px] w-[130px]"
            list="records-tags"
            placeholder="Tag"
            aria-label="Tag to add or remove"
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && tagText.trim()) {
                e.preventDefault();
                void bulkTag('add');
              } else if (e.key === 'Escape') {
                e.preventDefault();
                listRef.current?.focus();
              }
            }}
          />
          <datalist id="records-tags">
            {tags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <button type="button" className="t-btn" disabled={busy || !tagText.trim()} onClick={() => bulkTag('add')}>
            <Tag className="w-3 h-3" />
            Add tag
          </button>
          <button type="button" className="t-btn" disabled={busy || !tagText.trim()} onClick={() => bulkTag('remove')}>
            Remove tag
          </button>
          <button
            type="button"
            className="t-btn"
            onClick={() => onMerge(picked[0].id, picked.slice(1).map((r) => r.id))}
            title="Combine duplicates: choose which entity to keep in the next step"
          >
            <GitMerge className="w-3 h-3" />
            Merge…
          </button>
          {onRunTool && runnableTools.length > 0 && (
            <ActionMenu
              label="Run tool…"
              title="Run an OSINT tool on the selected matching entities"
              groups={[
                {
                  heading: picked.length > 1 ? 'Batch run on selected' : 'Run OSINT tool',
                  actions: runnableTools.map(({ spec, ids }) => ({
                    label: spec.name,
                    icon: <Blocks className="w-3.5 h-3.5" />,
                    hint: `${ids.length} ${ids.length === 1 ? 'entity' : 'entities'}`,
                    onSelect: () => onRunTool(spec.id, ids),
                  })),
                },
              ]}
            />
          )}
          <button type="button" className="t-btn" onClick={() => void handleExport('csv')}>
            <FileText className="w-3 h-3" />
            CSV
          </button>
          <button type="button" className="t-btn" onClick={() => void handleExport('xlsx')}>
            <FileSpreadsheet className="w-3 h-3" />
            XLSX
          </button>
          <button type="button" className="t-btn t-btn-danger" onClick={() => onDeleteEntities(picked.map((r) => r.id))}>
            <Trash2 className="w-3 h-3" />
            Delete
          </button>
          <div className="flex-1" />
          <button type="button" className="t-icon-btn" title="Clear selection  (Esc)" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
            <X />
          </button>
        </div>
      )}

      <div
        ref={listRef}
        tabIndex={rowIds.length > 0 ? 0 : -1}
        data-focus-inset
        aria-label="Records list"
        onFocus={() => {
          if (activeIndex < 0 && rowIds.length > 0) {
            setFocusedId(rowIds[0]);
          }
        }}
        onKeyDown={handleListKeyDown}
        className="flex-1 min-h-0 overflow-auto outline-none"
      >
        {rows.length === 0 ? (
          all.length === 0 ? (
            <EmptyState
              icon={<Table2 />}
              title="No entities in this case yet"
              description="Every entity in the investigation appears here as a sortable table or card grid for bulk tagging, merging, and cleanup."
              actions={
                <button type="button" className="t-btn t-btn-primary" onClick={onCreateEntity}>
                  <Plus className="w-3 h-3" />
                  <span>Add first entity</span>
                </button>
              }
            />
          ) : (
            <EmptyState
              icon={<Search />}
              title="No records match these filters"
              description="Clear or broaden the query, entity type, tag, or link filter."
              actions={
                <button type="button" className="t-btn" onClick={() => setFilter(NO_RECORD_FILTER)}>
                  Reset filters
                </button>
              }
            />
          )
        ) : view === 'table' ? (
          <table className="w-full border-collapse" aria-label="Records">
            <thead className="sticky top-0 z-10 bg-[var(--t-panel)]">
              <tr className="h-[26px] border-b border-[var(--t-border)] text-left">
                <th className="w-[32px] pl-3">
                  <input
                    type="checkbox"
                    className="accent-[var(--t-accent)]"
                    aria-label="Select all shown"
                    checked={allVisibleSelected}
                    onChange={toggleAll}
                  />
                </th>
                <th
                  aria-sort={sort.key === 'name' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="px-2 font-normal flex-1 min-w-[180px]"
                >
                  <button
                    type="button"
                    onClick={() => sortBy('name')}
                    className={`inline-flex items-center gap-1 t-label hover:!text-zinc-200 ${sort.key === 'name' ? '!text-zinc-200' : ''}`}
                  >
                    Name
                    {sort.key === 'name' && (sort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                  </button>
                </th>
                {visibleBuiltinCols.map((c) => (
                  <th
                    key={c.key}
                    aria-sort={sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={`px-2 font-normal ${c.className.includes('text-right') ? 'text-right' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => sortBy(c.key)}
                      className={`inline-flex items-center gap-1 t-label hover:!text-zinc-200 ${sort.key === c.key ? '!text-zinc-200' : ''}`}
                    >
                      {c.label}
                      {sort.key === c.key && (sort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                    </button>
                  </th>
                ))}
                {columns.attributes.map((attr) => {
                  const sk: SortKey = `attr:${attr}`;
                  return (
                    <th
                      key={attr}
                      aria-sort={sort.key === sk ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="px-2 font-normal"
                    >
                      <button
                        type="button"
                        onClick={() => sortBy(sk)}
                        className={`inline-flex items-center gap-1 t-label hover:!text-zinc-200 ${sort.key === sk ? '!text-zinc-200' : ''}`}
                      >
                        {attr}
                        {sort.key === sk && (sort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                      </button>
                    </th>
                  );
                })}
                {showTagsCol && (
                  <th className="px-2 text-left">
                    <span className="t-label">Tags</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {groupBy === 'none'
                ? rows.map((r) => renderTableRow(r))
                : groups.map((g) => {
                    const open = !closedGroups.has(g.key);
                    const allGroupSelected = g.rows.length > 0 && g.rows.every((r) => selected.has(r.id));
                    return (
                      <React.Fragment key={g.key}>
                        <tr className="h-[28px] bg-[var(--t-raised)] border-b border-[var(--t-border-subtle)]">
                          <td className="pl-3">
                            <input
                              type="checkbox"
                              className="accent-[var(--t-accent)]"
                              aria-label={`Select group ${g.label}`}
                              checked={allGroupSelected}
                              onChange={() => toggleGroupSelection(g.rows)}
                            />
                          </td>
                          <td colSpan={totalTableCols - 1} className="px-2">
                            <button
                              type="button"
                              aria-expanded={open}
                              onClick={() => toggleGroupCollapse(g.key)}
                              className="inline-flex items-center gap-1.5 font-medium text-zinc-200 hover:text-zinc-50"
                            >
                              {open ? <ChevronDown className="w-3.5 h-3.5 text-zinc-400" /> : <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />}
                              <span>{g.label}</span>
                              <span className="font-mono text-[11px] font-normal text-zinc-500">{g.rows.length}</span>
                            </button>
                          </td>
                        </tr>
                        {open && g.rows.map((r) => renderTableRow(r, g.key))}
                      </React.Fragment>
                    );
                  })}
            </tbody>
          </table>
        ) : groupBy === 'none' ? (
          <div
            ref={cardGridRef}
            className="p-3 grid gap-2.5"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}
            role="list"
            aria-label="Records"
          >
            {rows.map((r) => renderCard(r))}
          </div>
        ) : (
          <div className="p-3 space-y-4">
            {groups.map((g) => {
              const open = !closedGroups.has(g.key);
              const allGroupSelected = g.rows.length > 0 && g.rows.every((r) => selected.has(r.id));
              return (
                <section key={g.key} className="space-y-2">
                  <div className="flex items-center gap-2 px-1">
                    <input
                      type="checkbox"
                      className="accent-[var(--t-accent)]"
                      aria-label={`Select group ${g.label}`}
                      checked={allGroupSelected}
                      onChange={() => toggleGroupSelection(g.rows)}
                    />
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => toggleGroupCollapse(g.key)}
                      className="inline-flex items-center gap-1.5 font-medium text-zinc-200 hover:text-zinc-50"
                    >
                      {open ? <ChevronDown className="w-3.5 h-3.5 text-zinc-400" /> : <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />}
                      <span>{g.label}</span>
                      <span className="font-mono text-[11px] font-normal text-zinc-500">{g.rows.length}</span>
                    </button>
                  </div>
                  {open && (
                    <div
                      className="grid gap-2.5"
                      style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}
                      role="list"
                      aria-label={g.label}
                    >
                      {g.rows.map((r) => renderCard(r, g.key))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

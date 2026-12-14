import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Entity,
  EntityType,
  ENTITY_TYPES,
  ProjectData,
  ProjectSummary,
  QuickSource,
  TabType,
  Workspace,
} from '@/types';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ApiQuickSourceModal } from '@/components/modals/ApiQuickSourceModal';
import { isSafeUrl } from '@/utils/url';
import {
  ChevronRight,
  Plus,
  Trash2,
  ExternalLink,
  Bookmark,
  X,
  Play,
  Filter,
  ArrowDownAZ,
  ArrowDownWideNarrow,
} from 'lucide-react';
import { ActivityRail } from './ActivityRail';
import { ExplorerContextMenu, type ExplorerContextMenuState } from './ExplorerContextMenu';
import { buildExplorerRows, stepExplorerKey, stepExplorerTabKey, type ExplorerItemNavRow, type ExplorerView } from './explorerNav';
import { EmptyState } from '@/components/common/EmptyState';
import { NewQuickSourceModal } from '@/components/modals/NewQuickSourceModal';
import { OSINT_STARTER_PACK } from '@/services/quickSources/starterPack';
interface LeftSidebarProps {
  isOpen: boolean;
  onToggle: () => void;
  workspace: Workspace;
  projects: ProjectSummary[];
  activeProjectId?: string;
  projectData?: ProjectData | null;
  onSelectProject: (projectId: string) => void;
  onCreateProjectModal: () => void;
  onDeleteProject: (projectId: string) => void;
  activeTabType?: TabType;
  activeTargetId?: string;
  onOpenTab: (type: TabType, targetId?: string, title?: string, options?: { isPreview?: boolean; isPinned?: boolean }) => void;
  onCreateEntityModal: (defaultType?: EntityType) => void;
  onCreateRelationshipModal: (sourceEntityId?: string) => void;
  onCreateSourceModal: () => void;
  onCreateNoteModal: () => void;
  onExportZip: () => void;
  onImportZip: () => void;
  onImportData?: () => void;
  onRebuildIndex: () => void;
  onDeleteEntity?: (id: string) => void;
  onDeleteRelationship?: (id: string) => void;
  onDeleteSource?: (id: string) => void;
  onDeleteNote?: (id: string) => void;
  quickSources?: QuickSource[];
  onAddQuickSource?: (qs: Omit<QuickSource, 'id' | 'created_at'>) => void;
  onRemoveQuickSource?: (id: string) => void;
  onTogglePinQuickSource?: (sourceId: string) => void;
  isSourceQuickPinned?: (sourceId: string) => boolean;
  entities?: Entity[];
  onAttachSourceToEntity?: (entityId: string, title: string, url: string, content: string) => Promise<void> | void;
  onAddEntityAttribute?: (entityId: string, key: string, value: any) => Promise<void> | void;
  onCreateNoteOnEntity?: (entityId: string, title: string, content: string) => Promise<void> | void;
  onUpdateQuickSource?: (qs: QuickSource) => void;
  onOpenRelationshipDiscovery?: () => void;
  isDesktop?: boolean;
  onOpenInExplorer?: (projectId?: string) => void;
  onOpenSettings?: () => void;
  onOpenShortcuts?: () => void;
  width?: number;
  onResize?: (width: number) => void;
  onResetWidth?: () => void;
}

type SidebarContextMenuState = ExplorerContextMenuState;

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  isOpen,
  onToggle,
  projects,
  activeProjectId,
  projectData,
  onSelectProject,
  onCreateProjectModal,
  onDeleteProject,
  activeTabType,
  activeTargetId,
  onOpenTab,
  onCreateEntityModal,
  onCreateRelationshipModal,
  onCreateSourceModal,
  onCreateNoteModal,
  onExportZip,
  onImportZip,
  onImportData,
  onRebuildIndex,
  onDeleteEntity,
  onDeleteRelationship,
  onDeleteSource,
  onDeleteNote,
  quickSources = [],
  onAddQuickSource,
  onRemoveQuickSource,
  onTogglePinQuickSource,
  isSourceQuickPinned,
  entities,
  onAttachSourceToEntity,
  onAddEntityAttribute,
  onCreateNoteOnEntity,
  onUpdateQuickSource,
  onOpenRelationshipDiscovery,
  isDesktop,
  onOpenInExplorer,
  onOpenSettings,
  onOpenShortcuts,
  width = 280,
  onResize,
  onResetWidth,
}) => {
  // Collapsible sections
  const currentProject = projects.find((p) => p.id === activeProjectId);

  // Explorer state (persisted per machine)
  const [view, setView] = useState<ExplorerView>(() => {
    try {
      return (localStorage.getItem('trace.explorer.view') as ExplorerView) || 'entities';
    } catch {
      return 'entities';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('trace.explorer.view', view);
    } catch {}
  }, [view]);
  const [filter, setFilter] = useState<string>('');
  const [entitySort, setEntitySort] = useState<'name' | 'degree'>('degree');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<ExplorerView, HTMLButtonElement | null>>>({});
  const toggleGroup = (t: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  const { degreeMap, entityById } = useMemo(() => {
    const dm = new Map<string, number>();
    (projectData?.relationships || []).forEach((r) => {
      dm.set(r.source_entity, (dm.get(r.source_entity) || 0) + 1);
      dm.set(r.target_entity, (dm.get(r.target_entity) || 0) + 1);
    });
    const byId = new Map<string, Entity>();
    (projectData?.entities || []).forEach((e) => byId.set(e.id, e));
    return { degreeMap: dm, entityById: byId };
  }, [projectData?.relationships, projectData?.entities]);

  // New Quick Source Modal state
  const [newQuickSourceOpen, setNewQuickSourceOpen] = useState<boolean>(false);

  // API Quick Source Runner Modal state
  const [apiModalQs, setApiModalQs] = useState<QuickSource | null>(null);

  // Custom Context Menu State
  const [contextMenu, setContextMenu] = useState<SidebarContextMenuState | null>(null);

  // Dismiss context menu on outside click or Esc
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && !target.closest('[data-sidebar-context-menu]')) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('pointerdown', handleGlobalClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleGlobalClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const openContextMenu = (
    e: React.MouseEvent,
    itemType: 'entity' | 'relationship' | 'source' | 'note',
    itemId: string,
    itemTitle: string,
    extra?: any
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      itemType,
      itemId,
      itemTitle,
      extra,
    });
  };

  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      onResize?.(startWidth + deltaX);
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  if (!isOpen) return null;

  const q = filter.trim().toLowerCase();
  const entityList = projectData?.entities || [];
  const filteredEntities = q
    ? entityList.filter(
        (e) =>
          e.name.toLowerCase().includes(q) ||
          e.type.includes(q) ||
          e.aliases.some((a) => a.toLowerCase().includes(q))
      )
    : entityList;
  const sortedEntities = [...filteredEntities].sort((a, b) =>
    entitySort === 'degree'
      ? (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0) || a.name.localeCompare(b.name)
      : a.name.localeCompare(b.name)
  );
  const groupedEntities = ENTITY_TYPES.map((t) => ({
    type: t.type,
    label: t.label,
    color: t.color,
    items: sortedEntities.filter((e) => e.type === t.type),
  })).filter((g) => g.items.length > 0);

  const entityName = (id: string) => entityById.get(id)?.name || id;
  const filteredRels = (projectData?.relationships || []).filter(
    (r) =>
      !q ||
      r.type.toLowerCase().includes(q) ||
      entityName(r.source_entity).toLowerCase().includes(q) ||
      entityName(r.target_entity).toLowerCase().includes(q)
  );
  const filteredSources = (projectData?.sources || []).filter(
    (s) => !q || s.title.toLowerCase().includes(q) || (s.url || '').toLowerCase().includes(q)
  );
  const filteredNotes = (projectData?.notes || []).filter((n) => !q || n.title.toLowerCase().includes(q));
  const filteredQuick = quickSources.filter(
    (qs) => !q || qs.title.toLowerCase().includes(q) || (qs.url || '').toLowerCase().includes(q)
  );

  const views: { id: ExplorerView; label: string; count: number }[] = [
    { id: 'entities', label: 'Entities', count: entityList.length },
    { id: 'links', label: 'Links', count: projectData?.relationships.length || 0 },
    { id: 'sources', label: 'Sources', count: projectData?.sources.length || 0 },
    { id: 'notes', label: 'Notes', count: projectData?.notes.length || 0 },
    { id: 'tools', label: 'Bookmarks', count: quickSources.length },
  ];

  const handleAdd = () => {
    if (view === 'entities') onCreateEntityModal();
    else if (view === 'links') onCreateRelationshipModal();
    else if (view === 'sources') onCreateSourceModal();
    else if (view === 'notes') onCreateNoteModal();
    else setNewQuickSourceOpen(true);
  };
  const addLabel = { entities: 'New entity', links: 'New relationship', sources: 'New source', notes: 'New note', tools: 'Add bookmark / API' }[view];

  const navRows = buildExplorerRows({
    view,
    hasFilter: !!q,
    collapsedGroups,
    groupedEntities,
    relationships: filteredRels,
    sources: filteredSources,
    notes: filteredNotes,
    quickSources: filteredQuick,
  });

  const activeNavIndex = focusedKey ? navRows.findIndex((r) => r.key === focusedKey) : -1;

  const focusNavIndex = (idx: number) => {
    const target = navRows[idx];
    if (!target) return;
    setFocusedKey(target.key);
    requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-nav-key="${CSS.escape(target.key)}"]`);
      el?.scrollIntoView({ block: 'nearest' });
    });
  };

  const openQuickItem = (qs: QuickSource) => {
    if (qs.source_type === 'api') {
      setApiModalQs(qs);
    } else if (qs.projectId && qs.projectId === activeProjectId) {
      onOpenTab('source', qs.id.replace('qs-', ''), qs.title, { isPreview: true });
    } else if (qs.url && isSafeUrl(qs.url)) {
      window.open(qs.url, '_blank');
    }
  };

  const openNavItem = (row: ExplorerItemNavRow, pinned: boolean) => {
    const opts = pinned ? { isPinned: true, isPreview: false } : { isPreview: true };
    if (row.itemType === 'entity') onOpenTab('entity', row.id, row.title, opts);
    else if (row.itemType === 'relationship') onOpenTab('relationship', row.id, row.title, opts);
    else if (row.itemType === 'source') onOpenTab('source', row.id, row.title, opts);
    else if (row.itemType === 'note') onOpenTab('note', row.id, row.title, opts);
    else {
      const qs = filteredQuick.find((x) => x.id === row.id);
      if (qs) openQuickItem(qs);
    }
  };

  const deleteNavItem = (row: ExplorerItemNavRow) => {
    if (row.itemType === 'entity') onDeleteEntity?.(row.id);
    else if (row.itemType === 'relationship') onDeleteRelationship?.(row.id);
    else if (row.itemType === 'source') onDeleteSource?.(row.id);
    else if (row.itemType === 'note') onDeleteNote?.(row.id);
    else onRemoveQuickSource?.(row.id);
  };

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const action = stepExplorerKey(e, navRows, activeNavIndex);
    if (!action) return;
    e.preventDefault();
    if (action.type === 'focus') focusNavIndex(action.index);
    else if (action.type === 'toggle-group') toggleGroup(action.groupType);
    else if (action.type === 'open') openNavItem(action.row, action.pinned);
    else if (action.type === 'delete') deleteNavItem(action.row);
    else if (action.type === 'focus-filter') {
      filterRef.current?.focus();
      filterRef.current?.select();
    } else if (action.type === 'create') {
      handleAdd();
    }
  };

  const Empty: React.FC<{ text: string; actionLabel?: string }> = ({ text, actionLabel }) => (
    <EmptyState
      compact
      title={q ? 'No matches' : text}
      description={q ? `Nothing in ${view} matches “${filter.trim()}”.` : undefined}
      actions={
        q ? (
          <button type="button" onClick={() => setFilter('')} className="t-btn !h-[22px]">
            Clear filter
          </button>
        ) : actionLabel ? (
          <button type="button" onClick={handleAdd} className="t-btn !h-[22px]">
            <Plus className="w-3 h-3" />
            <span>{actionLabel}</span>
          </button>
        ) : undefined
      }
    />
  );

  return (
    <aside
      style={{ width: `${width}px` }}
      className="bg-[var(--t-panel)] border-r border-[var(--t-border)] flex h-full overflow-hidden select-none text-[12px] relative shrink-0"
    >
      {/* Resize handle */}
      <div
        onMouseDown={handleMouseDownResize}
        onDoubleClick={onResetWidth}
        className="absolute top-0 -right-px w-[5px] h-full cursor-col-resize z-40 hover:bg-[var(--t-accent)]/40 active:bg-[var(--t-accent)]/60"
        title="Drag to resize · double-click to reset"
      />

      <ActivityRail
        activeTabType={activeTabType}
        activeProjectId={activeProjectId}
        isDesktop={isDesktop}
        onOpenTab={onOpenTab}
        onImportData={onImportData}
        onImportZip={onImportZip}
        onExportZip={onExportZip}
        onOpenShortcuts={onOpenShortcuts}
        onOpenSettings={onOpenSettings}
      />

      {/* Explorer */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div
          role="tablist"
          aria-label="Explorer sections"
          className="h-[28px] flex items-stretch border-b border-[var(--t-border)] shrink-0 overflow-x-auto [&::-webkit-scrollbar]:hidden"
        >
          {views.map((v) => (
            <button
              key={v.id}
              ref={(el) => {
                tabRefs.current[v.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              tabIndex={view === v.id ? 0 : -1}
              data-focus-inset
              onClick={() => setView(v.id)}
              onKeyDown={(e) => {
                const next = stepExplorerTabKey(e.key, view);
                if (next) {
                  e.preventDefault();
                  setView(next);
                  requestAnimationFrame(() => tabRefs.current[next]?.focus());
                } else if (e.key === 'ArrowDown' && navRows.length > 0) {
                  e.preventDefault();
                  listRef.current?.focus();
                  if (activeNavIndex < 0) focusNavIndex(0);
                }
              }}
              className={`relative px-[5px] flex items-center gap-1 text-[11px] shrink-0 ${
                view === v.id
                  ? 'text-zinc-100 after:absolute after:inset-x-1.5 after:bottom-0 after:h-px after:bg-[var(--t-accent)]'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <span>{v.label}</span>
              {view === v.id && <span className="font-mono text-[10px] text-zinc-500 tabular-nums">{v.count}</span>}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 px-1.5 py-1.5 border-b border-[var(--t-border-subtle)] shrink-0">
          <div className="relative flex-1 min-w-0">
            <Filter className="w-3 h-3 text-zinc-600 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={filterRef}
              value={filter}
              aria-label={`Filter ${view === 'links' ? 'relationships' : view}`}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (filter) setFilter('');
                  else listRef.current?.focus();
                } else if (e.key === 'ArrowDown' && navRows.length > 0) {
                  e.preventDefault();
                  listRef.current?.focus();
                  focusNavIndex(0);
                }
              }}
              placeholder={`Filter ${view === 'links' ? 'relationships' : view}…`}
              className="t-input !pl-6"
            />
          </div>
          {view === 'entities' && (
            <button
              type="button"
              className="t-icon-btn"
              data-active={entitySort === 'degree'}
              onClick={() => setEntitySort(entitySort === 'degree' ? 'name' : 'degree')}
              title={entitySort === 'degree' ? 'Sorted by connections (click for A–Z)' : 'Sorted A–Z (click to sort by connections)'}
              aria-label={entitySort === 'degree' ? 'Sort entities A to Z' : 'Sort entities by connections'}
            >
              {entitySort === 'degree' ? <ArrowDownWideNarrow /> : <ArrowDownAZ />}
            </button>
          )}
          <button type="button" className="t-icon-btn" onClick={handleAdd} title={addLabel} aria-label={addLabel}>
            <Plus />
          </button>
        </div>

        <div
          ref={listRef}
          tabIndex={navRows.length > 0 ? 0 : -1}
          role={view === 'entities' ? 'tree' : 'listbox'}
          aria-label={`Explorer ${view}`}
          data-focus-inset
          onFocus={() => {
            if (activeNavIndex < 0 && navRows.length > 0) {
              setFocusedKey(navRows[0].key);
            }
          }}
          onKeyDown={handleListKeyDown}
          className="flex-1 overflow-y-auto py-0.5 outline-none"
        >
          {view === 'entities' &&
            (groupedEntities.length === 0 ? (
              <Empty text="No entities yet" actionLabel="New entity" />
            ) : (
              groupedEntities.map((g) => {
                const collapsed = collapsedGroups.has(g.type) && !q;
                const groupKey = `group:${g.type}`;
                return (
                  <div key={g.type} role="group">
                    <div
                      role="treeitem"
                      aria-expanded={!collapsed}
                      data-nav-key={groupKey}
                      onClick={() => {
                        setFocusedKey(groupKey);
                        toggleGroup(g.type);
                      }}
                      className={`w-full h-[22px] flex items-center gap-1.5 pl-1.5 pr-2 cursor-pointer sticky top-0 z-[1] ${
                        focusedKey === groupKey
                          ? 'bg-[var(--t-hover)] text-zinc-200 shadow-[inset_2px_0_0_var(--t-accent)]'
                          : 'bg-[var(--t-panel)] text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      <ChevronRight className={`w-3 h-3 shrink-0 ${collapsed ? '' : 'rotate-90'}`} />
                      <span className="t-swatch" style={{ background: g.color }} />
                      <span className="t-label !text-zinc-500 flex-1 text-left">{g.label}</span>
                      <span className="font-mono text-[10px] tabular-nums">{g.items.length}</span>
                    </div>
                    {!collapsed &&
                      g.items.map((entity) => {
                        const isActive = activeTabType === 'entity' && activeTargetId === entity.id;
                        const deg = degreeMap.get(entity.id) || 0;
                        const rowKey = `entity:${entity.id}`;
                        return (
                          <div
                            key={entity.id}
                            role="treeitem"
                            aria-selected={isActive}
                            data-nav-key={rowKey}
                            data-selected={isActive}
                            data-focused={focusedKey === rowKey}
                            onClick={() => {
                              setFocusedKey(rowKey);
                              onOpenTab('entity', entity.id, entity.name, { isPreview: true });
                            }}
                            onDoubleClick={() => onOpenTab('entity', entity.id, entity.name, { isPinned: true, isPreview: false })}
                            onContextMenu={(e) => openContextMenu(e, 'entity', entity.id, entity.name, { type: entity.type })}
                            className="t-row !pl-[26px]"
                            title={entity.aliases.length ? `${entity.name}\naka ${entity.aliases.join(', ')}` : entity.name}
                          >
                            <span className="truncate flex-1">{entity.name}</span>
                            {deg > 0 && <span className="font-mono text-[10px] text-zinc-600 tabular-nums">{deg}</span>}
                          </div>
                        );
                      })}
                  </div>
                );
              })
            ))}

          {view === 'links' &&
            (filteredRels.length === 0 ? (
              <Empty text="No relationships yet" actionLabel="New relationship" />
            ) : (
              filteredRels.map((rel) => {
                const isActive = activeTabType === 'relationship' && activeTargetId === rel.id;
                const rowKey = `relationship:${rel.id}`;
                return (
                  <div
                    key={rel.id}
                    role="option"
                    aria-selected={isActive}
                    data-nav-key={rowKey}
                    data-selected={isActive}
                    data-focused={focusedKey === rowKey}
                    onClick={() => {
                      setFocusedKey(rowKey);
                      onOpenTab('relationship', rel.id, `Rel: ${rel.type}`, { isPreview: true });
                    }}
                    onDoubleClick={() => onOpenTab('relationship', rel.id, `Rel: ${rel.type}`, { isPinned: true, isPreview: false })}
                    onContextMenu={(e) => openContextMenu(e, 'relationship', rel.id, `Rel: ${rel.type}`)}
                    className="t-row !h-[36px] !items-start !flex-col !gap-0 justify-center"
                  >
                    <div className="w-full flex items-center gap-1.5 min-w-0">
                      <StatusBadge status={rel.status} compact />
                      <span className="font-mono text-[11px] text-zinc-300 truncate">{rel.type}</span>
                      {rel.confidence != null && (
                        <span className="ml-auto font-mono text-[10px] text-zinc-600 tabular-nums">{rel.confidence}%</span>
                      )}
                    </div>
                    <div className="w-full truncate text-[11px] text-zinc-500 pl-[18px]">
                      {entityName(rel.source_entity)}
                      <span className="text-zinc-600">{rel.directed === false ? ' — ' : ' → '}</span>
                      {entityName(rel.target_entity)}
                    </div>
                  </div>
                );
              })
            ))}

          {view === 'sources' &&
            (filteredSources.length === 0 ? (
              <Empty text="No sources yet" actionLabel="New source" />
            ) : (
              filteredSources.map((src) => {
                const isActive = activeTabType === 'source' && activeTargetId === src.id;
                const rowKey = `source:${src.id}`;
                return (
                  <div
                    key={src.id}
                    role="option"
                    aria-selected={isActive}
                    data-nav-key={rowKey}
                    data-selected={isActive}
                    data-focused={focusedKey === rowKey}
                    onClick={() => {
                      setFocusedKey(rowKey);
                      onOpenTab('source', src.id, src.title, { isPreview: true });
                    }}
                    onDoubleClick={() => onOpenTab('source', src.id, src.title, { isPinned: true, isPreview: false })}
                    onContextMenu={(e) => openContextMenu(e, 'source', src.id, src.title)}
                    className="t-row"
                    title={src.url || src.title}
                  >
                    <span className="truncate flex-1">{src.title}</span>
                    {isSourceQuickPinned?.(src.id) && <Bookmark className="w-3 h-3 text-zinc-500 shrink-0" />}
                    <span className="font-mono text-[10px] text-zinc-600 shrink-0">{src.source_type}</span>
                  </div>
                );
              })
            ))}

          {view === 'notes' &&
            (filteredNotes.length === 0 ? (
              <Empty text="No notes yet" actionLabel="New note" />
            ) : (
              filteredNotes.map((note) => {
                const isActive = activeTabType === 'note' && activeTargetId === note.id;
                const rowKey = `note:${note.id}`;
                return (
                  <div
                    key={note.id}
                    role="option"
                    aria-selected={isActive}
                    data-nav-key={rowKey}
                    data-selected={isActive}
                    data-focused={focusedKey === rowKey}
                    onClick={() => {
                      setFocusedKey(rowKey);
                      onOpenTab('note', note.id, note.title, { isPreview: true });
                    }}
                    onDoubleClick={() => onOpenTab('note', note.id, note.title, { isPinned: true, isPreview: false })}
                    onContextMenu={(e) => openContextMenu(e, 'note', note.id, note.title)}
                    className="t-row"
                  >
                    <span className="truncate flex-1">{note.title}</span>
                    <span className="font-mono text-[10px] text-zinc-600 shrink-0 tabular-nums">
                      {(note.updated_at || '').slice(0, 10)}
                    </span>
                  </div>
                );
              })
            ))}

          {view === 'tools' && (
            <>
              {filteredQuick.map((qs) => {
                const rowKey = `quick:${qs.id}`;
                return (
                  <div
                    key={qs.id}
                    role="option"
                    aria-selected={focusedKey === rowKey}
                    data-nav-key={rowKey}
                    data-focused={focusedKey === rowKey}
                    onClick={() => {
                      setFocusedKey(rowKey);
                      openQuickItem(qs);
                    }}
                    className="group t-row"
                    title={`${qs.title}${qs.url ? `\n${qs.url}` : ''}${qs.description ? `\n${qs.description}` : ''}`}
                  >
                    <span className="font-mono text-[9.5px] w-8 shrink-0 text-zinc-500">
                      {qs.source_type === 'api' ? qs.method || 'GET' : 'WEB'}
                    </span>
                    <span className="truncate flex-1">{qs.title}</span>
                    <span className="hidden group-hover:flex items-center shrink-0">
                      {qs.source_type === 'api' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setApiModalQs(qs);
                          }}
                          className="p-0.5 text-zinc-500 hover:text-zinc-100"
                          title="Run request"
                        >
                          <Play className="w-3 h-3" />
                        </button>
                      )}
                      {qs.url && (
                        <a
                          href={qs.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="p-0.5 text-zinc-500 hover:text-zinc-100"
                          title="Open in browser"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {onRemoveQuickSource && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveQuickSource(qs.id);
                          }}
                          className="p-0.5 text-zinc-500 hover:text-rose-400"
                          title="Remove"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
              {q && filteredQuick.length === 0 && quickSources.length > 0 && <Empty text="No bookmarks" />}
              {quickSources.length === 0 && (
                <EmptyState
                  compact
                  title="No bookmarks yet"
                  description="Bookmark lookup tools and JSON APIs you use across investigations."
                  actions={
                    onAddQuickSource ? (
                      <button
                        type="button"
                        onClick={() => OSINT_STARTER_PACK.forEach((tool) => onAddQuickSource(tool))}
                        className="t-btn"
                      >
                        Add common OSINT tools
                      </button>
                    ) : undefined
                  }
                />
              )}
            </>
          )}
        </div>

        {currentProject && (
          <div className="h-[24px] shrink-0 flex items-center justify-between px-2.5 border-t border-[var(--t-border)] text-[10.5px] text-zinc-600">
            <span className="truncate font-mono">{currentProject.id}</span>
            <button
              type="button"
              onClick={() => onDeleteProject(currentProject.id)}
              className="text-zinc-600 hover:text-rose-400 shrink-0"
              title="Delete this investigation"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Right-click menu for explorer records */}
      {contextMenu && contextMenu.visible && (
        <ExplorerContextMenu
          menu={contextMenu}
          onClose={() => setContextMenu(null)}
          onOpenTab={onOpenTab}
          onCreateRelationship={onCreateRelationshipModal}
          onTogglePin={onTogglePinQuickSource}
          isPinned={isSourceQuickPinned}
          onDeleteEntity={onDeleteEntity}
          onDeleteRelationship={onDeleteRelationship}
          onDeleteSource={onDeleteSource}
          onDeleteNote={onDeleteNote}
        />
      )}

      {/* Add a bookmark / API to Quick Access */}
      {newQuickSourceOpen && onAddQuickSource && (
        <NewQuickSourceModal onAdd={onAddQuickSource} onClose={() => setNewQuickSourceOpen(false)} />
      )}

      {/* Interactive API Requester Modal */}
      {apiModalQs && (
        <ApiQuickSourceModal
          isOpen={!!apiModalQs}
          onClose={() => setApiModalQs(null)}
          quickSource={apiModalQs}
          onUpdateQuickSource={onUpdateQuickSource}
          entities={entities || projectData?.entities || []}
          onAttachSourceToEntity={onAttachSourceToEntity}
          onAddEntityAttribute={onAddEntityAttribute}
          onCreateNoteOnEntity={onCreateNoteOnEntity}
        />
      )}
    </aside>
  );
};

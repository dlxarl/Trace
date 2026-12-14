import React, { useMemo, useState } from 'react';
import { Entity, ENTITY_TYPES, ProjectData, Relationship, RelationshipStatus, RELATIONSHIP_STATUSES, admiraltyCode } from '@/types';
import { getEntityTypeColor, getEntityTypeLabel } from '@/components/common/EntityIcon';
import { StatusBadge, StatusGlyph } from '@/components/common/StatusBadge';
import { ChevronRight, ExternalLink, GitMerge, Link2, Loader2, Play, Plus, Quote, Rows2, Rows4 } from 'lucide-react';
import { EntityAttributes } from '@/features/inspector/EntityAttributes';
import { InlineValue } from '@/features/inspector/InlineValue';
import { CiteSourceItems, InspectorMenu, RunToolItems } from '@/features/inspector/InspectorMenu';
import { runnableFor } from '@/features/inspector/runnable';
import { Select } from '@/components/common/Select';
import { useStoredFlag } from '@/hooks/useStoredFlag';
import type { ToolId } from '@/services/tools/catalog';

export interface QuickAction {
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface RightSidebarProps {
  /** Shown in the empty inspector as a place to start. */
  quickActions?: QuickAction[];
  isOpen: boolean;
  projectData: ProjectData;
  selectedEntityId?: string;
  selectedRelationshipId?: string;
  onOpenEntity: (entityId: string) => void;
  onOpenRelationship: (relId: string) => void;
  onOpenSource: (sourceId: string) => void;
  onOpenNote?: (noteId: string) => void;
  onCreateRelationship: (sourceId: string) => void;
  /** Creates a note mentioning the entity and opens it. */
  onAddNoteForEntity?: (entityId: string) => void;
  /** Cites a source on a relationship; sourceId null = create a new source. */
  onAddEvidence?: (relationshipId: string, sourceId: string | null) => void;
  onRunTransform?: (entity: Entity, transformId: string) => void;
  activeRunningTransformId?: string;
  /** Saves a change made in the inspector. Without it, values are read-only. */
  onSaveEntity?: (entity: Entity) => void;
  onSaveRelationship?: (relationship: Relationship) => void;
  onMergeEntity?: (entityId: string) => void;
  /** Opens an external tool with the entity filled in. */
  onOpenTool?: (entityId: string, toolId: ToolId) => void;
  width?: number;
  onResize?: (width: number) => void;
  onResetWidth?: () => void;
}

const COLLAPSE_KEY = 'trace.inspector.collapsed';

function fmtDate(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

/** Collapsible inspector section: a thin label row, then content. No card. */
const Section: React.FC<{
  id: string;
  title: string;
  count?: number;
  collapsed: Set<string>;
  onToggle: (id: string) => void;
  right?: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, title, count, collapsed, onToggle, right, children }) => {
  const isCollapsed = collapsed.has(id);
  return (
    <section className="border-t border-[var(--t-border)]">
      <div className="h-[26px] flex items-center pr-2">
        <button
          type="button"
          onClick={() => onToggle(id)}
          className="flex-1 h-full flex items-center gap-1 pl-1.5 text-left text-zinc-500 hover:text-zinc-300"
        >
          <ChevronRight className={`w-3 h-3 shrink-0 ${isCollapsed ? '' : 'rotate-90'}`} />
          <span className="t-label !text-inherit">{title}</span>
          {count !== undefined && <span className="font-mono text-[10px] text-zinc-600 tabular-nums ml-1">{count}</span>}
        </button>
        {right}
      </div>
      {!isCollapsed && <div className="pb-2">{children}</div>}
    </section>
  );
};

const plusButton = { trigger: <Plus />, className: 't-icon-btn !w-5 !h-5' };

/** Confidence is a whole percentage, or empty when not estimated. */
const confidenceProblem = (text: string) => {
  const t = text.replace(/%$/, '').trim();
  return t === '' || (/^\d+$/.test(t) && Number(t) <= 100) ? null : 'Enter a number from 0 to 100.';
};

const Muted: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="px-3 py-1 text-[11.5px] text-zinc-600">{children}</div>
);

export const RightSidebar: React.FC<RightSidebarProps> = ({
  quickActions,
  isOpen,
  projectData,
  selectedEntityId,
  selectedRelationshipId,
  onOpenEntity,
  onOpenRelationship,
  onOpenSource,
  onOpenNote,
  onCreateRelationship,
  onAddNoteForEntity,
  onAddEvidence,
  onRunTransform,
  activeRunningTransformId,
  onSaveEntity,
  onSaveRelationship,
  onMergeEntity,
  onOpenTool,
  width = 320,
  onResize,
  onResetWidth,
}) => {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '["transforms"]'));
    } catch {
      return new Set(['transforms']);
    }
  });
  const toggleSection = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });

  /** Compact: only what is filled in, one line per item. */
  const [compact, toggleCompact] = useStoredFlag('trace.inspector.compact', false);

  const entityById = useMemo(() => {
    const m = new Map<string, Entity>();
    projectData.entities.forEach((e) => m.set(e.id, e));
    return m;
  }, [projectData.entities]);

  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    const onMouseMove = (moveEvent: MouseEvent) => onResize?.(startWidth + (startX - moveEvent.clientX));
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

  const selectedEntity = selectedEntityId ? entityById.get(selectedEntityId) : undefined;
  const selectedRel = selectedRelationshipId
    ? projectData.relationships.find((r) => r.id === selectedRelationshipId)
    : undefined;

  const EntityLink: React.FC<{ id: string }> = ({ id }) => {
    const ent = entityById.get(id);
    if (!ent) return <span className="text-rose-400">{id} (missing)</span>;
    return (
      <button
        type="button"
        onClick={() => onOpenEntity(id)}
        className="inline-flex items-center gap-1.5 max-w-full text-zinc-200 hover:text-white hover:underline underline-offset-2"
        title={`Open ${ent.name}`}
      >
        <span className="t-swatch !w-[7px] !h-[7px]" style={{ background: getEntityTypeColor(ent.type) }} />
        <span className="truncate">{ent.name}</span>
      </button>
    );
  };

  const SourceRows: React.FC<{ ids: string[] }> = ({ ids }) => (
    <>
      {ids.map((srcId) => {
        const src = projectData.sources.find((s) => s.id === srcId);
        return (
          <div
            key={srcId}
            onClick={() => src && onOpenSource(srcId)}
            className="t-row !h-auto !py-[3px] !items-start"
            title={src?.url || srcId}
          >
            <div className="min-w-0 flex-1">
              <div className={`truncate ${src ? '' : 'text-rose-400'}`}>{src ? src.title : `${srcId} (missing)`}</div>
              {!compact && src?.url && <div className="truncate font-mono text-[10px] text-zinc-600">{src.url}</div>}
            </div>
            {src && admiraltyCode(src) && (
              <span className="t-kbd !text-[9.5px] shrink-0" title="Admiralty rating">
                {admiraltyCode(src)}
              </span>
            )}
            <span className="font-mono text-[10px] text-zinc-600 shrink-0 pt-px">{src?.source_type}</span>
          </div>
        );
      })}
    </>
  );

  let body: React.ReactNode;

  if (selectedEntity) {
    const rels = projectData.relationships.filter(
      (r) => r.source_entity === selectedEntity.id || r.target_entity === selectedEntity.id
    );
    const inbound = rels.filter((r) => r.target_entity === selectedEntity.id).length;
    const evidenceIds = [...new Set(rels.flatMap((r) => r.evidence || []))];
    const nameLower = selectedEntity.name.toLowerCase();
    const notes = projectData.notes.filter((n) => {
      const body = (n.markdownBody || '').toLowerCase();
      return body.includes(`[[${nameLower}]]`) || body.includes(`[[${selectedEntity.id.toLowerCase()}]]`);
    });
    const runnable = runnableFor(selectedEntity);
    const { transforms } = runnable;
    const canRun = (!!onRunTransform && runnable.transforms.length > 0) || (!!onOpenTool && runnable.tools.length > 0);
    const citeItems = (close: () => void) =>
      onAddEvidence && (
        <CiteSourceItems
          projectData={projectData}
          relationships={rels}
          entityId={selectedEntity.id}
          onCite={onAddEvidence}
          onLink={() => onCreateRelationship(selectedEntity.id)}
          close={close}
        />
      );

    body = (
      <>
        {/* Identity */}
        <div className="px-3 pt-2.5 pb-2.5 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="t-swatch" style={{ background: getEntityTypeColor(selectedEntity.type) }} />
            <span className="t-label" style={{ color: getEntityTypeColor(selectedEntity.type) }}>
              {selectedEntity.custom_type || getEntityTypeLabel(selectedEntity.type)}
            </span>
          </div>
          <h2 className="text-[14px] font-semibold text-zinc-50 leading-snug break-words select-text">
            {selectedEntity.name}
          </h2>
          {selectedEntity.aliases.length > 0 && (
            <div className="text-[11.5px] text-zinc-500 leading-snug select-text">
              aka {selectedEntity.aliases.join(' · ')}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1 pt-1">
            <button type="button" className="t-btn" onClick={() => onOpenEntity(selectedEntity.id)}>
              <ExternalLink className="w-3 h-3" />
              Open
            </button>
            <button type="button" className="t-btn" onClick={() => onCreateRelationship(selectedEntity.id)}>
              <Link2 className="w-3 h-3" />
              Link…
            </button>
            {onAddEvidence && (
              <InspectorMenu title="Cite a source on one of this entity’s relationships" trigger={<><Quote className="w-3 h-3" />Cite…</>}>
                {citeItems}
              </InspectorMenu>
            )}
            {canRun && (
              <InspectorMenu title="Run a transform or an external tool on this entity" trigger={<><Play className="w-3 h-3" />Run…</>}>
                {(close) => (
                  <RunToolItems entity={selectedEntity} runningTransformId={activeRunningTransformId} onRunTransform={onRunTransform} onOpenTool={onOpenTool} close={close} />
                )}
              </InspectorMenu>
            )}
            {onMergeEntity && (
              <button type="button" className="t-btn" title="Merge duplicates into this entity" onClick={() => onMergeEntity(selectedEntity.id)}>
                <GitMerge className="w-3 h-3" />
                Merge…
              </button>
            )}
          </div>
        </div>

        <Section id="props" title="Properties" collapsed={collapsed} onToggle={toggleSection}>
          <dl className="t-kv px-3">
            {!compact && (
              <>
                <dt>ID</dt>
                <dd className="font-mono text-[11px]">{selectedEntity.id}</dd>
              </>
            )}
            <dt>Connections</dt>
            <dd className="font-mono text-[11px] tabular-nums">
              {rels.length} <span className="text-zinc-600">({inbound} in · {rels.length - inbound} out)</span>
            </dd>
            <EntityAttributes key={selectedEntity.id} entity={selectedEntity} hideEmpty={compact} onSave={onSaveEntity} />
            {selectedEntity.tags.length > 0 && (
              <>
                <dt>Tags</dt>
                <dd className="!whitespace-normal">
                  {selectedEntity.tags.map((t) => (
                    <span key={t} className="inline-block max-w-full truncate align-bottom font-mono text-[11px] text-zinc-400 mr-1.5">
                      #{t}
                    </span>
                  ))}
                </dd>
              </>
            )}
            {!compact && (
              <>
                <dt>Created</dt>
                <dd className="font-mono text-[11px] text-zinc-400">{fmtDate(selectedEntity.created_at)}</dd>
                <dt>Updated</dt>
                <dd className="font-mono text-[11px] text-zinc-400">{fmtDate(selectedEntity.updated_at)}</dd>
              </>
            )}
          </dl>
        </Section>

        <Section
          id="rels"
          title="Relationships"
          count={rels.length}
          collapsed={collapsed}
          onToggle={toggleSection}
          right={
            <button
              type="button"
              className="t-icon-btn !w-5 !h-5"
              title="New relationship from this entity"
              onClick={() => onCreateRelationship(selectedEntity.id)}
            >
              <Link2 />
            </button>
          }
        >
          {rels.length === 0 && <Muted>No relationships.</Muted>}
          {rels.map((rel) => {
            const outgoing = rel.source_entity === selectedEntity.id;
            const otherId = outgoing ? rel.target_entity : rel.source_entity;
            const other = entityById.get(otherId);
            return (
              <div
                key={rel.id}
                onClick={() => onOpenRelationship(rel.id)}
                className="t-row !pl-3 gap-1.5"
                title={`${outgoing ? 'outgoing' : 'incoming'} · ${rel.type} · ${rel.status}`}
              >
                <span className="font-mono text-[10px] text-zinc-600 w-2.5 shrink-0">{outgoing ? '→' : '←'}</span>
                {other && <span className="t-swatch !w-[7px] !h-[7px]" style={{ background: getEntityTypeColor(other.type) }} />}
                <span className={`truncate flex-1 ${other ? 'text-zinc-200' : 'text-rose-400'}`}>
                  {other ? other.name : `${otherId} (missing)`}
                </span>
                <span className="font-mono text-[10.5px] text-zinc-500 truncate max-w-[40%]">{rel.type}</span>
                <StatusBadge status={rel.status} size="sm" compact />
              </div>
            );
          })}
        </Section>

        {(!compact || evidenceIds.length > 0) && (
          <Section
            id="evidence"
            title="Evidence"
            count={evidenceIds.length}
            collapsed={collapsed}
            onToggle={toggleSection}
            right={
              onAddEvidence && (
                <InspectorMenu title="Cite a source on one of this entity’s relationships" {...plusButton}>
                  {citeItems}
                </InspectorMenu>
              )
            }
          >
            {evidenceIds.length === 0 ? <Muted>No sources cited on this entity’s relationships.</Muted> : <SourceRows ids={evidenceIds} />}
          </Section>
        )}

        {(!compact || notes.length > 0) && (
          <Section
            id="notes"
            title="Notes"
            count={notes.length}
            collapsed={collapsed}
            onToggle={toggleSection}
            right={
              onAddNoteForEntity && (
                <button type="button" className="t-icon-btn !w-5 !h-5" title="New note about this entity" onClick={() => onAddNoteForEntity(selectedEntity.id)}>
                  <Plus />
                </button>
              )
            }
          >
            {notes.length === 0 ? (
              <Muted>
                No notes mention <span className="font-mono">[[{selectedEntity.name}]]</span>.
              </Muted>
            ) : (
              notes.map((n) => (
                <div key={n.id} className="t-row !pl-3" title={n.title} onClick={() => onOpenNote?.(n.id)}>
                  <span className="truncate flex-1">{n.title}</span>
                  <span className="font-mono text-[10px] text-zinc-600">{(n.updated_at || '').slice(0, 10)}</span>
                </div>
              ))
            )}
          </Section>
        )}

        {!compact && transforms.length > 0 && (
          <Section id="transforms" title="Transforms" count={transforms.length} collapsed={collapsed} onToggle={toggleSection}>
            {transforms.map((t) => {
              const running = activeRunningTransformId === t.id;
              return (
                <div key={t.id} className="group flex items-start gap-2 px-3 py-[5px] hover:bg-[var(--t-hover)]" title={t.description}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-zinc-200">{t.name}</span>
                      {t.isMachine && <span className="font-mono text-[9.5px] text-zinc-500 shrink-0">MACHINE</span>}
                    </div>
                    <div className="text-[11px] text-zinc-500 line-clamp-1">{t.description}</div>
                  </div>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => onRunTransform?.(selectedEntity, t.id)}
                    className={`t-btn !h-[22px] !px-1.5 shrink-0 ${running ? '' : 'opacity-60 group-hover:opacity-100'}`}
                    title={`Run ${t.name}`}
                  >
                    {running ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                    {running ? 'Running' : 'Run'}
                  </button>
                </div>
              );
            })}
          </Section>
        )}
      </>
    );
  } else if (selectedRel) {
    const citeItems = (close: () => void) =>
      onAddEvidence && <CiteSourceItems projectData={projectData} relationships={[selectedRel]} onCite={onAddEvidence} close={close} />;
    body = (
      <>
        <div className="px-3 pt-2.5 pb-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="t-label">Relationship</span>
            <StatusBadge status={selectedRel.status} size="sm" />
          </div>
          <h2 className="text-[14px] font-semibold text-zinc-50 font-mono break-words select-text">{selectedRel.type}</h2>
          <div className="text-[12px] leading-relaxed space-y-0.5">
            <EntityLink id={selectedRel.source_entity} />
            <div className="font-mono text-[10px] text-zinc-600 pl-[2px]">{selectedRel.directed ? '↓' : '↕'}</div>
            <EntityLink id={selectedRel.target_entity} />
          </div>
          <div className="flex flex-wrap items-center gap-1 pt-1">
            <button type="button" className="t-btn" onClick={() => onOpenRelationship(selectedRel.id)}>
              <ExternalLink className="w-3 h-3" />
              Open
            </button>
            {onAddEvidence && (
              <InspectorMenu title="Cite a source on this relationship" trigger={<><Quote className="w-3 h-3" />Cite…</>}>
                {citeItems}
              </InspectorMenu>
            )}
          </div>
        </div>

        <Section id="rel-props" title="Properties" collapsed={collapsed} onToggle={toggleSection}>
          <dl className="t-kv px-3">
            {!compact && (
              <>
                <dt>ID</dt>
                <dd className="font-mono text-[11px]">{selectedRel.id}</dd>
              </>
            )}
            <dt>Status</dt>
            <dd>
              {onSaveRelationship ? (
                <Select
                  value={selectedRel.status}
                  onChange={(e) => onSaveRelationship({ ...selectedRel, status: e.target.value as RelationshipStatus })}
                  className="w-full rounded-[2px] -mx-1 px-1 cursor-pointer border border-transparent hover:bg-[var(--t-hover)]"
                  aria-label="Status"
                >
                  {RELATIONSHIP_STATUSES.map((s) => (
                    <option key={s.status} value={s.status}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              ) : (
                RELATIONSHIP_STATUSES.find((s) => s.status === selectedRel.status)?.label
              )}
            </dd>
            <dt>Confidence</dt>
            <dd className="font-mono text-[11px] tabular-nums">
              {onSaveRelationship ? (
                <InlineValue
                  key={selectedRel.id}
                  label="confidence"
                  value={selectedRel.confidence != null ? `${selectedRel.confidence}%` : ''}
                  validate={confidenceProblem}
                  onSave={(t) => {
                    const n = t.replace(/%$/, '').trim();
                    onSaveRelationship({ ...selectedRel, confidence: n === '' ? null : Number(n) });
                  }}
                />
              ) : selectedRel.confidence != null ? (
                `${selectedRel.confidence}%`
              ) : (
                '—'
              )}
            </dd>
            <dt>Direction</dt>
            <dd>{selectedRel.directed ? 'Directed' : 'Undirected'}</dd>
            {!compact && (
              <>
                <dt>Created</dt>
                <dd className="font-mono text-[11px] text-zinc-400">{fmtDate(selectedRel.created_at)}</dd>
              </>
            )}
          </dl>
        </Section>

        <Section
          id="rel-evidence"
          title="Evidence"
          count={selectedRel.evidence.length}
          collapsed={collapsed}
          onToggle={toggleSection}
          right={
            onAddEvidence && (
              <InspectorMenu title="Cite a source on this relationship" {...plusButton}>
                {citeItems}
              </InspectorMenu>
            )
          }
        >
          {selectedRel.evidence.length === 0 ? (
            <Muted>No supporting sources. Unsourced claims should stay unverified.</Muted>
          ) : (
            <SourceRows ids={selectedRel.evidence} />
          )}
        </Section>

        {selectedRel.markdownBody?.trim() && (
          <Section id="rel-notes" title="Description" collapsed={collapsed} onToggle={toggleSection}>
            <p className="px-3 text-[12px] text-zinc-400 leading-relaxed whitespace-pre-wrap select-text line-clamp-[12]">
              {selectedRel.markdownBody.trim()}
            </p>
          </Section>
        )}
      </>
    );
  } else {
    // Nothing selected: case composition + legend, i.e. information, not a placeholder.
    const counts = ENTITY_TYPES.map((t) => ({
      ...t,
      n: projectData.entities.filter((e) => e.type === t.type).length,
    })).filter((t) => t.n > 0);
    const statusCounts = RELATIONSHIP_STATUSES.map((s) => ({
      ...s,
      n: projectData.relationships.filter((r) => r.status === s.status).length,
    }));
    const max = Math.max(1, ...counts.map((c) => c.n));
    body = (
      <>
        <div className="px-3 py-2.5 text-[11.5px] text-zinc-500 leading-relaxed">
          Select an entity or relationship to inspect it.
        </div>
        {quickActions && quickActions.length > 0 && (
          <div className="px-2 pb-2" aria-label="Ways to start">
            <div className="t-label px-1 pb-1">Ways to add to this case</div>
            {quickActions.map((a) => (
              <button key={a.label} type="button" onClick={a.run} className="t-row w-full !h-[26px] !px-1.5 rounded-[3px] gap-2" title={a.hint}>
                <span className="w-4 flex justify-center opacity-80 shrink-0">{a.icon}</span>
                <span className="flex-1 text-left truncate">{a.label}</span>
              </button>
            ))}
          </div>
        )}
        <Section id="case-entities" title="Entities by type" count={projectData.entities.length} collapsed={collapsed} onToggle={toggleSection}>
          {counts.length === 0 && <Muted>No entities.</Muted>}
          {counts.map((c) => (
            <div key={c.type} className="flex items-center gap-2 px-3 h-[20px] text-[11.5px]">
              <span className="t-swatch" style={{ background: c.color }} />
              <span className="w-24 truncate text-zinc-300">{c.label}</span>
              <div className="flex-1 h-[3px] bg-[var(--t-border-subtle)]">
                <div className="h-full" style={{ width: `${(c.n / max) * 100}%`, background: c.color, opacity: 0.55 }} />
              </div>
              <span className="w-8 text-right font-mono text-[10.5px] text-zinc-500 tabular-nums">{c.n}</span>
            </div>
          ))}
        </Section>
        <Section id="case-status" title="Relationship verification" count={projectData.relationships.length} collapsed={collapsed} onToggle={toggleSection}>
          {statusCounts.map((s) => (
            <div key={s.status} className="flex items-center gap-2 px-3 h-[20px] text-[11.5px]">
              <StatusGlyph status={s.status} width={16} />
              <span className="flex-1 text-zinc-300">{s.label}</span>
              <span className="font-mono text-[10px] text-zinc-600">{s.borderStyle}</span>
              <span className="w-8 text-right font-mono text-[10.5px] text-zinc-500 tabular-nums">{s.n}</span>
            </div>
          ))}
        </Section>
      </>
    );
  }

  return (
    <aside
      style={{ width: `${width}px` }}
      className="bg-[var(--t-panel)] border-l border-[var(--t-border)] flex flex-col h-full overflow-hidden select-none text-[12px] relative shrink-0"
    >
      <div
        onMouseDown={handleMouseDownResize}
        onDoubleClick={onResetWidth}
        className="absolute top-0 -left-px w-[5px] h-full cursor-col-resize z-40 hover:bg-[var(--t-accent)]/40 active:bg-[var(--t-accent)]/60"
        title="Drag to resize · double-click to reset"
      />
      <div className="t-panel-head justify-between">
        <span className="t-label">
          {selectedEntity ? 'Entity' : selectedRel ? 'Relationship' : 'Case'}
          {selectedEntity || selectedRel ? '' : ' summary'}
        </span>
        {(selectedEntity || selectedRel) && (
          <button
            type="button"
            className="t-icon-btn"
            onClick={toggleCompact}
            aria-pressed={compact}
            title={compact ? 'Show all details' : 'Compact view: only what is filled in'}
          >
            {compact ? <Rows2 /> : <Rows4 />}
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto">{body}</div>
    </aside>
  );
};

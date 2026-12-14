import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, FileText, Globe, Link2 } from 'lucide-react';
import type { ProjectData } from '@/types';
import { EntityIcon, getEntityTypeColor, getEntityTypeLabel } from '@/components/common/EntityIcon';
import { Select } from '@/components/common/Select';
import type { EntityDecision, ImportPlan } from '@/services/import/plan';
import {
  decide,
  decideNotes,
  decideRelationships,
  decideSources,
  groupPlan,
  siteOf,
  suggestedDecision,
  type GroupBy,
  type ImportChanges,
} from '@/services/import/review';
import { ImportPreviewGraph, PREVIEW_LIMIT } from './ImportPreviewGraph';

interface ImportReviewProps {
  plan: ImportPlan;
  changes: ImportChanges;
  projectData: ProjectData;
  onChange: (plan: ImportPlan) => void;
}

const MATCH_LABEL: Record<string, string> = { new: 'New', existing: 'Already in the case', similar: 'Similar to a record in the case' };

/** A checkbox that can also show "some of them". */
const GroupCheck: React.FC<{ state: 'all' | 'some' | 'none'; label: string; onChange: (on: boolean) => void }> = ({ state, label, onChange }) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  }, [state]);
  return <input ref={ref} type="checkbox" className="shrink-0 accent-[var(--t-accent)]" checked={state === 'all'} aria-label={label} onChange={() => onChange(state !== 'all')} />;
};

/** Second step of an import (and AI proposals review): choose what enters the case and see what it does to the graph. */
export const ImportReview: React.FC<ImportReviewProps> = ({ plan, changes, projectData, onChange }) => {
  const [by, setBy] = useState<GroupBy>('type');
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [hovered, setHovered] = useState<string | null>(null);
  const groups = useMemo(() => groupPlan(plan, by, query), [plan, by, query]);
  const shown = groups.flatMap((g) => g.items);

  const isMcp = plan.batch.format === 'mcp-proposals' || Boolean(plan.batch.defaultTags?.includes('mcp'));
  const q = query.trim().toLowerCase();

  const entityNames = useMemo(() => {
    const map = new Map<string, string>();
    projectData.entities.forEach((e) => map.set(e.id, e.name));
    plan.entities.forEach((p) => map.set(p.item.key, p.duplicateOf?.name ?? p.item.name));
    return map;
  }, [projectData.entities, plan.entities]);

  const set = (items: number[], decision: EntityDecision | 'accept') => onChange(decide(plan, items, decision, projectData));
  const stateOf = (items: number[]) => {
    if (items.length === 0) return 'none';
    const on = items.filter((i) => plan.entities[i].decision !== 'skip').length;
    return on === 0 ? 'none' : on === items.length ? 'all' : 'some';
  };
  const binaryStateOf = <T extends { decision: 'create' | 'skip' }>(list: T[], idxs: number[]) => {
    if (idxs.length === 0) return 'none';
    const on = idxs.filter((i) => list[i].decision === 'create').length;
    return on === 0 ? 'none' : on === idxs.length ? 'all' : 'some';
  };
  const labelOf = (key: string) => (by === 'type' ? getEntityTypeLabel(key) : by === 'match' ? MATCH_LABEL[key] : key || 'No website');
  const toggleGroup = (key: string) => {
    const next = new Set(closed);
    if (!next.delete(key)) next.add(key);
    setClosed(next);
  };

  const shownRels = useMemo(() => {
    if (!isMcp) return [];
    return plan.relationships
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => {
        if (!q) return true;
        const s = entityNames.get(r.item.source) ?? r.item.source;
        const t = entityNames.get(r.item.target) ?? r.item.target;
        return `${s} ${r.item.type} ${t} ${r.item.note ?? ''}`.toLowerCase().includes(q);
      });
  }, [isMcp, plan.relationships, q, entityNames]);

  const notes = plan.notes ?? [];
  const shownNotes = useMemo(
    () =>
      notes
        .map((n, i) => ({ n, i }))
        .filter(({ n }) => !q || `${n.item.title} ${n.item.content} ${(n.item.tags ?? []).join(' ')}`.toLowerCase().includes(q)),
    [notes, q],
  );

  const sources = plan.sources ?? [];
  const shownSources = useMemo(
    () =>
      sources
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => !q || `${s.item.title} ${s.item.url ?? ''} ${s.item.content ?? ''}`.toLowerCase().includes(q)),
    [sources, q],
  );

  const totalItems = plan.entities.length + (isMcp ? plan.relationships.length : 0) + notes.length + sources.length;
  const totalShown = shown.length + shownRels.length + shownNotes.length + shownSources.length;

  const toggleAllShown = (on: boolean) => {
    let next = plan;
    if (shown.length > 0) next = decide(next, shown, on ? 'accept' : 'skip', projectData);
    if (shownRels.length > 0) next = decideRelationships(next, shownRels.map((x) => x.i), on ? 'create' : 'skip');
    if (shownNotes.length > 0) next = decideNotes(next, shownNotes.map((x) => x.i), on ? 'create' : 'skip');
    if (shownSources.length > 0) next = decideSources(next, shownSources.map((x) => x.i), on ? 'create' : 'skip');
    onChange(next);
  };

  const allShownState = (): 'all' | 'some' | 'none' => {
    if (totalShown === 0) return 'none';
    const activeCount =
      shown.filter((i) => plan.entities[i].decision !== 'skip').length +
      shownRels.filter(({ r }) => r.decision === 'create').length +
      shownNotes.filter(({ n }) => n.decision === 'create').length +
      shownSources.filter(({ s }) => s.decision === 'create').length;
    return activeCount === 0 ? 'none' : activeCount === totalShown ? 'all' : 'some';
  };

  return (
    <div className="@container text-[11.5px]">
      <div className="px-3 py-2 text-zinc-400 border-b border-[var(--t-border-subtle)] space-y-0.5">
        {isMcp ? (
          <div>
            AI proposals are tagged <span className="font-mono text-zinc-300">mcp</span>, keep their provenance and are linked to an import source. Proposed links start as{' '}
            <span className="text-zinc-300">Candidate</span>. Records already in the case are never overwritten.
          </div>
        ) : (
          <div>
            Imported records are tagged <span className="font-mono text-zinc-300">imported</span>, keep their original data and are linked to one import source. New links start as{' '}
            <span className="text-zinc-300">Candidate</span>. Records already in the case are never overwritten.
          </div>
        )}
        {plan.batch.unmapped.length > 0 && (
          <div className="flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400/80" />
            {plan.batch.unmapped.length} record(s) could not be mapped; they are preserved in the import source.
          </div>
        )}
        {plan.batch.warnings.map((w, i) => (
          <div key={i} className="text-amber-400/90">
            {w}
          </div>
        ))}
      </div>

      <div className="flex flex-col @[680px]:flex-row @[680px]:h-[46vh] min-h-[260px]">
        <div className="flex-1 min-w-0 flex flex-col max-h-[38vh] @[680px]:max-h-none">
          <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--t-border-subtle)]">
            <GroupCheck
              state={allShownState()}
              label={query ? 'Include all shown records' : 'Include all records'}
              onChange={toggleAllShown}
            />
            <input className="t-input !h-[24px] flex-1 min-w-0" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter records…" aria-label="Filter records" spellCheck={false} />
            {plan.entities.length > 0 && (
              <>
                <span className="text-zinc-500 whitespace-nowrap">Group by</span>
                <Select value={by} onChange={(e) => setBy(e.target.value as GroupBy)} className="t-input !h-[24px] !py-0 !w-[104px]" aria-label="Group by">
                  <option value="type">Type</option>
                  <option value="site">Website</option>
                  <option value="match">Match</option>
                </Select>
              </>
            )}
          </div>
          <div className="flex-1 overflow-y-auto">
            {totalItems === 0 && <div className="px-3 py-3 text-zinc-500">No entities could be mapped from this file.</div>}
            {totalItems > 0 && totalShown === 0 && <div className="px-3 py-3 text-zinc-500">No records match “{query.trim()}”.</div>}
            {groups.map((g) => {
              const id = `${by}:${g.key}`;
              const open = !closed.has(id);
              const label = labelOf(g.key);
              return (
                <div key={id}>
                  <div className="sticky top-0 z-10 flex items-center gap-2 px-3 h-[28px] bg-[var(--t-raised)] border-b border-[var(--t-border-subtle)]">
                    <GroupCheck state={stateOf(g.items)} label={`Include ${label}`} onChange={(on) => set(g.items, on ? 'accept' : 'skip')} />
                    <button type="button" aria-expanded={open} onClick={() => toggleGroup(id)} className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-zinc-200 font-medium">
                      <span className="truncate">{label}</span>
                      <span className="font-mono text-[11px] font-normal text-zinc-500">{g.items.length}</span>
                      {open ? <ChevronDown className="w-3 h-3 text-zinc-500" /> : <ChevronRight className="w-3 h-3 text-zinc-500" />}
                    </button>
                  </div>
                  {open &&
                    g.items.map((i) => {
                      const p = plan.entities[i];
                      const on = p.decision !== 'skip';
                      const site = siteOf(p.item);
                      return (
                        <div
                          key={p.item.key + i}
                          onMouseEnter={() => setHovered(p.item.key)}
                          onMouseLeave={() => setHovered(null)}
                          className={`flex items-center gap-2 px-3 h-[28px] border-b border-[var(--t-border-subtle)] [content-visibility:auto] [contain-intrinsic-height:28px] ${hovered === p.item.key ? 'bg-[var(--t-hover)]' : ''}`}
                        >
                          <label className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" className="shrink-0 accent-[var(--t-accent)]" checked={on} onChange={() => set([i], on ? 'skip' : suggestedDecision(p))} />
                            <span style={{ color: getEntityTypeColor(p.item.type) }} className="shrink-0">
                              <EntityIcon type={p.item.type} className="w-3.5 h-3.5" />
                            </span>
                            <span className={`truncate ${on ? 'text-zinc-200' : 'text-zinc-500 line-through'}`} title={p.item.note ? `${p.item.name} — ${p.item.note}` : p.item.name}>
                              {p.item.name}
                            </span>
                            {by !== 'site' && site && <span className="shrink-0 max-w-[130px] truncate text-zinc-500">{site}</span>}
                          </label>
                          {p.duplicateOf && on && (
                            <Select
                              value={p.decision}
                              onChange={(e) => set([i], e.target.value as EntityDecision)}
                              className="t-input !h-[22px] !py-0 !w-[168px] shrink-0"
                              title={`Matches “${p.duplicateOf.name}” by ${p.duplicateOf.matchedOn}`}
                              aria-label={`How to import ${p.item.name}`}
                            >
                              <option value="link-existing">Use “{p.duplicateOf.name}”</option>
                              <option value="create">Create new</option>
                            </Select>
                          )}
                        </div>
                      );
                    })}
                </div>
              );
            })}

            {shownRels.length > 0 && (
              <div>
                <div className="sticky top-0 z-10 flex items-center gap-2 px-3 h-[28px] bg-[var(--t-raised)] border-b border-[var(--t-border-subtle)]">
                  <GroupCheck
                    state={binaryStateOf(plan.relationships, shownRels.map((x) => x.i))}
                    label="Include Proposed Relationships"
                    onChange={(on) => onChange(decideRelationships(plan, shownRels.map((x) => x.i), on ? 'create' : 'skip'))}
                  />
                  <button type="button" aria-expanded={!closed.has('mcp:rels')} onClick={() => toggleGroup('mcp:rels')} className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-zinc-200 font-medium">
                    <span className="truncate">Proposed Relationships</span>
                    <span className="font-mono text-[11px] font-normal text-zinc-500">{shownRels.length}</span>
                    {!closed.has('mcp:rels') ? <ChevronDown className="w-3 h-3 text-zinc-500" /> : <ChevronRight className="w-3 h-3 text-zinc-500" />}
                  </button>
                </div>
                {!closed.has('mcp:rels') &&
                  shownRels.map(({ r, i }) => {
                    const on = r.decision === 'create';
                    const srcName = entityNames.get(r.item.source) ?? r.item.source;
                    const tgtName = entityNames.get(r.item.target) ?? r.item.target;
                    return (
                      <div key={r.item.key + i} className="flex items-center gap-2 px-3 h-[28px] border-b border-[var(--t-border-subtle)]">
                        <label className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            className="shrink-0 accent-[var(--t-accent)]"
                            checked={on}
                            disabled={Boolean(r.duplicateOf)}
                            onChange={() => onChange(decideRelationships(plan, [i], on ? 'skip' : 'create'))}
                          />
                          <Link2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span className={`truncate ${on ? 'text-zinc-200' : 'text-zinc-500 line-through'}`} title={r.item.note || `${srcName} → ${r.item.type} → ${tgtName}`}>
                            {srcName} <span className="font-mono text-[10.5px] text-zinc-400">{r.item.type}</span> {tgtName}
                          </span>
                        </label>
                        <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                          {r.duplicateOf ? 'Already exists' : 'Candidate'}
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}

            {shownNotes.length > 0 && (
              <div>
                <div className="sticky top-0 z-10 flex items-center gap-2 px-3 h-[28px] bg-[var(--t-raised)] border-b border-[var(--t-border-subtle)]">
                  <GroupCheck
                    state={binaryStateOf(notes, shownNotes.map((x) => x.i))}
                    label="Include Proposed Notes"
                    onChange={(on) => onChange(decideNotes(plan, shownNotes.map((x) => x.i), on ? 'create' : 'skip'))}
                  />
                  <button type="button" aria-expanded={!closed.has('mcp:notes')} onClick={() => toggleGroup('mcp:notes')} className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-zinc-200 font-medium">
                    <span className="truncate">Proposed Notes</span>
                    <span className="font-mono text-[11px] font-normal text-zinc-500">{shownNotes.length}</span>
                    {!closed.has('mcp:notes') ? <ChevronDown className="w-3 h-3 text-zinc-500" /> : <ChevronRight className="w-3 h-3 text-zinc-500" />}
                  </button>
                </div>
                {!closed.has('mcp:notes') &&
                  shownNotes.map(({ n, i }) => {
                    const on = n.decision === 'create';
                    return (
                      <div key={n.item.key + i} className="flex items-center gap-2 px-3 h-[28px] border-b border-[var(--t-border-subtle)]">
                        <label className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            className="shrink-0 accent-[var(--t-accent)]"
                            checked={on}
                            onChange={() => onChange(decideNotes(plan, [i], on ? 'skip' : 'create'))}
                          />
                          <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span className={`truncate ${on ? 'text-zinc-200' : 'text-zinc-500 line-through'}`} title={n.item.content.slice(0, 240)}>
                            {n.item.title}
                          </span>
                        </label>
                        <span className="font-mono text-[10px] text-zinc-500 shrink-0">#mcp</span>
                      </div>
                    );
                  })}
              </div>
            )}

            {shownSources.length > 0 && (
              <div>
                <div className="sticky top-0 z-10 flex items-center gap-2 px-3 h-[28px] bg-[var(--t-raised)] border-b border-[var(--t-border-subtle)]">
                  <GroupCheck
                    state={binaryStateOf(sources, shownSources.map((x) => x.i))}
                    label="Include Attached Sources"
                    onChange={(on) => onChange(decideSources(plan, shownSources.map((x) => x.i), on ? 'create' : 'skip'))}
                  />
                  <button type="button" aria-expanded={!closed.has('mcp:sources')} onClick={() => toggleGroup('mcp:sources')} className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-zinc-200 font-medium">
                    <span className="truncate">Attached Sources</span>
                    <span className="font-mono text-[11px] font-normal text-zinc-500">{shownSources.length}</span>
                    {!closed.has('mcp:sources') ? <ChevronDown className="w-3 h-3 text-zinc-500" /> : <ChevronRight className="w-3 h-3 text-zinc-500" />}
                  </button>
                </div>
                {!closed.has('mcp:sources') &&
                  shownSources.map(({ s, i }) => {
                    const on = s.decision === 'create';
                    return (
                      <div key={s.item.key + i} className="flex items-center gap-2 px-3 h-[28px] border-b border-[var(--t-border-subtle)]">
                        <label className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            className="shrink-0 accent-[var(--t-accent)]"
                            checked={on}
                            onChange={() => onChange(decideSources(plan, [i], on ? 'skip' : 'create'))}
                          />
                          <Globe className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span className={`flex-1 min-w-0 truncate ${on ? 'text-zinc-200' : 'text-zinc-500 line-through'}`} title={s.item.url ? `${s.item.title} — ${s.item.url}` : s.item.title}>
                            {s.item.title}
                          </span>
                          {s.item.url && <span className="hidden @[500px]:inline shrink-0 max-w-[160px] truncate text-zinc-500">{s.item.url}</span>}
                        </label>
                        <span className="font-mono text-[10px] text-zinc-500 shrink-0">#mcp</span>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>

        <div className="w-full h-[220px] @[680px]:w-[300px] @[680px]:h-auto shrink-0 flex flex-col border-t @[680px]:border-t-0 @[680px]:border-l border-[var(--t-border)] bg-[var(--t-bg)]">
          <div className="px-3 pt-2 t-label">On the graph</div>
          <ImportPreviewGraph plan={plan} links={changes.links} hovered={hovered} onHover={setHovered} />
          <div className="px-3 py-2 space-y-1 text-zinc-400">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-400" /> New
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-zinc-400" /> Already in the case
              </span>
            </div>
            {changes.existingLinks > 0 && <div>{changes.existingLinks} link(s) already exist.</div>}
            {changes.droppedLinks > 0 && <div className="text-[var(--t-warn)]">{changes.droppedLinks} link(s) are left out because one end is skipped.</div>}
            {plan.entities.length > PREVIEW_LIMIT && (
              <div>
                Showing the first {PREVIEW_LIMIT} of {plan.entities.length} records.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import type { ProjectData } from '@/types';
import { EntityIcon, getEntityTypeColor, getEntityTypeLabel } from '@/components/common/EntityIcon';
import { Select } from '@/components/common/Select';
import type { EntityDecision, ImportPlan } from '@/services/import/plan';
import { decide, groupPlan, siteOf, suggestedDecision, type GroupBy, type ImportChanges } from '@/services/import/review';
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

/** Second step of an import: choose what enters the case and see what it does to the graph. */
export const ImportReview: React.FC<ImportReviewProps> = ({ plan, changes, projectData, onChange }) => {
  const [by, setBy] = useState<GroupBy>('type');
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [hovered, setHovered] = useState<string | null>(null);
  const groups = useMemo(() => groupPlan(plan, by, query), [plan, by, query]);
  const shown = groups.flatMap((g) => g.items);

  const set = (items: number[], decision: EntityDecision | 'accept') => onChange(decide(plan, items, decision, projectData));
  const stateOf = (items: number[]) => {
    const on = items.filter((i) => plan.entities[i].decision !== 'skip').length;
    return on === 0 ? 'none' : on === items.length ? 'all' : 'some';
  };
  const labelOf = (key: string) => (by === 'type' ? getEntityTypeLabel(key) : by === 'match' ? MATCH_LABEL[key] : key || 'No website');
  const toggleGroup = (key: string) => {
    const next = new Set(closed);
    if (!next.delete(key)) next.add(key);
    setClosed(next);
  };

  return (
    <div className="text-[11.5px]">
      <div className="px-3 py-2 text-zinc-400 border-b border-[var(--t-border-subtle)] space-y-0.5">
        <div>
          Imported records are tagged <span className="font-mono text-zinc-300">imported</span>, keep their original data and are linked to one import source. New links start as{' '}
          <span className="text-zinc-300">Candidate</span>. Records already in the case are never overwritten.
        </div>
        {plan.batch.unmapped.length > 0 && (
          <div className="flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400/80" />
            {plan.batch.unmapped.length} record(s) could not be mapped; they are preserved in the import source.
          </div>
        )}
        {plan.batch.warnings.map((w, i) => (
          <div key={i}>{w}</div>
        ))}
      </div>

      <div className="flex h-[46vh] min-h-[260px]">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--t-border-subtle)]">
            <GroupCheck state={shown.length === 0 ? 'none' : stateOf(shown)} label={query ? 'Include all shown records' : 'Include all records'} onChange={(on) => set(shown, on ? 'accept' : 'skip')} />
            <input className="t-input !h-[24px] flex-1 min-w-0" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter records…" aria-label="Filter records" spellCheck={false} />
            <span className="text-zinc-500 whitespace-nowrap">Group by</span>
            <Select value={by} onChange={(e) => setBy(e.target.value as GroupBy)} className="t-input !h-[24px] !py-0 !w-[104px]" aria-label="Group by">
              <option value="type">Type</option>
              <option value="site">Website</option>
              <option value="match">Match</option>
            </Select>
          </div>
          <div className="flex-1 overflow-y-auto">
            {plan.entities.length === 0 && <div className="px-3 py-3 text-zinc-500">No entities could be mapped from this file.</div>}
            {plan.entities.length > 0 && groups.length === 0 && <div className="px-3 py-3 text-zinc-500">No records match “{query.trim()}”.</div>}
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
                            <span className={`truncate ${on ? 'text-zinc-200' : 'text-zinc-500 line-through'}`} title={p.item.name}>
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
          </div>
        </div>

        <div className="w-[300px] shrink-0 flex flex-col border-l border-[var(--t-border)] bg-[var(--t-bg)]">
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

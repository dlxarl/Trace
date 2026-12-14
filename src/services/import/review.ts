/** Reviewing an import: groups, decisions for many entities at once, and what will change. */
import type { ProjectData } from '@/types';
import type { ImportEntity } from './types';
import { planRelationships, type EntityDecision, type ImportPlan, type PlannedEntity } from './plan';

export type GroupBy = 'type' | 'site' | 'match';

export interface PlanGroup {
  /** Entity type, site, or 'new' / 'existing' / 'similar'. */
  key: string;
  /** Positions in plan.entities. */
  items: number[];
}

/** Website an entity was found on, or '' when the tool reported none. */
export function siteOf(item: ImportEntity): string {
  for (const v of [item.source_url, item.attributes?.url]) {
    if (typeof v !== 'string') continue;
    try {
      return new URL(v).hostname.replace(/^www\./, '');
    } catch {
      /* not a URL */
    }
  }
  const platform = item.attributes?.platform;
  return typeof platform === 'string' ? platform.trim().toLowerCase() : '';
}

/** 'existing': the same record is in the case. 'similar': only an attribute matches, the user decides. */
export function matchOf(p: PlannedEntity): 'new' | 'existing' | 'similar' {
  if (!p.duplicateOf) return 'new';
  return p.duplicateOf.matchedOn === 'attribute' ? 'similar' : 'existing';
}

export function groupPlan(plan: ImportPlan, by: GroupBy, query = ''): PlanGroup[] {
  const q = query.trim().toLowerCase();
  const groups = new Map<string, number[]>();
  plan.entities.forEach((p, i) => {
    const site = siteOf(p.item);
    if (q && !`${p.item.name} ${p.item.type} ${site} ${p.duplicateOf?.name ?? ''}`.toLowerCase().includes(q)) return;
    const key = by === 'type' ? p.item.type : by === 'site' ? site : matchOf(p);
    const items = groups.get(key);
    if (items) items.push(i);
    else groups.set(key, [i]);
  });
  const list = [...groups].map(([key, items]) => ({ key, items }));
  if (by === 'match') {
    const order = ['similar', 'new', 'existing'];
    return list.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  }
  // Largest first; entities without a site last.
  return list.sort((a, b) => Number(a.key === '') - Number(b.key === '') || b.items.length - a.items.length || a.key.localeCompare(b.key));
}

export const suggestedDecision = (p: PlannedEntity): EntityDecision => (matchOf(p) === 'existing' ? 'link-existing' : 'create');

/** Sets decisions and works out again which links already exist. */
export function decide(plan: ImportPlan, items: number[], decision: EntityDecision | 'accept', project: ProjectData): ImportPlan {
  const chosen = new Set(items);
  const entities = plan.entities.map((p, i) => {
    if (!chosen.has(i)) return p;
    // Accepting a group keeps choices already made in it.
    if (decision === 'accept') return p.decision === 'skip' ? { ...p, decision: suggestedDecision(p) } : p;
    return { ...p, decision };
  });
  return { ...plan, entities, relationships: planRelationships(plan.batch, entities, project, plan.relationships) };
}

export function decideRelationships(plan: ImportPlan, items: number[], decision: 'create' | 'skip'): ImportPlan {
  const chosen = new Set(items);
  const relationships = plan.relationships.map((r, i) => {
    if (!chosen.has(i)) return r;
    if (r.duplicateOf) return { ...r, decision: 'skip' as const, userSkipped: decision === 'skip' || undefined };
    return { ...r, decision, userSkipped: decision === 'skip' || undefined };
  });
  return { ...plan, relationships };
}

export function decideNotes(plan: ImportPlan, items: number[], decision: 'create' | 'skip'): ImportPlan {
  const chosen = new Set(items);
  const notes = (plan.notes ?? []).map((n, i) => (chosen.has(i) ? { ...n, decision } : n));
  return { ...plan, notes };
}

export function decideSources(plan: ImportPlan, items: number[], decision: 'create' | 'skip'): ImportPlan {
  const chosen = new Set(items);
  const sources = (plan.sources ?? []).map((s, i) => (chosen.has(i) ? { ...s, decision } : s));
  return { ...plan, sources };
}

export interface ImportChanges {
  created: number;
  linked: number;
  skipped: number;
  /** Positions in plan.relationships that will really be created. */
  links: number[];
  /** Links left out because one end is skipped. */
  droppedLinks: number;
  existingLinks: number;
  /** Proposed notes selected for creation. */
  notes: number;
  /** Proposed attached sources selected for creation. */
  sources: number;
}

/** What buildImportRecords() will write for this plan. */
export function importChanges(plan: ImportPlan): ImportChanges {
  const target = new Map<string, string>();
  const out: ImportChanges = {
    created: 0,
    linked: 0,
    skipped: 0,
    links: [],
    droppedLinks: 0,
    existingLinks: 0,
    notes: (plan.notes ?? []).filter((n) => n.decision === 'create').length,
    sources: (plan.sources ?? []).filter((s) => s.decision === 'create').length,
  };
  for (const p of plan.entities) {
    if (p.decision === 'skip') out.skipped++;
    else if (p.decision === 'link-existing' && p.duplicateOf) {
      out.linked++;
      target.set(p.item.key, `existing:${p.duplicateOf.id}`);
    } else {
      out.created++;
      target.set(p.item.key, `new:${p.item.key}`);
    }
  }
  plan.relationships.forEach((r, i) => {
    const s = target.get(r.item.source);
    const t = target.get(r.item.target);
    if (!s || !t || s === t) out.droppedLinks++;
    else if (r.duplicateOf) out.existingLinks++;
    else if (r.decision === 'skip') {
      /* user skipped this link */
    } else out.links.push(i);
  });
  return out;
}

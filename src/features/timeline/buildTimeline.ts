/**
 * Timeline model: relationships with a time period, and the dates sources were
 * accessed or preserved. Supports entity, verification status, tag and date-range
 * filtering, adaptive zoom ticks, and "As of" date extraction on bar click.
 */
import { parsePartialDate, type ProjectData, type Relationship, type RelationshipStatus } from '@/types';
import { endOfPartialDate } from '@/features/graph/asOf';

export interface PeriodItem {
  kind: 'period';
  id: string;
  label: string; // "Elena → Acme"
  type: string;
  status: RelationshipStatus;
  from: number;
  to: number | null; // null = ongoing
  /** Last millisecond covered by `valid_to`, or null when ongoing. */
  toEnd: number | null;
  fromText: string;
  toText: string;
  /** Canonical partial ISO date inside this period for opening Graph "As of". */
  asOfIso: string;
  entityIds: string[];
  tags: string[];
}

export interface SourceItem {
  kind: 'source';
  id: string;
  label: string;
  at: number;
  atText: string;
  preserved: boolean;
}

export type TimelineItem = PeriodItem | SourceItem;

export interface Timeline {
  items: TimelineItem[];
  min: number;
  max: number;
  /** Relationships with no valid_from/valid_to — shown as a count, not guessed. */
  undated: number;
}

export interface TimelineOptions {
  entityId?: string | null;
  status?: RelationshipStatus | '' | null;
  tag?: string | null;
  /** Optional partial date (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`) bounding the start of the visible window. */
  fromDate?: string | null;
  /** Optional partial date (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`) bounding the end of the visible window. */
  toDate?: string | null;
  includeSources?: boolean;
  now?: number;
}

export interface TimelineTick {
  ms: number;
  label: string;
}

const DAY = 86_400_000;

function relationshipTags(r: Relationship, entityTagsById: Map<string, string[]>): string[] {
  const fmTags = Array.isArray(r.extraFrontmatter?.tags)
    ? r.extraFrontmatter.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];
  return [
    ...new Set([
      ...fmTags,
      ...(entityTagsById.get(r.source_entity) ?? []),
      ...(entityTagsById.get(r.target_entity) ?? []),
    ]),
  ];
}

/** Sorted list of tags usable for filtering timeline periods. */
export function timelineTags(data: ProjectData): string[] {
  const entityTagsById = new Map(data.entities.map((e) => [e.id, e.tags ?? []]));
  const seen = new Set<string>();
  for (const r of data.relationships) {
    if (!parsePartialDate(r.valid_from) && !parsePartialDate(r.valid_to)) continue;
    for (const t of relationshipTags(r, entityTagsById)) seen.add(t);
  }
  if (seen.size === 0) {
    for (const e of data.entities) for (const t of e.tags ?? []) seen.add(t);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

export function buildTimeline(data: ProjectData, opts: TimelineOptions = {}): Timeline {
  const now = opts.now ?? Date.now();
  const entityById = new Map(data.entities.map((e) => [e.id, e]));
  const entityTagsById = new Map(data.entities.map((e) => [e.id, e.tags ?? []]));
  const name = (id: string) => entityById.get(id)?.name ?? id;

  const parsedRangeFrom = opts.fromDate ? parsePartialDate(opts.fromDate) : null;
  const parsedRangeTo = opts.toDate ? parsePartialDate(opts.toDate) : null;
  const rangeFrom = parsedRangeFrom ? parsedRangeFrom.ms : null;
  const rangeTo = parsedRangeTo ? endOfPartialDate(parsedRangeTo) : null;

  const items: TimelineItem[] = [];
  const matchingRelEvidence = new Set<string>();
  let undated = 0;

  for (const r of data.relationships) {
    if (opts.entityId && r.source_entity !== opts.entityId && r.target_entity !== opts.entityId) continue;
    if (opts.status && r.status !== opts.status) continue;
    const tags = relationshipTags(r, entityTagsById);
    if (opts.tag && !tags.includes(opts.tag)) continue;

    const from = parsePartialDate(r.valid_from);
    const to = parsePartialDate(r.valid_to);
    if (!from && !to) {
      undated++;
      continue;
    }

    // Only an end date: the period ends there, start unknown — drawn from the end date.
    const start = (from ?? to)!.ms;
    const endCovered = to ? endOfPartialDate(to) : now;

    if (rangeFrom !== null && endCovered < rangeFrom) continue;
    if (rangeTo !== null && start > rangeTo) continue;

    (r.evidence || []).forEach((sid) => matchingRelEvidence.add(sid));

    items.push({
      kind: 'period',
      id: r.id,
      label: `${name(r.source_entity)} ${r.directed === false ? '—' : '→'} ${name(r.target_entity)}`,
      type: r.type,
      status: r.status,
      from: start,
      to: to ? to.ms : null,
      toEnd: to ? endOfPartialDate(to) : null,
      fromText: from?.iso ?? '?',
      toText: to?.iso ?? 'ongoing',
      asOfIso: from?.iso ?? to!.iso,
      entityIds: [r.source_entity, r.target_entity],
      tags,
    });
  }

  const narrowSourcesToCited = Boolean(opts.entityId || opts.status || opts.tag);
  if (opts.includeSources !== false) {
    for (const s of data.sources) {
      if (narrowSourcesToCited && !matchingRelEvidence.has(s.id)) continue;
      const t = Date.parse(s.accessed_at);
      if (isNaN(t)) continue;
      if (rangeFrom !== null && t < rangeFrom) continue;
      if (rangeTo !== null && t > rangeTo) continue;
      items.push({
        kind: 'source',
        id: s.id,
        label: s.title,
        at: t,
        atText: new Date(t).toISOString().slice(0, 10),
        preserved: !!s.captures?.length,
      });
    }
  }

  const startOf = (i: TimelineItem) => (i.kind === 'period' ? i.from : i.at);
  items.sort((a, b) => startOf(a) - startOf(b) || a.label.localeCompare(b.label));

  const edges = items.flatMap((i) => (i.kind === 'period' ? [i.from, i.to ?? now] : [i.at]));
  let min = edges.length ? Math.min(...edges) : now;
  let max = edges.length ? Math.max(...edges) : now;

  if (rangeFrom !== null) min = rangeFrom;
  if (rangeTo !== null) max = rangeTo;
  if (max <= min) max = min + DAY * 30;

  return { items, min, max, undated };
}

/** Adaptive UTC ticks along `[min, max]` (years → months → days as zoomed in). */
export function buildTimelineTicks(min: number, max: number, targetCount = 8): TimelineTick[] {
  const span = Math.max(DAY, max - min);
  const desired = Math.max(2, Math.min(80, Math.round(targetCount)));
  const approxStepDays = span / DAY / desired;

  // Year ticks
  if (approxStepDays >= 240) {
    const startYear = new Date(min).getUTCFullYear();
    const endYear = new Date(max).getUTCFullYear();
    const yearStep = Math.max(1, Math.ceil((endYear - startYear) / desired));
    const out: TimelineTick[] = [];
    for (let y = startYear; y <= endYear + 1; y += yearStep) {
      const ms = Date.UTC(y, 0, 1);
      if (ms >= min - 1 && ms <= max + 1) out.push({ ms, label: String(y) });
    }
    return out;
  }

  // Month ticks
  if (approxStepDays >= 18) {
    const monthStep = approxStepDays >= 120 ? 6 : approxStepDays >= 60 ? 3 : approxStepDays >= 32 ? 2 : 1;
    const d0 = new Date(min);
    let y = d0.getUTCFullYear();
    let m = Math.floor(d0.getUTCMonth() / monthStep) * monthStep;
    const out: TimelineTick[] = [];
    for (let guard = 0; guard < 240; guard++) {
      const ms = Date.UTC(y, m, 1);
      if (ms > max + 1) break;
      if (ms >= min - 1) {
        const dt = new Date(ms);
        const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
        out.push({ ms, label: ym });
      }
      m += monthStep;
      while (m >= 12) {
        m -= 12;
        y++;
      }
    }
    return out;
  }

  // Day ticks
  const dayStep = approxStepDays >= 10 ? 14 : approxStepDays >= 5 ? 7 : approxStepDays >= 2 ? 2 : 1;
  const firstDay = Math.floor(min / DAY) * DAY;
  const out: TimelineTick[] = [];
  for (let ms = firstDay; ms <= max + 1 && out.length < 200; ms += dayStep * DAY) {
    if (ms >= min - 1) {
      out.push({ ms, label: new Date(ms).toISOString().slice(0, 10) });
    }
  }
  return out;
}

/**
 * Picks an ISO date inside `item` when the user clicks its period bar so that
 * opening Graph "As of" is guaranteed to keep `activeAt(rel, date)` true.
 */
export function asOfDateForPeriod(item: PeriodItem, clickRatio?: number, axis?: { min: number; max: number }): string {
  if (clickRatio === undefined || !Number.isFinite(clickRatio)) {
    return item.asOfIso;
  }
  const r = Math.max(0, Math.min(1, clickRatio));
  // The bar is drawn only as far as the visible window reaches.
  const visualStart = axis ? Math.max(item.from, axis.min) : item.from;
  const visualEnd = Math.min(item.to ?? axis?.max ?? item.from, axis?.max ?? Infinity);
  if (visualEnd <= visualStart) {
    return item.asOfIso;
  }
  let picked = visualStart + r * (visualEnd - visualStart);
  if (item.toEnd !== null && picked > item.toEnd) picked = item.toEnd;
  if (picked < item.from) picked = item.from;
  return new Date(picked).toISOString().slice(0, 10);
}

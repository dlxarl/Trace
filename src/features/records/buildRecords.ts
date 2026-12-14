/** Rows for the Records view: one per entity, with metrics, attributes, grouping and saved views. */
import { admiraltyCode, ENTITY_TYPES, type Entity, type EntityType, type ProjectData } from '@/types';

export interface RecordRow {
  id: string;
  name: string;
  type: EntityType;
  aliases: string[];
  tags: string[];
  /** Formatted string values of entity attributes (excluding inline data-URI blobs). */
  attributes: Record<string, string>;
  /** Number of relationships touching the entity. */
  links: number;
  /** Relationships touching it that cite no source. */
  unsourced: number;
  /** Best Admiralty code among the sources behind its links ("A1" > "B2"), or "". */
  rating: string;
  updated_at: string;
}

export type BuiltinSortKey = 'name' | 'type' | 'links' | 'unsourced' | 'rating' | 'updated_at';
export type SortKey = BuiltinSortKey | `attr:${string}`;

export type BuiltinColumnKey = 'type' | 'links' | 'unsourced' | 'rating' | 'updated_at' | 'tags';
export const DEFAULT_BUILTIN_COLUMNS: BuiltinColumnKey[] = ['type', 'links', 'unsourced', 'rating', 'updated_at', 'tags'];

export interface RecordColumnsConfig {
  builtin: BuiltinColumnKey[];
  attributes: string[];
}
export const DEFAULT_RECORD_COLUMNS: RecordColumnsConfig = {
  builtin: [...DEFAULT_BUILTIN_COLUMNS],
  attributes: [],
};

export type RecordGroupBy = 'none' | 'type' | 'tag';

export interface RecordGroup {
  key: string;
  label: string;
  rows: RecordRow[];
}

export interface RecordFilter {
  query: string;
  type: EntityType | '';
  tag: string;
  /** all | none (no links) | unsourced (at least one link without a source) */
  links: 'all' | 'none' | 'unsourced';
}
export const NO_RECORD_FILTER: RecordFilter = { query: '', type: '', tag: '', links: 'all' };

export interface SavedRecordView {
  id: string;
  name: string;
  filter: RecordFilter;
  columns: RecordColumnsConfig;
  groupBy: RecordGroupBy;
  sort: { key: SortKey; dir: 'asc' | 'desc' };
  view: 'table' | 'cards';
}

/** Lower is better: A1 → 0, B2 → 11, F6 → 55; no code → 99. */
export function ratingRank(code: string): number {
  if (!code) return 99;
  const l = 'ABCDEF'.indexOf(code[0]);
  const c = Number(code[1]);
  return (l < 0 ? 9 : l) * 10 + (Number.isFinite(c) ? c - 1 : 9);
}

export function formatAttributeValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^data:image\//i.test(trimmed)) return '';
    return trimmed;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value
      .map((item) => formatAttributeValue(item))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return '';
}

export function extractRowAttributes(raw: Record<string, unknown> | undefined): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim();
    if (!key || key === 'photo') continue;
    const formatted = formatAttributeValue(v);
    if (formatted) out[key] = formatted;
  }
  return out;
}

export function buildRecords(data: ProjectData): RecordRow[] {
  const src = new Map(data.sources.map((s) => [s.id, s]));
  const stats = new Map<string, { links: number; unsourced: number; best: string }>();
  const touch = (id: string) => {
    let s = stats.get(id);
    if (!s) stats.set(id, (s = { links: 0, unsourced: 0, best: '' }));
    return s;
  };
  for (const r of data.relationships) {
    const codes = (r.evidence || []).map((e) => admiraltyCode(src.get(e) ?? {})).filter(Boolean);
    const bestHere = codes.sort((a, b) => ratingRank(a) - ratingRank(b))[0] ?? '';
    for (const id of [r.source_entity, r.target_entity]) {
      const s = touch(id);
      s.links++;
      if (!r.evidence || r.evidence.length === 0) s.unsourced++;
      if (bestHere && ratingRank(bestHere) < ratingRank(s.best)) s.best = bestHere;
    }
  }
  return data.entities.map((e: Entity) => {
    const s = stats.get(e.id);
    return {
      id: e.id,
      name: e.name,
      type: e.type,
      aliases: e.aliases,
      tags: e.tags ?? [],
      attributes: extractRowAttributes(e.attributes),
      links: s?.links ?? 0,
      unsourced: s?.unsourced ?? 0,
      rating: s?.best ?? '',
      updated_at: e.updated_at,
    };
  });
}

export function filterRecords(rows: RecordRow[], f: RecordFilter): RecordRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.type && r.type !== f.type) return false;
    if (f.tag && !r.tags.includes(f.tag)) return false;
    if (f.links === 'none' && r.links > 0) return false;
    if (f.links === 'unsourced' && r.unsourced === 0) return false;
    if (
      q &&
      !(
        r.name.toLowerCase().includes(q) ||
        r.aliases.some((a) => a.toLowerCase().includes(q)) ||
        r.tags.some((t) => t.toLowerCase().includes(q)) ||
        Object.values(r.attributes).some((v) => v.toLowerCase().includes(q))
      )
    ) {
      return false;
    }
    return true;
  });
}

export function sortRecords(rows: RecordRow[], key: SortKey, dir: 'asc' | 'desc'): RecordRow[] {
  const m = dir === 'asc' ? 1 : -1;
  if (key.startsWith('attr:')) {
    const attrKey = key.slice(5);
    return [...rows].sort((a, b) => {
      const av = a.attributes[attrKey] ?? '';
      const bv = b.attributes[attrKey] ?? '';
      // Empty attribute values always sink to the end regardless of sort direction.
      if (!av && !bv) return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      if (!av) return 1;
      if (!bv) return -1;
      const cmp = av.localeCompare(bv, undefined, { sensitivity: 'base', numeric: true });
      return m * cmp || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  }
  const builtinKey = key as BuiltinSortKey;
  const cmp = (a: RecordRow, b: RecordRow) => {
    switch (builtinKey) {
      case 'links':
      case 'unsourced':
        return a[builtinKey] - b[builtinKey];
      case 'rating':
        return ratingRank(a.rating) - ratingRank(b.rating);
      case 'updated_at':
        return (Date.parse(a.updated_at) || 0) - (Date.parse(b.updated_at) || 0);
      default:
        return a[builtinKey].localeCompare(b[builtinKey], undefined, { sensitivity: 'base' });
    }
  };
  // Ties fall back to the name so the order is stable and predictable.
  return [...rows].sort((a, b) => m * cmp(a, b) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export const allTags = (rows: RecordRow[]): string[] => [...new Set(rows.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b));

export const allAttributeKeys = (rows: RecordRow[]): string[] =>
  [...new Set(rows.flatMap((r) => Object.keys(r.attributes)))].sort((a, b) => a.localeCompare(b));

export function groupRecords(rows: RecordRow[], groupBy: RecordGroupBy): RecordGroup[] {
  if (groupBy === 'none') {
    return [{ key: 'all', label: 'All records', rows }];
  }
  if (groupBy === 'type') {
    const typeLabels = new Map<string, string>(ENTITY_TYPES.map((t) => [t.type, t.label]));
    const buckets = new Map<string, RecordRow[]>();
    for (const r of rows) {
      const list = buckets.get(r.type);
      if (list) list.push(r);
      else buckets.set(r.type, [r]);
    }
    return [...buckets.entries()]
      .map(([key, list]) => ({ key, label: typeLabels.get(key) ?? key, rows: list }))
      .sort((a, b) => b.rows.length - a.rows.length || a.label.localeCompare(b.label));
  }
  // groupBy === 'tag'
  const buckets = new Map<string, RecordRow[]>();
  const untagged: RecordRow[] = [];
  for (const r of rows) {
    if (r.tags.length === 0) {
      untagged.push(r);
      continue;
    }
    for (const t of r.tags) {
      const list = buckets.get(t);
      if (list) list.push(r);
      else buckets.set(t, [r]);
    }
  }
  const groups: RecordGroup[] = [...buckets.entries()]
    .map(([key, list]) => ({ key, label: `#${key}`, rows: list }))
    .sort((a, b) => b.rows.length - a.rows.length || a.key.localeCompare(b.key));
  if (untagged.length > 0) {
    groups.push({ key: '__untagged__', label: 'Untagged', rows: untagged });
  }
  return groups;
}

/** Adds or removes a tag on entities; returns only the entities that actually change. */
export function applyTag(entities: Entity[], ids: Set<string>, tag: string, mode: 'add' | 'remove', now = new Date().toISOString()): Entity[] {
  const t = tag.trim();
  if (!t) return [];
  const out: Entity[] = [];
  for (const e of entities) {
    if (!ids.has(e.id)) continue;
    const has = (e.tags ?? []).includes(t);
    if (mode === 'add' && !has) out.push({ ...e, tags: [...(e.tags ?? []), t], updated_at: now });
    if (mode === 'remove' && has) out.push({ ...e, tags: e.tags.filter((x) => x !== t), updated_at: now });
  }
  return out;
}

// ── Saved Views (per case) ─────────────────────────────────────────────────

const SAVED_VIEWS_KEY = (projectId: string) => `trace_records_views_${projectId}`;
const VALID_BUILTIN = new Set<string>(DEFAULT_BUILTIN_COLUMNS);
const VALID_ENTITY_TYPES = new Set<string>(ENTITY_TYPES.map((t) => t.type));
const VALID_BUILTIN_SORTS = new Set<string>(['name', 'type', 'links', 'unsourced', 'rating', 'updated_at']);

export function parseSavedRecordViews(raw: unknown): SavedRecordView[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedRecordView[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, any>;
    if (typeof o.id !== 'string' || typeof o.name !== 'string' || !o.name.trim()) continue;
    const f = o.filter && typeof o.filter === 'object' ? o.filter : {};
    const c = o.columns && typeof o.columns === 'object' ? o.columns : {};
    const s = o.sort && typeof o.sort === 'object' ? o.sort : {};

    const builtin = Array.isArray(c.builtin)
      ? c.builtin.filter((k: unknown): k is BuiltinColumnKey => typeof k === 'string' && VALID_BUILTIN.has(k))
      : [...DEFAULT_BUILTIN_COLUMNS];
    const attributes: string[] = Array.isArray(c.attributes)
      ? [...new Set<string>(c.attributes.filter((k: unknown): k is string => typeof k === 'string' && k.trim().length > 0 && k.length <= 80))]
      : [];

    const rawSortKey = typeof s.key === 'string' ? s.key : 'name';
    const sortKey: SortKey =
      VALID_BUILTIN_SORTS.has(rawSortKey) || (rawSortKey.startsWith('attr:') && rawSortKey.length > 5)
        ? (rawSortKey as SortKey)
        : 'name';

    out.push({
      id: o.id.slice(0, 64),
      name: o.name.trim().slice(0, 60),
      filter: {
        query: typeof f.query === 'string' ? f.query.slice(0, 200) : '',
        type: typeof f.type === 'string' && VALID_ENTITY_TYPES.has(f.type) ? (f.type as EntityType) : '',
        tag: typeof f.tag === 'string' ? f.tag.slice(0, 80) : '',
        links: f.links === 'none' || f.links === 'unsourced' ? f.links : 'all',
      },
      columns: { builtin, attributes },
      groupBy: o.groupBy === 'type' || o.groupBy === 'tag' ? o.groupBy : 'none',
      sort: { key: sortKey, dir: s.dir === 'desc' ? 'desc' : 'asc' },
      view: o.view === 'cards' ? 'cards' : 'table',
    });
  }
  return out;
}

export function loadSavedRecordViews(projectId: string): SavedRecordView[] {
  try {
    return parseSavedRecordViews(JSON.parse(localStorage.getItem(SAVED_VIEWS_KEY(projectId)) || '[]'));
  } catch {
    return [];
  }
}

export function storeSavedRecordViews(projectId: string, list: SavedRecordView[]) {
  try {
    localStorage.setItem(SAVED_VIEWS_KEY(projectId), JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

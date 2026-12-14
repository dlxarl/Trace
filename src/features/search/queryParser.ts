/**
 * Pure search query parser supporting inline `type:`, `tag:` and `status:`
 * operators alongside free-text words and quoted phrases.
 *
 * Examples:
 *   `type:person tag:vip rostova`
 *   `status:candidate "shadow financial"`
 *   `type:source ocr`
 */
import { ENTITY_TYPES, RELATIONSHIP_STATUSES, type EntityType, type RelationshipStatus } from '@/types';
import type { RecordKind } from './filters';

export interface ParsedSearchQuery {
  /** Lowercased free-text terms and phrases (all must match). */
  terms: string[];
  /** Record kinds requested via `type:entity|link|source|note`. */
  kinds: RecordKind[];
  /** Entity types requested via `type:person|domain|ip|...`. */
  entityTypes: EntityType[];
  /** Lowercased tag names requested via `tag:<name>`. */
  tags: string[];
  /** Relationship verification statuses requested via `status:<status>`. */
  statuses: RelationshipStatus[];
  hasOperators: boolean;
}

const KIND_ALIASES: Record<string, RecordKind> = {
  entity: 'entity',
  entities: 'entity',
  relationship: 'relationship',
  relationships: 'relationship',
  rel: 'relationship',
  link: 'relationship',
  links: 'relationship',
  source: 'source',
  sources: 'source',
  evidence: 'source',
  note: 'note',
  notes: 'note',
};

const ENTITY_TYPE_ALIASES: Map<string, EntityType> = (() => {
  const m = new Map<string, EntityType>();
  for (const t of ENTITY_TYPES) {
    m.set(t.type.toLowerCase(), t.type);
    m.set(t.label.toLowerCase(), t.type);
    m.set(t.label.toLowerCase().replace(/\s+/g, '_'), t.type);
    m.set(t.label.toLowerCase().replace(/\s+/g, '-'), t.type);
  }
  return m;
})();

const STATUS_ALIASES: Map<string, RelationshipStatus> = (() => {
  const m = new Map<string, RelationshipStatus>();
  for (const s of RELATIONSHIP_STATUSES) {
    m.set(s.status.toLowerCase(), s.status);
    m.set(s.label.toLowerCase(), s.status);
  }
  return m;
})();

interface RawToken {
  operator?: string;
  value: string;
}

function tokenize(input: string): RawToken[] {
  const tokens: RawToken[] = [];
  // Matches: key:"quoted val" | key:'quoted val' | key:val | "quoted phrase" | 'quoted phrase' | word
  const re = /(?:([a-zA-Z]+):(?:"([^"]*)"|'([^']*)'|(\S+)))|(?:"([^"]+)"|'([^']+)'|(\S+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    if (m[1]) {
      const val = (m[2] ?? m[3] ?? m[4] ?? '').trim();
      tokens.push({ operator: m[1].toLowerCase(), value: val });
    } else {
      const val = (m[5] ?? m[6] ?? m[7] ?? '').trim();
      if (val) tokens.push({ value: val });
    }
  }
  return tokens;
}

export function parseSearchQuery(raw: string): ParsedSearchQuery {
  const terms: string[] = [];
  const kinds: RecordKind[] = [];
  const entityTypes: EntityType[] = [];
  const tags: string[] = [];
  const statuses: RelationshipStatus[] = [];

  for (const tok of tokenize(raw)) {
    if (!tok.operator) {
      const low = tok.value.toLowerCase();
      if (low && !terms.includes(low)) terms.push(low);
      continue;
    }

    const val = tok.value.trim().toLowerCase();
    if (!val) continue;

    if (tok.operator === 'type') {
      const kind = KIND_ALIASES[val];
      if (kind) {
        if (!kinds.includes(kind)) kinds.push(kind);
        continue;
      }
      const et = ENTITY_TYPE_ALIASES.get(val);
      if (et) {
        if (!entityTypes.includes(et)) entityTypes.push(et);
        continue;
      }
      // Unknown `type:foo` falls back to literal text search so nothing is silently lost.
      terms.push(`type:${val}`);
      continue;
    }

    if (tok.operator === 'tag') {
      const cleanTag = val.replace(/^#+/, '').trim();
      if (cleanTag && !tags.includes(cleanTag)) tags.push(cleanTag);
      continue;
    }

    if (tok.operator === 'status') {
      const st = STATUS_ALIASES.get(val);
      if (st) {
        if (!statuses.includes(st)) statuses.push(st);
        continue;
      }
      terms.push(`status:${val}`);
      continue;
    }

    // Any other prefix (e.g. `http://...` or `port:443`) is treated as a free-text search term.
    const literal = `${tok.operator}:${val}`;
    if (!terms.includes(literal)) terms.push(literal);
  }

  return {
    terms,
    kinds,
    entityTypes,
    tags,
    statuses,
    hasOperators: kinds.length > 0 || entityTypes.length > 0 || tags.length > 0 || statuses.length > 0,
  };
}

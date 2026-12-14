/**
 * Canonical import model. Every adapter turns tool output into an ImportBatch;
 * nothing touches the investigation until the user reviews and commits it.
 */
import type { EntityType, RelationshipStatus, SourceType } from '@/types';

/** One entity as reported by an external tool, before de-duplication. */
export interface ImportEntity {
  /** Batch-local key used by relationships (not a TRACE id). */
  key: string;
  type: EntityType;
  name: string;
  aliases?: string[];
  attributes?: Record<string, unknown>;
  tags?: string[];
  /** Explicit reference to an existing entity id in the open case (e.g. MCP relationship endpoint). */
  existing_id?: string;
  /** Investigator or proposal note/rationale attached to the entity. */
  note?: string;
  /** Where the tool found it, when known. */
  source_url?: string;
  /** When the tool observed it (ISO 8601), when known. */
  observed_at?: string;
  /** Original record, kept verbatim in provenance. */
  raw?: unknown;
}

export interface ImportRelationship {
  key: string;
  source: string; // ImportEntity.key
  target: string; // ImportEntity.key
  type: string;
  directed?: boolean;
  /** Imported links default to "candidate": tool output is a lead, not a verified fact. */
  status?: RelationshipStatus;
  confidence?: number | null;
  valid_from?: string;
  valid_to?: string;
  /** Existing case source IDs cited by this link. */
  source_ids?: string[];
  /** Batch-local ImportSource keys cited by this link. */
  source_keys?: string[];
  tags?: string[];
  source_url?: string;
  observed_at?: string;
  note?: string;
  raw?: unknown;
}

export interface ImportNote {
  key: string;
  title: string;
  content: string;
  tags?: string[];
  /** Batch-local ImportEntity keys or existing case entity IDs referenced by this note. */
  entity_refs?: string[];
  observed_at?: string;
  raw?: unknown;
}

export interface ImportSource {
  key: string;
  title: string;
  url?: string;
  source_type?: SourceType;
  content?: string;
  /** Batch-local ImportEntity key or existing case entity ID this source relates to. */
  entity_ref?: string;
  /** Batch-local ImportRelationship key or existing case relationship ID this source supports. */
  relationship_ref?: string;
  tags?: string[];
  observed_at?: string;
  raw?: unknown;
}

/** A record the adapter could not map. Kept, never silently dropped. */
export interface UnmappedRecord {
  reason: string;
  raw: unknown;
}

export interface ImportBatch {
  /** Adapter id, e.g. "trace-json", "spiderfoot-csv", "mcp-proposals". */
  format: string;
  /** Producing tool as best known, e.g. "SpiderFoot". */
  tool: string;
  fileName?: string;
  /** Default tags added to created records (defaults to ["imported"]). */
  defaultTags?: string[];
  entities: ImportEntity[];
  relationships: ImportRelationship[];
  notes?: ImportNote[];
  sources?: ImportSource[];
  unmapped: UnmappedRecord[];
  warnings: string[];
}

export interface ImportAdapter {
  id: string;
  label: string;
  /** Cheap sniffing on file name + first bytes; highest score wins. 0 = no. */
  detect(fileName: string, text: string): number;
  parse(text: string, fileName?: string): ImportBatch;
}

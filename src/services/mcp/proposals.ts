/**
 * Pure (browser & Node safe) MCP proposal types and conversion into an ImportBatch.
 *
 * Every MCP write operation produces a Candidate proposal tagged "mcp".
 * Nothing enters the investigation until the user reviews and commits it via ImportReview.
 */
import type { EntityType, ProjectData, SourceType } from '../../types';
import type { ImportBatch, ImportEntity, ImportNote, ImportRelationship, ImportSource, UnmappedRecord } from '../import/types';

export type McpWriteToolName = 'propose_entity' | 'propose_relationship' | 'propose_note' | 'attach_source';
export type McpProposalKind = 'entity' | 'relationship' | 'note' | 'source';

export interface McpEntityPayload {
  entity_type: EntityType;
  name: string;
  aliases: string[];
  attributes: Record<string, string | number | boolean>;
  tags: string[];
  rationale?: string;
  source_url?: string;
}

export interface McpRelationshipPayload {
  source_entity_id: string;
  target_entity_id: string;
  relationship_type: string;
  directed: boolean;
  status: 'candidate';
  confidence: number | null;
  rationale?: string;
  source_id?: string;
  source_url?: string;
  valid_from?: string;
  valid_to?: string;
  tags: string[];
}

export interface McpNotePayload {
  title: string;
  content: string;
  entity_ids: string[];
  tags: string[];
}

export interface McpSourcePayload {
  title: string;
  url?: string;
  source_type: SourceType;
  content?: string;
  entity_id?: string;
  relationship_id?: string;
  tags: string[];
}

export type McpProposalPayload =
  | { kind: 'entity'; data: McpEntityPayload }
  | { kind: 'relationship'; data: McpRelationshipPayload }
  | { kind: 'note'; data: McpNotePayload }
  | { kind: 'source'; data: McpSourcePayload };

export interface McpProposal {
  id: string;
  projectId: string;
  kind: McpProposalKind;
  tool: McpWriteToolName;
  status: 'candidate';
  /** Always includes "mcp". */
  tags: string[];
  createdAt: string;
  summary: string;
  payload: McpProposalPayload;
}

export type McpAuditOutcome =
  | 'queued'
  | 'denied_disabled'
  | 'denied_locked'
  | 'denied_not_found'
  | 'invalid_args'
  | 'error';

export interface McpAuditEntry {
  id: string;
  at: string;
  tool: string;
  projectId?: string;
  proposalId?: string;
  outcome: McpAuditOutcome;
  summary: string;
}

function ensureMcpTags(tags: string[] | undefined): string[] {
  const cleaned = (tags ?? []).map((t) => t.trim()).filter(Boolean);
  return [...new Set(['mcp', ...cleaned])];
}

/**
 * Converts pending MCP proposals for a case into an ImportBatch ready for
 * planImport() and ImportReview.
 *
 * Existing entities referenced as relationship endpoints are added as
 * `existing_id` reference stubs so planImport() links to them (`link-existing`)
 * without creating duplicates or modifying existing entity files.
 */
export function proposalsToImportBatch(proposals: McpProposal[], project: ProjectData): ImportBatch {
  const ordered = [...proposals].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const existingEntities = new Map(project.entities.map((e) => [e.id, e]));
  const existingSources = new Set(project.sources.map((s) => s.id));
  const proposedEntityKeys = new Set<string>();
  const proposedSourceKeys = new Set<string>();

  const entities: ImportEntity[] = [];
  const relationships: ImportRelationship[] = [];
  const notes: ImportNote[] = [];
  const sources: ImportSource[] = [];
  const unmapped: UnmappedRecord[] = [];
  const warnings: string[] = [];

  for (const p of ordered) {
    if (p.payload.kind === 'entity') {
      const d = p.payload.data;
      proposedEntityKeys.add(p.id);
      entities.push({
        key: p.id,
        type: d.entity_type,
        name: d.name,
        aliases: d.aliases,
        attributes: { ...d.attributes },
        tags: ensureMcpTags(d.tags),
        note: d.rationale,
        source_url: d.source_url,
        observed_at: p.createdAt,
        raw: {
          proposal_id: p.id,
          tool: p.tool,
          status: p.status,
          tags: ensureMcpTags(d.tags),
          created_at: p.createdAt,
        },
      });
    } else if (p.payload.kind === 'source') {
      const d = p.payload.data;
      proposedSourceKeys.add(p.id);
      sources.push({
        key: p.id,
        title: d.title,
        url: d.url,
        source_type: d.source_type,
        content: d.content,
        entity_ref: d.entity_id,
        relationship_ref: d.relationship_id,
        tags: ensureMcpTags(d.tags),
        observed_at: p.createdAt,
        raw: {
          proposal_id: p.id,
          tool: p.tool,
          status: p.status,
          tags: ensureMcpTags(d.tags),
          created_at: p.createdAt,
        },
      });
    } else if (p.payload.kind === 'note') {
      const d = p.payload.data;
      notes.push({
        key: p.id,
        title: d.title,
        content: d.content,
        entity_refs: d.entity_ids,
        tags: ensureMcpTags(d.tags),
        observed_at: p.createdAt,
        raw: {
          proposal_id: p.id,
          tool: p.tool,
          status: p.status,
          tags: ensureMcpTags(d.tags),
          created_at: p.createdAt,
        },
      });
    }
  }

  const stubbedExisting = new Set<string>();
  const ensureEndpointKey = (id: string): string | null => {
    if (proposedEntityKeys.has(id)) return id;
    const existing = existingEntities.get(id);
    if (!existing) return null;
    if (!stubbedExisting.has(id)) {
      stubbedExisting.add(id);
      entities.push({
        key: id,
        existing_id: id,
        type: existing.type,
        name: existing.name,
        tags: ['mcp'],
      });
    }
    return id;
  };

  for (const p of ordered) {
    if (p.payload.kind !== 'relationship') continue;
    const d = p.payload.data;
    const srcKey = ensureEndpointKey(d.source_entity_id);
    const tgtKey = ensureEndpointKey(d.target_entity_id);
    if (!srcKey || !tgtKey) {
      const missing = !srcKey ? d.source_entity_id : d.target_entity_id;
      warnings.push(`Skipped relationship proposal "${d.relationship_type}" (${p.id}): endpoint "${missing}" is no longer in the case or queue.`);
      unmapped.push({
        reason: `missing endpoint "${missing}"`,
        raw: p,
      });
      continue;
    }

    const sourceIds: string[] = [];
    const sourceKeys: string[] = [];
    if (d.source_id) {
      if (existingSources.has(d.source_id)) sourceIds.push(d.source_id);
      else if (proposedSourceKeys.has(d.source_id)) sourceKeys.push(d.source_id);
    }
    // Also link any attach_source proposal targeting this relationship proposal id
    for (const s of sources) {
      if (s.relationship_ref === p.id && !sourceKeys.includes(s.key)) {
        sourceKeys.push(s.key);
      }
    }

    relationships.push({
      key: p.id,
      source: srcKey,
      target: tgtKey,
      type: d.relationship_type,
      directed: d.directed,
      status: 'candidate',
      confidence: d.confidence,
      valid_from: d.valid_from,
      valid_to: d.valid_to,
      source_ids: sourceIds.length ? sourceIds : undefined,
      source_keys: sourceKeys.length ? sourceKeys : undefined,
      tags: ensureMcpTags(d.tags),
      source_url: d.source_url,
      observed_at: p.createdAt,
      note: d.rationale,
      raw: {
        proposal_id: p.id,
        tool: p.tool,
        status: 'candidate',
        tags: ensureMcpTags(d.tags),
        created_at: p.createdAt,
      },
    });
  }

  return {
    format: 'mcp-proposals',
    tool: 'MCP AI proposals',
    fileName: `${proposals.length} queued AI proposal${proposals.length === 1 ? '' : 's'}`,
    defaultTags: ['mcp', 'imported'],
    entities,
    relationships,
    notes,
    sources,
    unmapped,
    warnings,
  };
}

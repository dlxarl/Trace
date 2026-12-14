/**
 * TRACE MCP tool definitions — read-only queries + review-gated proposal queue.
 *
 * Transport-agnostic: tools receive a ProjectSource (list/load + optional
 * ProposalSink) and query InvestigationIndex. Write tools are off by default
 * and NEVER modify case files directly: every proposal enters the per-case
 * proposal queue as a Candidate tagged "mcp" until the investigator reviews
 * and applies it in the app.
 */
import { ENTITY_TYPES, SOURCE_TYPES, parsePartialDate, type EntityType, type ProjectData, type ProjectSummary, type SourceType } from '@/types';
import { InvestigationIndex } from '@/core/investigation';
import { isValidId } from '@/core/ids';
import { LockedProjectError } from './proposalStore';
import type { McpAuditOutcome, McpProposal, McpWriteToolName } from '@/services/mcp/proposals';

export interface ProposalSink {
  isLocked(projectId: string): boolean | Promise<boolean>;
  listProposals(projectId: string): McpProposal[] | Promise<McpProposal[]>;
  addProposal(proposal: McpProposal): McpProposal | Promise<McpProposal>;
  recordAudit(entry: {
    tool: string;
    projectId?: string;
    proposalId?: string;
    outcome: McpAuditOutcome;
    summary: string;
  }): unknown | Promise<unknown>;
}

export interface ProjectSource {
  listProjects(): ProjectSummary[] | Promise<ProjectSummary[]>;
  loadProject(id: string): ProjectData | null | Promise<ProjectData | null>;
  isProjectLocked?(id: string): boolean | Promise<boolean>;
  proposals?: ProposalSink;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; destructiveHint: false; idempotentHint: boolean; openWorldHint: false };
}

export class ToolInputError extends Error {}

export const WRITE_DISABLED_MESSAGE =
  'TRACE MCP write access is turned off. Enable "Allow write" in the TRACE app: Tools → MCP server.';

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const QUEUE_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const VALID_ENTITY_TYPES = ENTITY_TYPES.map((t) => t.type);
const VALID_SOURCE_TYPES = SOURCE_TYPES.map((t) => t.type);

const idProp = (what: string) => ({ type: 'string', description: `${what} id`, pattern: '^[a-zA-Z0-9_\\-.]{1,128}$' });
const projectProp = idProp('Project (investigation)');

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'list_projects',
    title: 'List investigations',
    description: 'List the local TRACE projects (investigations) with entity/relationship/source/note counts. Start here to get project ids.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: RO,
  },
  {
    name: 'get_project_summary',
    title: 'Investigation summary',
    description: 'Summary and statistics of one investigation: counts, entity types, verification statuses, evidence classes (observed / hypothesis / disproven), unsourced links, connected components and the most connected entities.',
    inputSchema: { type: 'object', properties: { project_id: projectProp }, required: ['project_id'], additionalProperties: false },
    annotations: RO,
  },
  {
    name: 'search_entities',
    title: 'Search entities',
    description: 'Search entities in a project by name, alias, tag, attribute value or notes. Results are ranked and include each entity\'s degree (number of relationships).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectProp,
        query: { type: 'string', maxLength: 200, description: 'Case-insensitive text; empty string lists entities' },
        entity_type: { type: 'string', maxLength: 64, description: 'Optional filter, e.g. person, domain, email' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
      },
      required: ['project_id', 'query'],
      additionalProperties: false,
    },
    annotations: RO,
  },
  {
    name: 'get_entity',
    title: 'Entity details',
    description: 'Full details of one entity: attributes, aliases, tags, investigator notes, provenance (manual or imported) and a breakdown of its relationship types.',
    inputSchema: { type: 'object', properties: { project_id: projectProp, entity_id: idProp('Entity') }, required: ['project_id', 'entity_id'], additionalProperties: false },
    annotations: RO,
  },
  {
    name: 'get_entity_neighbors',
    title: 'Entity neighbourhood',
    description: 'The subgraph around an entity: neighbouring entities (with distance) and the relationships connecting them, up to depth 3. Rejected (disproven) links are excluded unless include_rejected is true.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectProp,
        entity_id: idProp('Entity'),
        depth: { type: 'integer', minimum: 1, maximum: 3, default: 1 },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 50, description: 'Max neighbour entities' },
        include_rejected: { type: 'boolean', default: false },
      },
      required: ['project_id', 'entity_id'],
      additionalProperties: false,
    },
    annotations: RO,
  },
  {
    name: 'get_relationship',
    title: 'Relationship details',
    description: 'One relationship: both endpoint entities, type, direction, verification status, evidence class, confidence, the investigator\'s explanation, provenance and its evidence sources.',
    inputSchema: { type: 'object', properties: { project_id: projectProp, relationship_id: idProp('Relationship') }, required: ['project_id', 'relationship_id'], additionalProperties: false },
    annotations: RO,
  },
  {
    name: 'get_evidence',
    title: 'Evidence and sources',
    description: 'Evidence trail. Give exactly one of relationship_id (sources backing that link), entity_id (all sources behind the entity\'s links, plus its unsourced links) or source_id (the source content and which links it supports).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectProp,
        relationship_id: idProp('Relationship'),
        entity_id: idProp('Entity'),
        source_id: idProp('Source'),
      },
      required: ['project_id'],
      additionalProperties: false,
    },
    annotations: RO,
  },
  {
    name: 'find_paths',
    title: 'Paths between entities',
    description: 'Shortest connection paths between two entities (relationships treated as undirected). Each path lists its entities, relationships and its weakest evidence class.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectProp,
        from_entity_id: idProp('Start entity'),
        to_entity_id: idProp('End entity'),
        max_depth: { type: 'integer', minimum: 1, maximum: 6, default: 4 },
        max_paths: { type: 'integer', minimum: 1, maximum: 20, default: 5 },
        include_rejected: { type: 'boolean', default: false },
      },
      required: ['project_id', 'from_entity_id', 'to_entity_id'],
      additionalProperties: false,
    },
    annotations: RO,
  },
];

export const WRITE_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'propose_entity',
    title: 'Propose entity (queued for review)',
    description:
      'Queue a proposed entity as a Candidate tagged "mcp" in the investigator\'s AI proposals queue. Does not modify the case until approved in TRACE.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectProp,
        entity_type: { type: 'string', enum: VALID_ENTITY_TYPES, description: 'Entity type (e.g. person, organization, domain, ip, email, account)' },
        name: { type: 'string', minLength: 1, maxLength: 300, description: 'Primary entity name or identifier' },
        aliases: { type: 'array', items: { type: 'string', maxLength: 200 }, maxItems: 30 },
        attributes: { type: 'object', description: 'Flat key/value attributes (strings, numbers or booleans)' },
        tags: { type: 'array', items: { type: 'string', maxLength: 64 }, maxItems: 20, description: 'Extra tags ("mcp" is always added)' },
        rationale: { type: 'string', maxLength: 4000, description: 'Why this entity is proposed and where it was observed' },
        source_url: { type: 'string', maxLength: 1000, description: 'Optional http(s) URL where the entity was observed' },
      },
      required: ['project_id', 'entity_type', 'name'],
      additionalProperties: false,
    },
    annotations: QUEUE_WRITE,
  },
  {
    name: 'propose_relationship',
    title: 'Propose relationship (queued for review)',
    description:
      'Queue a proposed relationship between two entities (existing entity ids or pending propose_entity proposal_ids) as a Candidate tagged "mcp". Does not modify the case until approved in TRACE.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectProp,
        source_entity_id: idProp('Source entity (or queued entity proposal)'),
        target_entity_id: idProp('Target entity (or queued entity proposal)'),
        relationship_type: { type: 'string', minLength: 1, maxLength: 100, description: 'Predicate such as owns, resolves_to, works_for, associated_with' },
        directed: { type: 'boolean', default: true },
        confidence: { type: 'integer', minimum: 0, maximum: 100, description: 'Estimated confidence 0-100 (optional)' },
        rationale: { type: 'string', maxLength: 4000, description: 'Explanation and reasoning for this link' },
        source_id: idProp('Existing source or queued attach_source proposal'),
        source_url: { type: 'string', maxLength: 1000, description: 'Optional http(s) URL supporting this link' },
        valid_from: { type: 'string', maxLength: 16, description: 'Optional start date (YYYY, YYYY-MM or YYYY-MM-DD)' },
        valid_to: { type: 'string', maxLength: 16, description: 'Optional end date (YYYY, YYYY-MM or YYYY-MM-DD)' },
        tags: { type: 'array', items: { type: 'string', maxLength: 64 }, maxItems: 20 },
      },
      required: ['project_id', 'source_entity_id', 'target_entity_id', 'relationship_type'],
      additionalProperties: false,
    },
    annotations: QUEUE_WRITE,
  },
  {
    name: 'propose_note',
    title: 'Propose note (queued for review)',
    description:
      'Queue an analyst note tagged "mcp" in the AI proposals queue, optionally referencing entities via [[wikilinks]]. Does not modify the case until approved in TRACE.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectProp,
        title: { type: 'string', minLength: 1, maxLength: 200 },
        content: { type: 'string', minLength: 1, maxLength: 20000, description: 'Markdown content of the proposed note' },
        entity_ids: { type: 'array', items: idProp('Referenced entity'), maxItems: 20 },
        tags: { type: 'array', items: { type: 'string', maxLength: 64 }, maxItems: 20 },
      },
      required: ['project_id', 'title', 'content'],
      additionalProperties: false,
    },
    annotations: QUEUE_WRITE,
  },
  {
    name: 'attach_source',
    title: 'Propose evidence source (queued for review)',
    description:
      'Queue an evidence source tagged "mcp" in the AI proposals queue, optionally attached to an entity or relationship. Does not modify the case until approved in TRACE.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectProp,
        title: { type: 'string', minLength: 1, maxLength: 300 },
        url: { type: 'string', maxLength: 2000, description: 'Optional http(s) URL of the source' },
        source_type: { type: 'string', enum: VALID_SOURCE_TYPES },
        content: { type: 'string', maxLength: 20000, description: 'Excerpt, summary or archival notes in Markdown' },
        entity_id: idProp('Related entity (or queued entity proposal)'),
        relationship_id: idProp('Supported relationship (or queued relationship proposal)'),
        tags: { type: 'array', items: { type: 'string', maxLength: 64 }, maxItems: 20 },
      },
      required: ['project_id', 'title'],
      additionalProperties: false,
    },
    annotations: QUEUE_WRITE,
  },
];

export const ALL_TOOL_DEFINITIONS: ToolDefinition[] = [...TOOL_DEFINITIONS, ...WRITE_TOOL_DEFINITIONS];
const WRITE_TOOL_SET = new Set<string>(WRITE_TOOL_DEFINITIONS.map((t) => t.name));

export function isWriteTool(name: string): name is McpWriteToolName {
  return WRITE_TOOL_SET.has(name);
}

// ── Argument validation ────────────────────────────────────────────────────

function obj(args: unknown): Record<string, unknown> {
  if (args == null) return {};
  if (typeof args !== 'object' || Array.isArray(args)) throw new ToolInputError('arguments must be an object');
  return args as Record<string, unknown>;
}
function reqId(a: Record<string, unknown>, key: string): string {
  const v = a[key];
  if (!isValidId(v)) throw new ToolInputError(`${key} is missing or not a valid id`);
  return v;
}
function optId(a: Record<string, unknown>, key: string): string | undefined {
  return a[key] === undefined ? undefined : reqId(a, key);
}
function optInt(a: Record<string, unknown>, key: string): number | undefined {
  const v = a[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v)) throw new ToolInputError(`${key} must be an integer`);
  return v;
}
function optBool(a: Record<string, unknown>, key: string): boolean | undefined {
  const v = a[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') throw new ToolInputError(`${key} must be a boolean`);
  return v;
}
function str(a: Record<string, unknown>, key: string, max: number, required: boolean): string | undefined {
  const v = a[key];
  if (v === undefined && !required) return undefined;
  if (typeof v !== 'string' || v.length > max) throw new ToolInputError(`${key} must be a string of at most ${max} characters`);
  return v;
}
function nonEmptyStr(a: Record<string, unknown>, key: string, max: number): string {
  const v = str(a, key, max, true);
  const trimmed = (v ?? '').trim();
  if (!trimmed) throw new ToolInputError(`${key} must not be empty`);
  return trimmed;
}
function optHttpUrl(a: Record<string, unknown>, key: string, max: number): string | undefined {
  const v = str(a, key, max, false);
  if (v === undefined) return undefined;
  const trimmed = v.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new ToolInputError(`${key} must use http or https`);
    }
    return trimmed;
  } catch (e) {
    if (e instanceof ToolInputError) throw e;
    throw new ToolInputError(`${key} must be a valid http(s) URL`);
  }
}
function optStrArray(a: Record<string, unknown>, key: string, maxItems: number, maxLen: number): string[] {
  const v = a[key];
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > maxItems) {
    throw new ToolInputError(`${key} must be an array of at most ${maxItems} strings`);
  }
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string' || item.length > maxLen) {
      throw new ToolInputError(`${key} items must be strings of at most ${maxLen} characters`);
    }
    const t = item.trim();
    if (t) out.push(t);
  }
  return out;
}
function optAttributes(a: Record<string, unknown>, key: string): Record<string, string | number | boolean> {
  const v = a[key];
  if (v === undefined) return {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    throw new ToolInputError(`${key} must be a flat object of scalar attributes`);
  }
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > 50) throw new ToolInputError(`${key} may have at most 50 entries`);
  const out: Record<string, string | number | boolean> = {};
  for (const [k, val] of entries) {
    const cleanKey = k.trim();
    if (!cleanKey || cleanKey.length > 80) throw new ToolInputError(`attribute key "${k}" is invalid`);
    if (typeof val === 'string') {
      if (val.length > 1000) throw new ToolInputError(`attribute "${cleanKey}" exceeds 1000 characters`);
      out[cleanKey] = val;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      out[cleanKey] = val;
    } else if (typeof val === 'boolean') {
      out[cleanKey] = val;
    } else {
      throw new ToolInputError(`attribute "${cleanKey}" must be a string, finite number or boolean`);
    }
  }
  return out;
}
function optPartialDate(a: Record<string, unknown>, key: string): string | undefined {
  const v = str(a, key, 16, false);
  if (v === undefined || !v.trim()) return undefined;
  const parsed = parsePartialDate(v.trim());
  if (!parsed) throw new ToolInputError(`${key} must use YYYY, YYYY-MM or YYYY-MM-DD`);
  return parsed.iso;
}
function rejectUnknown(a: Record<string, unknown>, allowed: string[]) {
  const extra = Object.keys(a).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ToolInputError(`unknown argument(s): ${extra.join(', ')}`);
}
function newProposalId(): string {
  return `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// ── Dispatcher ─────────────────────────────────────────────────────────────

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string };

async function checkLocked(source: ProjectSource, projectId: string): Promise<boolean> {
  if (await source.isProjectLocked?.(projectId)) return true;
  if (await source.proposals?.isLocked(projectId)) return true;
  return false;
}

async function handleWriteTool(
  source: ProjectSource,
  name: McpWriteToolName,
  def: ToolDefinition,
  rawArgs: unknown,
  allowWrite: boolean,
): Promise<ToolResult> {
  const rawProjectId =
    rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) && isValidId((rawArgs as Record<string, unknown>).project_id)
      ? String((rawArgs as Record<string, unknown>).project_id)
      : undefined;

  const audit = async (outcome: McpAuditOutcome, summary: string, projectId = rawProjectId, proposalId?: string) => {
    try {
      await source.proposals?.recordAudit({ tool: name, projectId, proposalId, outcome, summary });
    } catch {
      /* audit failure must never leak paths */
    }
  };

  if (!allowWrite) {
    await audit('denied_disabled', 'Rejected: "Allow write" is turned off');
    return { ok: false, error: WRITE_DISABLED_MESSAGE };
  }

  let a: Record<string, unknown>;
  let projectId: string;
  try {
    a = obj(rawArgs);
    rejectUnknown(a, Object.keys((def.inputSchema as any).properties || {}));
    projectId = reqId(a, 'project_id');
  } catch (err) {
    if (err instanceof ToolInputError) {
      await audit('invalid_args', `Invalid arguments: ${err.message}`);
      return { ok: false, error: `Invalid arguments: ${err.message}` };
    }
    await audit('error', 'Unexpected argument validation error');
    return { ok: false, error: 'Internal error while validating proposal' };
  }

  if (await checkLocked(source, projectId)) {
    await audit('denied_locked', `Rejected: case "${projectId}" is locked (encrypted)`, projectId);
    return { ok: false, error: `Project is locked (encrypted): ${projectId}` };
  }

  const data = await source.loadProject(projectId);
  if (!data) {
    await audit('denied_not_found', `Rejected: case "${projectId}" was not found`, projectId);
    return { ok: false, error: `Project not found: ${projectId}` };
  }

  if (!source.proposals) {
    await audit('error', 'Proposal store unavailable', projectId);
    return { ok: false, error: 'Proposal queue is not available for this workspace' };
  }

  try {
    const idx = new InvestigationIndex(data);
    const pending = await source.proposals.listProposals(projectId);
    const pendingEntities = new Set(pending.filter((p) => p.kind === 'entity').map((p) => p.id));
    const pendingRels = new Set(pending.filter((p) => p.kind === 'relationship').map((p) => p.id));
    const pendingSources = new Set(pending.filter((p) => p.kind === 'source').map((p) => p.id));
    const existingRels = new Set(data.relationships.map((r) => r.id));

    const hasEntity = (id: string) => idx.entities.has(id) || pendingEntities.has(id);
    const hasRel = (id: string) => existingRels.has(id) || pendingRels.has(id);
    const hasSource = (id: string) => idx.sources.has(id) || pendingSources.has(id);
    const entityLabel = (id: string) => {
      const existing = idx.entities.get(id);
      if (existing) return existing.name;
      const queued = pending.find((p) => p.id === id && p.payload.kind === 'entity');
      return queued && queued.payload.kind === 'entity' ? queued.payload.data.name : id;
    };

    const now = new Date().toISOString();
    const id = newProposalId();
    const tags = [...new Set(['mcp', ...optStrArray(a, 'tags', 20, 64)])];
    let proposal: McpProposal;

    switch (name) {
      case 'propose_entity': {
        const entityType = nonEmptyStr(a, 'entity_type', 64) as EntityType;
        if (!VALID_ENTITY_TYPES.includes(entityType)) {
          throw new ToolInputError(`entity_type must be one of: ${VALID_ENTITY_TYPES.join(', ')}`);
        }
        const entName = nonEmptyStr(a, 'name', 300);
        const aliases = optStrArray(a, 'aliases', 30, 200);
        const attributes = optAttributes(a, 'attributes');
        const rationale = str(a, 'rationale', 4000, false)?.trim() || undefined;
        const sourceUrl = optHttpUrl(a, 'source_url', 1000);
        proposal = {
          id,
          projectId,
          kind: 'entity',
          tool: name,
          status: 'candidate',
          tags,
          createdAt: now,
          summary: `${entityType}: ${entName}`,
          payload: {
            kind: 'entity',
            data: {
              entity_type: entityType,
              name: entName,
              aliases,
              attributes,
              tags,
              rationale,
              source_url: sourceUrl,
            },
          },
        };
        break;
      }
      case 'propose_relationship': {
        const sourceEntityId = reqId(a, 'source_entity_id');
        const targetEntityId = reqId(a, 'target_entity_id');
        if (sourceEntityId === targetEntityId) {
          throw new ToolInputError('source_entity_id and target_entity_id must be different');
        }
        if (!hasEntity(sourceEntityId)) throw new ToolInputError(`Entity not found: ${sourceEntityId}`);
        if (!hasEntity(targetEntityId)) throw new ToolInputError(`Entity not found: ${targetEntityId}`);
        const relType = nonEmptyStr(a, 'relationship_type', 100);
        const directed = optBool(a, 'directed') ?? true;
        const confidence = optInt(a, 'confidence') ?? null;
        if (confidence !== null && (confidence < 0 || confidence > 100)) {
          throw new ToolInputError('confidence must be between 0 and 100');
        }
        const sourceId = optId(a, 'source_id');
        if (sourceId && !hasSource(sourceId)) {
          throw new ToolInputError(`Source not found: ${sourceId}`);
        }
        const rationale = str(a, 'rationale', 4000, false)?.trim() || undefined;
        const sourceUrl = optHttpUrl(a, 'source_url', 1000);
        const validFrom = optPartialDate(a, 'valid_from');
        const validTo = optPartialDate(a, 'valid_to');

        proposal = {
          id,
          projectId,
          kind: 'relationship',
          tool: name,
          status: 'candidate',
          tags,
          createdAt: now,
          summary: `${entityLabel(sourceEntityId)} → ${relType} → ${entityLabel(targetEntityId)}`,
          payload: {
            kind: 'relationship',
            data: {
              source_entity_id: sourceEntityId,
              target_entity_id: targetEntityId,
              relationship_type: relType,
              directed,
              status: 'candidate',
              confidence,
              rationale,
              source_id: sourceId,
              source_url: sourceUrl,
              valid_from: validFrom,
              valid_to: validTo,
              tags,
            },
          },
        };
        break;
      }
      case 'propose_note': {
        const title = nonEmptyStr(a, 'title', 200);
        const content = nonEmptyStr(a, 'content', 20000);
        const entityIds = optStrArray(a, 'entity_ids', 20, 128);
        for (const eid of entityIds) {
          if (!isValidId(eid)) throw new ToolInputError(`entity_ids contains invalid id: ${eid}`);
          if (!hasEntity(eid)) throw new ToolInputError(`Entity not found: ${eid}`);
        }
        proposal = {
          id,
          projectId,
          kind: 'note',
          tool: name,
          status: 'candidate',
          tags,
          createdAt: now,
          summary: `Note: ${title}`,
          payload: {
            kind: 'note',
            data: {
              title,
              content,
              entity_ids: [...new Set(entityIds)],
              tags,
            },
          },
        };
        break;
      }
      case 'attach_source': {
        const title = nonEmptyStr(a, 'title', 300);
        const url = optHttpUrl(a, 'url', 2000);
        const rawSourceType = str(a, 'source_type', 64, false)?.trim();
        const sourceType: SourceType = rawSourceType
          ? (VALID_SOURCE_TYPES.includes(rawSourceType as SourceType)
              ? (rawSourceType as SourceType)
              : (() => {
                  throw new ToolInputError(`source_type must be one of: ${VALID_SOURCE_TYPES.join(', ')}`);
                })())
          : url
            ? 'webpage'
            : 'other';
        const content = str(a, 'content', 20000, false)?.trim() || undefined;
        const entityId = optId(a, 'entity_id');
        if (entityId && !hasEntity(entityId)) throw new ToolInputError(`Entity not found: ${entityId}`);
        const relationshipId = optId(a, 'relationship_id');
        if (relationshipId && !hasRel(relationshipId)) {
          throw new ToolInputError(`Relationship not found: ${relationshipId}`);
        }

        proposal = {
          id,
          projectId,
          kind: 'source',
          tool: name,
          status: 'candidate',
          tags,
          createdAt: now,
          summary: `Source: ${title}`,
          payload: {
            kind: 'source',
            data: {
              title,
              url,
              source_type: sourceType,
              content,
              entity_id: entityId,
              relationship_id: relationshipId,
              tags,
            },
          },
        };
        break;
      }
    }

    const saved = await source.proposals.addProposal(proposal);
    await audit('queued', saved.summary, projectId, saved.id);
    return {
      ok: true,
      data: {
        queued: true,
        proposal_id: saved.id,
        project_id: projectId,
        kind: saved.kind,
        status: saved.status,
        tags: saved.tags,
        review_required: true,
        summary: saved.summary,
        message: 'Queued in AI proposals as Candidate (#mcp). Case files remain unchanged until approved by the investigator.',
      },
    };
  } catch (err) {
    if (err instanceof ToolInputError) {
      await audit('invalid_args', `Invalid arguments: ${err.message}`, projectId);
      return { ok: false, error: `Invalid arguments: ${err.message}` };
    }
    if (err instanceof LockedProjectError) {
      await audit('denied_locked', `Rejected: case "${projectId}" is locked (encrypted)`, projectId);
      return { ok: false, error: `Project is locked (encrypted): ${projectId}` };
    }
    await audit('error', 'Failed to queue proposal', projectId);
    return { ok: false, error: 'Internal error while queueing proposal' };
  }
}

export async function callTool(
  source: ProjectSource,
  name: string,
  rawArgs: unknown,
  opts: { allowWrite?: boolean } = {},
): Promise<ToolResult> {
  if (isWriteTool(name)) {
    const writeDef = WRITE_TOOL_DEFINITIONS.find((t) => t.name === name)!;
    return handleWriteTool(source, name, writeDef, rawArgs, opts.allowWrite === true);
  }

  const def = TOOL_DEFINITIONS.find((t) => t.name === name);
  if (!def) return { ok: false, error: `Unknown tool: ${String(name).slice(0, 64)}` };
  try {
    const a = obj(rawArgs);
    rejectUnknown(a, Object.keys((def.inputSchema as any).properties || {}));

    if (name === 'list_projects') {
      const projects = await source.listProjects();
      return {
        ok: true,
        data: {
          projects: projects.map((p) => ({
            id: p.id,
            name: p.name,
            entities: p.entityCount,
            relationships: p.relationshipCount,
            sources: p.sourceCount,
            notes: p.noteCount,
            updated_at: p.updated_at,
          })),
        },
      };
    }

    const projectId = reqId(a, 'project_id');
    if (await checkLocked(source, projectId)) {
      return { ok: false, error: `Project is locked (encrypted): ${projectId}` };
    }
    const data = await source.loadProject(projectId);
    if (!data) return { ok: false, error: `Project not found: ${projectId}` };
    const idx = new InvestigationIndex(data);
    const notFound = (what: string, id: string): ToolResult => ({ ok: false, error: `${what} not found: ${id}` });

    switch (name) {
      case 'get_project_summary':
        return { ok: true, data: idx.summary() };
      case 'search_entities': {
        const query = str(a, 'query', 200, true)!;
        const type = str(a, 'entity_type', 64, false);
        return { ok: true, data: idx.searchEntities(query, { type, limit: optInt(a, 'limit') }) };
      }
      case 'get_entity': {
        const id = reqId(a, 'entity_id');
        const r = idx.entityDetails(id);
        return r ? { ok: true, data: r } : notFound('Entity', id);
      }
      case 'get_entity_neighbors': {
        const id = reqId(a, 'entity_id');
        const r = idx.neighbors(id, { depth: optInt(a, 'depth'), limit: optInt(a, 'limit'), includeRejected: optBool(a, 'include_rejected') });
        return r ? { ok: true, data: r } : notFound('Entity', id);
      }
      case 'get_relationship': {
        const id = reqId(a, 'relationship_id');
        const r = idx.relationshipDetails(id);
        return r ? { ok: true, data: r } : notFound('Relationship', id);
      }
      case 'get_evidence': {
        const relationshipId = optId(a, 'relationship_id');
        const entityId = optId(a, 'entity_id');
        const sourceId = optId(a, 'source_id');
        const given = [relationshipId, entityId, sourceId].filter(Boolean).length;
        if (given !== 1) throw new ToolInputError('provide exactly one of relationship_id, entity_id, source_id');
        const r = idx.evidence({ relationshipId, entityId, sourceId });
        return r ? { ok: true, data: r } : notFound(relationshipId ? 'Relationship' : entityId ? 'Entity' : 'Source', (relationshipId || entityId || sourceId)!);
      }
      case 'find_paths': {
        const from = reqId(a, 'from_entity_id');
        const to = reqId(a, 'to_entity_id');
        const r = idx.findPaths(from, to, { maxDepth: optInt(a, 'max_depth'), maxPaths: optInt(a, 'max_paths'), includeRejected: optBool(a, 'include_rejected') });
        return r ? { ok: true, data: r } : notFound('Entity', idx.entities.has(from) ? to : from);
      }
    }
    return { ok: false, error: `Unhandled tool: ${name}` };
  } catch (err) {
    if (err instanceof ToolInputError) return { ok: false, error: `Invalid arguments: ${err.message}` };
    // Never leak stack traces or filesystem paths to the client.
    return { ok: false, error: 'Internal error while reading the investigation' };
  }
}

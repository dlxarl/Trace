/**
 * Review & commit stage of an import (and MCP AI proposal queue).
 *
 * planImport()  compares a batch with the open investigation and marks each
 *               imported entity as new or as a probable duplicate of an
 *               existing entity (same type + same normalised name/alias, or explicit existing_id).
 * buildImportRecords()  turns the user-approved plan into TRACE records.
 *
 * Existing records are never modified: a duplicate is only *referenced* by
 * imported relationships. Every created record carries `trace_import`
 * provenance in its frontmatter and the batch's default tags ("imported", plus
 * "mcp" for AI proposals), so external data stays distinguishable from manual
 * work and keeps its original raw input.
 */
import type { Entity, Note, ProjectData, Relationship, Source } from '@/types';
import type { ImportBatch, ImportEntity, ImportNote, ImportRelationship, ImportSource } from './types';

export type EntityDecision = 'create' | 'link-existing' | 'skip';

export interface PlannedEntity {
  item: ImportEntity;
  /** Existing entity this one probably duplicates (or explicitly references). */
  duplicateOf?: { id: string; name: string; matchedOn: 'name' | 'alias' | 'attribute' };
  decision: EntityDecision;
}

export interface PlannedRelationship {
  item: ImportRelationship;
  /** Same endpoints + type already exist in the project. */
  duplicateOf?: string;
  decision: 'create' | 'skip';
  /** Set when the user explicitly unchecked this relationship in review. */
  userSkipped?: boolean;
}

export interface PlannedNote {
  item: ImportNote;
  decision: 'create' | 'skip';
}

export interface PlannedSource {
  item: ImportSource;
  decision: 'create' | 'skip';
}

export interface ImportPlan {
  batch: ImportBatch;
  entities: PlannedEntity[];
  relationships: PlannedRelationship[];
  notes?: PlannedNote[];
  sources?: PlannedSource[];
}

/** Normalisation used for duplicate detection only (never written back). */
export function normaliseName(type: string, name: string): string {
  let n = name.trim().toLowerCase();
  if (type === 'domain') n = n.replace(/^www\./, '').replace(/\.$/, '');
  if (type === 'website') n = n.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
  if (type === 'phone') n = n.replace(/[^\d+]/g, '');
  if (type === 'account') n = n.replace(/^@/, '');
  return n.replace(/\s+/g, ' ');
}

export function planImport(batch: ImportBatch, project: ProjectData): ImportPlan {
  const byId = new Map<string, Entity>();
  const byName = new Map<string, Entity>();
  const byAlias = new Map<string, Entity>();
  const byAttr = new Map<string, Entity>();
  for (const e of project.entities) {
    byId.set(e.id, e);
    byName.set(`${e.type}|${normaliseName(e.type, e.name)}`, e);
    (e.aliases || []).forEach((a) => byAlias.set(`${e.type}|${normaliseName(e.type, a)}`, e));
    // Common identifier attributes (e.g. a person's email / phone stored as attribute).
    Object.values(e.attributes || {}).forEach((v) => {
      if (typeof v === 'string' && v.length >= 4) byAttr.set(v.trim().toLowerCase(), e);
    });
  }

  const entities: PlannedEntity[] = batch.entities.map((item) => {
    if (item.existing_id) {
      const idHit = byId.get(item.existing_id);
      if (idHit) return { item, duplicateOf: { id: idHit.id, name: idHit.name, matchedOn: 'name' }, decision: 'link-existing' };
    }
    const k = `${item.type}|${normaliseName(item.type, item.name)}`;
    const nameHit = byName.get(k);
    if (nameHit) return { item, duplicateOf: { id: nameHit.id, name: nameHit.name, matchedOn: 'name' }, decision: 'link-existing' };
    const aliasHit = byAlias.get(k);
    if (aliasHit) return { item, duplicateOf: { id: aliasHit.id, name: aliasHit.name, matchedOn: 'alias' }, decision: 'link-existing' };
    const attrHit = byAttr.get(item.name.trim().toLowerCase());
    // Attribute matches across types are only a hint: default to create, user decides.
    if (attrHit) return { item, duplicateOf: { id: attrHit.id, name: attrHit.name, matchedOn: 'attribute' }, decision: 'create' };
    return { item, decision: 'create' };
  });

  const notes: PlannedNote[] = (batch.notes ?? []).map((item) => ({ item, decision: 'create' }));
  const sources: PlannedSource[] = (batch.sources ?? []).map((item) => ({ item, decision: 'create' }));

  return {
    batch,
    entities,
    relationships: planRelationships(batch, entities, project),
    notes,
    sources,
  };
}

/** Links that already exist between the chosen endpoints are skipped. Depends on the entity decisions, so it runs after each change. */
export function planRelationships(
  batch: ImportBatch,
  entities: PlannedEntity[],
  project: ProjectData,
  prev?: PlannedRelationship[],
): PlannedRelationship[] {
  const existingIdFor = new Map<string, string>();
  entities.forEach((p) => p.decision === 'link-existing' && p.duplicateOf && existingIdFor.set(p.item.key, p.duplicateOf.id));
  const relKeys = new Set(project.relationships.map((r) => `${r.source_entity}>${r.target_entity}|${r.type}`));

  return batch.relationships.map((item, idx) => {
    const wasUserSkipped = prev?.[idx]?.userSkipped === true;
    const s = existingIdFor.get(item.source);
    const t = existingIdFor.get(item.target);
    if (s && t && relKeys.has(`${s}>${t}|${item.type}`)) {
      return { item, duplicateOf: `${s}>${t}`, decision: 'skip', userSkipped: wasUserSkipped || undefined };
    }
    if (wasUserSkipped) {
      return { item, decision: 'skip', userSkipped: true };
    }
    return { item, decision: 'create' };
  });
}

export interface ImportRecords {
  batchId: string;
  source: Source;
  entities: Entity[];
  relationships: Relationship[];
  notes: Note[];
  attachedSources: Source[];
  /** Batch item keys that were accepted/applied (used to dequeue applied AI proposals). */
  appliedKeys: string[];
  /** Relationships dropped because an endpoint was skipped. */
  droppedRelationships: number;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item';
}

export function buildImportRecords(
  plan: ImportPlan,
  opts: { now?: Date; existingIds?: Set<string>; randomSuffix?: () => string; project?: ProjectData } = {},
): ImportRecords {
  const now = (opts.now ?? new Date()).toISOString();
  const rnd = opts.randomSuffix ?? (() => Math.random().toString(36).slice(2, 6));
  const batchId = `imp-${Date.parse(now).toString(36)}-${rnd()}`;
  const taken = new Set(opts.existingIds ?? []);
  if (opts.project) {
    opts.project.entities.forEach((e) => taken.add(e.id));
    opts.project.relationships.forEach((r) => taken.add(r.id));
    opts.project.sources.forEach((s) => taken.add(s.id));
    opts.project.notes.forEach((n) => taken.add(n.id));
  }
  const uniqueId = (base: string) => {
    let id = base;
    while (taken.has(id)) id = `${base}-${rnd()}`;
    taken.add(id);
    return id;
  };
  const { batch } = plan;
  const defaultTags = batch.defaultTags ?? ['imported'];
  // JSON round-trip drops undefined values (YAML frontmatter cannot hold them).
  const clean = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const provenance = (extra: { source_url?: string; observed_at?: string; raw?: unknown; tags?: string[] }) =>
    clean({
      ...(extra.tags?.length ? { tags: extra.tags } : {}),
      trace_import: {
        batch_id: batchId,
        tool: batch.tool,
        format: batch.format,
        file: batch.fileName,
        imported_at: now,
        source_url: extra.source_url,
        observed_at: extra.observed_at,
        raw: extra.raw,
      },
    });

  const plannedNotes = plan.notes ?? [];
  const plannedSources = plan.sources ?? [];

  const counts = {
    created: plan.entities.filter((p) => p.decision === 'create').length,
    linked: plan.entities.filter((p) => p.decision === 'link-existing').length,
    skipped: plan.entities.filter((p) => p.decision === 'skip').length,
    notes: plannedNotes.filter((n) => n.decision === 'create').length,
    sources: plannedSources.filter((s) => s.decision === 'create').length,
  };

  const appliedKeys: string[] = [];

  // The import itself becomes an evidence Source: it records which tool/file the
  // data came from and keeps the records that could not be mapped.
  const source: Source = {
    id: uniqueId(`src-${batchId}`),
    type: 'source',
    title: `Import: ${batch.fileName || batch.format} (${batch.tool})`,
    accessed_at: now,
    source_type: 'other',
    markdownBody: [
      `# Imported data`,
      ``,
      `- Tool: ${batch.tool}`,
      `- Format: ${batch.format}`,
      batch.fileName ? `- File: ${batch.fileName}` : '',
      `- Imported at: ${now}`,
      `- Entities: ${counts.created} created, ${counts.linked} linked to existing, ${counts.skipped} skipped`,
      counts.notes > 0 ? `- Notes: ${counts.notes} created` : '',
      counts.sources > 0 ? `- Attached sources: ${counts.sources} created` : '',
      batch.warnings.length ? `\n## Warnings\n\n${batch.warnings.map((w) => `- ${w}`).join('\n')}` : '',
      batch.unmapped.length ? `\n## Unmapped records (${batch.unmapped.length})\n\nKept verbatim in this source's frontmatter (\`trace_import.unmapped\`).` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    extraFrontmatter: clean({
      ...(defaultTags.includes('mcp') ? { tags: [...new Set(defaultTags)] } : {}),
      trace_import: {
        batch_id: batchId,
        tool: batch.tool,
        format: batch.format,
        file: batch.fileName,
        imported_at: now,
        unmapped: batch.unmapped.length ? batch.unmapped : undefined,
      },
    }),
  };

  const idFor = new Map<string, string>();
  const entityNameFor = new Map<string, string>();
  if (opts.project) {
    for (const e of opts.project.entities) {
      entityNameFor.set(e.id, e.name);
    }
  }

  const entities: Entity[] = [];
  for (const p of plan.entities) {
    if (p.decision === 'skip') continue;
    if (!p.item.existing_id) appliedKeys.push(p.item.key);
    if (p.decision === 'link-existing' && p.duplicateOf) {
      idFor.set(p.item.key, p.duplicateOf.id);
      entityNameFor.set(p.item.key, p.duplicateOf.name);
      entityNameFor.set(p.duplicateOf.id, p.duplicateOf.name);
      continue;
    }
    const it = p.item;
    const id = uniqueId(`${it.type}-${slug(it.name)}`);
    idFor.set(it.key, id);
    entityNameFor.set(it.key, it.name);
    entityNameFor.set(id, it.name);
    entities.push({
      id,
      type: it.type,
      name: it.name,
      aliases: it.aliases ?? [],
      created_at: now,
      updated_at: now,
      attributes: { ...(it.attributes ?? {}) } as Record<string, any>,
      tags: [...new Set([...(it.tags ?? []), ...defaultTags])],
      markdownBody: [
        `# ${it.name}`,
        it.note ? `\n${it.note}` : '',
        `\nImported from ${batch.tool}${it.source_url ? ` — ${it.source_url}` : ''}.`,
      ]
        .filter(Boolean)
        .join('\n'),
      extraFrontmatter: provenance({ source_url: it.source_url, observed_at: it.observed_at, raw: it.raw }),
    });
  }

  const sourceIdFor = new Map<string, string>();
  const attachedSources: Source[] = [];
  for (const p of plannedSources) {
    if (p.decision === 'skip') continue;
    const it = p.item;
    appliedKeys.push(it.key);
    const id = uniqueId(`src-${slug(it.title)}-${rnd()}`);
    sourceIdFor.set(it.key, id);
    const refEntityName = it.entity_ref ? entityNameFor.get(it.entity_ref) : undefined;
    const bodyParts = [`# ${it.title}`];
    if (it.content?.trim()) bodyParts.push('', it.content.trim());
    if (refEntityName && !(it.content ?? '').includes(`[[${refEntityName}]]`)) {
      bodyParts.push('', `Referenced entity: [[${refEntityName}]]`);
    }
    if (it.relationship_ref) {
      bodyParts.push('', `Supporting reference: \`${it.relationship_ref}\``);
    }
    attachedSources.push({
      id,
      type: 'source',
      title: it.title,
      url: it.url,
      accessed_at: it.observed_at || now,
      source_type: it.source_type ?? (it.url ? 'webpage' : 'other'),
      markdownBody: bodyParts.join('\n'),
      extraFrontmatter: provenance({
        source_url: it.url,
        observed_at: it.observed_at,
        raw: it.raw,
        tags: [...new Set([...(it.tags ?? []), ...defaultTags])],
      }),
    });
  }

  let dropped = 0;
  const relationships: Relationship[] = [];
  for (const p of plan.relationships) {
    if (p.decision === 'skip') {
      if (p.duplicateOf && !p.userSkipped) appliedKeys.push(p.item.key);
      continue;
    }
    const s = idFor.get(p.item.source);
    const t = idFor.get(p.item.target);
    if (!s || !t || s === t) {
      dropped++;
      continue;
    }
    const it = p.item;
    appliedKeys.push(it.key);
    const citedSources = [
      source.id,
      ...(it.source_ids ?? []),
      ...(it.source_keys ?? []).map((k) => sourceIdFor.get(k)).filter((v): v is string => Boolean(v)),
    ];
    const relTags = it.tags?.length ? [...new Set([...it.tags, ...defaultTags])] : defaultTags.includes('mcp') ? [...new Set(defaultTags)] : undefined;
    relationships.push({
      id: uniqueId(`rel-${slug(it.type)}-${rnd()}`),
      type: it.type,
      source_entity: s,
      target_entity: t,
      directed: it.directed !== false,
      status: it.status ?? 'candidate',
      confidence: it.confidence ?? null,
      evidence: [...new Set(citedSources)],
      valid_from: it.valid_from,
      valid_to: it.valid_to,
      created_at: now,
      markdownBody: `# Relationship: ${it.type}\n\n${it.note ? `${it.note}\n\n` : ''}Imported from ${batch.tool}. Review before treating as verified.`,
      extraFrontmatter: provenance({
        source_url: it.source_url,
        observed_at: it.observed_at,
        raw: it.raw,
        tags: relTags,
      }),
    });
  }

  const notes: Note[] = [];
  for (const p of plannedNotes) {
    if (p.decision === 'skip') continue;
    const it = p.item;
    appliedKeys.push(it.key);
    const id = uniqueId(`note-${slug(it.title)}-${rnd()}`);
    const trimmed = it.content.trim();
    const baseBody = trimmed.startsWith('#') ? trimmed : `# ${it.title}\n\n${trimmed}`;
    const missingLinks = (it.entity_refs ?? [])
      .map((ref) => entityNameFor.get(ref))
      .filter((name): name is string => Boolean(name) && !baseBody.includes(`[[${name}]]`));
    const fullBody = missingLinks.length
      ? `${baseBody}\n\nRelated entities: ${[...new Set(missingLinks)].map((n) => `[[${n}]]`).join(', ')}`
      : baseBody;
    notes.push({
      id,
      type: 'note',
      title: it.title,
      tags: [...new Set([...(it.tags ?? []), ...defaultTags])],
      created_at: now,
      updated_at: now,
      markdownBody: fullBody,
      extraFrontmatter: provenance({ observed_at: it.observed_at, raw: it.raw }),
    });
  }

  return {
    batchId,
    source,
    entities,
    relationships,
    notes,
    attachedSources,
    appliedKeys,
    droppedRelationships: dropped,
  };
}

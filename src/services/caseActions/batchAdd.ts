/**
 * Plans adding discovered entities and relationships (transforms, tools) to a
 * case. Pure: returns the records to save; the caller persists them.
 *
 * - An entity whose name matches an existing one (case-insensitive) is not
 *   added again; relationships that name it connect to the existing entity.
 * - Relationships refer to entities by id, by a temporary id given in the
 *   batch, or by name. Self-links and duplicates (same ends and type; either
 *   direction for undirected links) are skipped.
 */
import { Entity, EntityType, ProjectData, Relationship, RelationshipStatus } from '@/types';

export type Position = { x: number; y: number };

export interface BatchEntityInput {
  id?: string;
  name: string;
  type: EntityType;
  attributes?: Record<string, any>;
  tags?: string[];
  position?: Position;
}

export interface BatchRelationshipInput {
  source_entity: string;
  target_entity: string;
  type: string;
  status?: RelationshipStatus;
  confidence?: number;
  evidence?: string[];
}

export interface BatchAddPlan {
  entities: Entity[];
  relationships: Relationship[];
  /** Positions of the new entities (plus any given explicitly). */
  positions: Record<string, Position>;
}

const randomId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export function planBatchAdd(
  projectData: Pick<ProjectData, 'entities' | 'relationships'>,
  newEntities: BatchEntityInput[],
  newRels: BatchRelationshipInput[],
  newPositions?: Record<string, Position>,
  now: Date = new Date(),
): BatchAddPlan {
  const entityNameToId = new Map<string, string>();
  projectData.entities.forEach((e) => {
    entityNameToId.set(e.name.toLowerCase().trim(), e.id);
    entityNameToId.set(e.id, e.id);
  });

  const entities: Entity[] = [];
  const positions: Record<string, Position> = {};
  const iso = now.toISOString();

  for (const item of newEntities) {
    const normalizedName = item.name.toLowerCase().trim();
    const existingId = entityNameToId.get(normalizedName);
    if (existingId) {
      // Map the temporary id to the existing entity so relationships connect to it
      if (item.id) entityNameToId.set(item.id, existingId);
      continue;
    }

    const entityId = item.id || randomId('ent');
    entityNameToId.set(normalizedName, entityId);
    if (item.id) entityNameToId.set(item.id, entityId);

    entities.push({
      id: entityId,
      name: item.name,
      type: item.type,
      aliases: [],
      tags: item.tags || [item.type],
      attributes: item.attributes || {},
      created_at: iso,
      updated_at: iso,
      markdownBody: `### Discovered Entity: ${item.name}\n\n- **Type:** ${item.type}\n- **Discovered:** ${now.toLocaleString()}\n`,
    });
    if (item.position) positions[entityId] = item.position;
  }

  if (newPositions) Object.assign(positions, newPositions);

  const relationships: Relationship[] = [];
  for (const relItem of newRels) {
    const srcId = entityNameToId.get(relItem.source_entity.toLowerCase().trim()) || relItem.source_entity;
    const tgtId = entityNameToId.get(relItem.target_entity.toLowerCase().trim()) || relItem.target_entity;
    if (!srcId || !tgtId || srcId === tgtId) continue;

    const exists = [...projectData.relationships, ...relationships].some(
      (r) =>
        ((r.source_entity === srcId && r.target_entity === tgtId) ||
          (!r.directed && r.source_entity === tgtId && r.target_entity === srcId)) &&
        r.type === relItem.type,
    );
    if (exists) continue;

    relationships.push({
      id: randomId('rel'),
      type: relItem.type,
      source_entity: srcId,
      target_entity: tgtId,
      directed: true,
      status: relItem.status || 'unverified',
      confidence: relItem.confidence ?? 0.85,
      evidence: relItem.evidence || ['OSINT Transform Discovery'],
      created_at: iso,
      markdownBody: `### Discovered Relationship\n\n- **Type:** ${relItem.type}\n- **Evidence:** ${(relItem.evidence || []).join(', ')}\n`,
    });
  }

  return { entities, relationships, positions };
}

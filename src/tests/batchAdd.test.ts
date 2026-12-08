import { describe, it, expect } from 'vitest';
import { planBatchAdd } from '@/services/caseActions/batchAdd';
import type { Entity, Relationship } from '@/types';

const entity = (id: string, name: string): Entity => ({
  id,
  name,
  type: 'person',
  aliases: [],
  tags: [],
  attributes: {},
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  markdownBody: '',
});

const rel = (id: string, s: string, t: string, type: string, directed = true): Relationship => ({
  id,
  type,
  source_entity: s,
  target_entity: t,
  directed,
  status: 'confirmed',
  evidence: [],
  created_at: '2026-01-01T00:00:00.000Z',
  markdownBody: '',
});

const now = new Date('2026-12-08T10:00:00.000Z');

describe('planBatchAdd', () => {
  it('adds new entities and links them by temporary id or by name', () => {
    const plan = planBatchAdd(
      { entities: [entity('p1', 'Alice')], relationships: [] },
      [
        { id: 'tmp-1', name: 'example.com', type: 'domain', position: { x: 10, y: 20 } },
        { name: 'bob@example.com', type: 'email' },
      ],
      [
        { source_entity: 'p1', target_entity: 'tmp-1', type: 'owns' },
        { source_entity: 'alice', target_entity: 'bob@example.com', type: 'knows', status: 'candidate' },
      ],
      undefined,
      now,
    );
    expect(plan.entities.map((e) => e.name)).toEqual(['example.com', 'bob@example.com']);
    expect(plan.entities[0].id).toBe('tmp-1');
    expect(plan.entities[0].created_at).toBe(now.toISOString());
    expect(plan.positions).toEqual({ 'tmp-1': { x: 10, y: 20 } });
    const bob = plan.entities[1].id;
    expect(plan.relationships.map((r) => [r.source_entity, r.target_entity, r.type, r.status])).toEqual([
      ['p1', 'tmp-1', 'owns', 'unverified'],
      ['p1', bob, 'knows', 'candidate'],
    ]);
  });

  it('reuses an existing entity with the same name instead of duplicating it', () => {
    const plan = planBatchAdd(
      { entities: [entity('p1', 'Alice'), entity('p2', 'Bob')], relationships: [] },
      [{ id: 'tmp-a', name: '  ALICE ', type: 'person' }],
      [{ source_entity: 'p2', target_entity: 'tmp-a', type: 'knows' }],
      undefined,
      now,
    );
    expect(plan.entities).toEqual([]);
    expect(plan.relationships[0].target_entity).toBe('p1');
  });

  it('skips self-links and duplicates, including undirected ones in reverse', () => {
    const plan = planBatchAdd(
      {
        entities: [entity('p1', 'Alice'), entity('p2', 'Bob')],
        relationships: [rel('r1', 'p1', 'p2', 'knows'), rel('r2', 'p1', 'p2', 'met', false)],
      },
      [],
      [
        { source_entity: 'p1', target_entity: 'p1', type: 'knows' },
        { source_entity: 'p1', target_entity: 'p2', type: 'knows' },
        { source_entity: 'p2', target_entity: 'p1', type: 'met' },
        { source_entity: 'p2', target_entity: 'p1', type: 'knows' },
        { source_entity: 'p2', target_entity: 'p1', type: 'knows' },
      ],
      undefined,
      now,
    );
    expect(plan.relationships.map((r) => [r.source_entity, r.target_entity, r.type])).toEqual([['p2', 'p1', 'knows']]);
  });

  it('merges explicitly given positions over the entities own', () => {
    const plan = planBatchAdd(
      { entities: [], relationships: [] },
      [{ id: 'tmp-1', name: 'x', type: 'domain', position: { x: 1, y: 1 } }],
      [],
      { 'tmp-1': { x: 5, y: 5 }, other: { x: 2, y: 2 } },
      now,
    );
    expect(plan.positions).toEqual({ 'tmp-1': { x: 5, y: 5 }, other: { x: 2, y: 2 } });
  });
});

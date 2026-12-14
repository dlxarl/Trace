import { describe, expect, it } from 'vitest';
import type { ProjectData } from '@/types';
import type { ImportBatch } from '@/services/import/types';
import { buildImportRecords, planImport } from '@/services/import/plan';
import { decide, groupPlan, importChanges } from '@/services/import/review';

const entity = (id: string, type: string, name: string, attributes = {}) => ({ id, type, name, aliases: [], attributes, tags: [], created_at: '', updated_at: '', markdownBody: '' });
const project = {
  project: { id: 'c', name: 'C' },
  entities: [entity('acc', 'account', 'neo'), entity('gh', 'account', 'neo (GitHub)'), entity('p', 'person', 'Thomas', { mail: 'neo@x.org' })],
  relationships: [{ id: 'r', type: 'has_account', source_entity: 'acc', target_entity: 'gh' }],
  sources: [],
  notes: [],
} as unknown as ProjectData;
const batch: ImportBatch = {
  format: 'tool:sherlock',
  tool: 'Sherlock',
  entities: [
    { key: 'input', type: 'account', name: 'neo' },
    { key: 'a', type: 'account', name: 'neo (GitHub)', source_url: 'https://www.github.com/neo' },
    { key: 'b', type: 'account', name: 'neo (Reddit)', source_url: 'https://reddit.com/u/neo' },
    { key: 'c', type: 'email', name: 'neo@x.org', attributes: { platform: 'Reddit.com' } },
  ],
  relationships: ['a', 'b', 'c'].map((k) => ({ key: `r-${k}`, source: 'input', target: k, type: 'has_account' })),
  unmapped: [],
  warnings: [],
};
const plan = () => planImport(batch, project);
/** The preview must promise exactly what gets written. */
const expectSameAsWritten = (p: ReturnType<typeof plan>) => {
  const c = importChanges(p);
  const r = buildImportRecords(p, { randomSuffix: () => Math.random().toString(36).slice(2, 6) });
  expect([c.created, c.links.length]).toEqual([r.entities.length, r.relationships.length]);
  return c;
};

describe('import review', () => {
  it('groups by type, website and match', () => {
    const keys = (by: Parameters<typeof groupPlan>[1], q = '') => groupPlan(plan(), by, q).map((g) => [g.key, g.items]);
    expect(keys('type')).toEqual([['account', [0, 1, 2]], ['email', [3]]]);
    expect(keys('site')).toEqual([['reddit.com', [2, 3]], ['github.com', [1]], ['', [0]]]);
    expect(keys('match')).toEqual([['similar', [3]], ['new', [2]], ['existing', [0, 1]]]);
    expect(keys('type', 'reddit')).toEqual([['account', [2]], ['email', [3]]]);
  });

  it('previews what is written', () => {
    expect(expectSameAsWritten(plan())).toMatchObject({ created: 2, linked: 2, skipped: 0, existingLinks: 1, droppedLinks: 0 });
    expect(expectSameAsWritten(decide(plan(), [0], 'skip', project))).toMatchObject({ droppedLinks: 3, links: [] });
  });

  it('creates the link again when a duplicate is imported as a new record', () => {
    const p = decide(plan(), [1], 'create', project);
    expect(expectSameAsWritten(p)).toMatchObject({ created: 3, existingLinks: 0, links: [0, 1, 2] });
    expect(importChanges(decide(p, [1], 'link-existing', project)).existingLinks).toBe(1);
  });

  it('accepting a group restores suggestions and keeps choices already made', () => {
    let p = decide(plan(), [1], 'create', project);
    p = decide(p, [0, 2], 'skip', project);
    p = decide(p, [0, 1, 2, 3], 'accept', project);
    expect(p.entities.map((e) => e.decision)).toEqual(['link-existing', 'create', 'create', 'create']);
  });
});

import { describe, expect, it } from 'vitest';
import { collapseGroups, computeIslandLayout, convexHull, groupEntities } from '@/features/graph/nodeGroups';
import { LayoutHistory } from '@/features/graph/layoutHistory';
import { pointInPolygon } from '@/features/graph/lasso';

const entity = (id: string, type: any, tags: string[] = []) => ({ id, type, tags });

describe('node groups', () => {
  it('groups by type, biggest first, and skips groups of one', () => {
    const groups = groupEntities([entity('a', 'person'), entity('b', 'ip'), entity('c', 'ip'), entity('d', 'ip'), entity('e', 'email'), entity('f', 'email')], 'type');
    expect(groups.map((g) => [g.label, g.memberIds])).toEqual([
      ['IP Address', ['b', 'c', 'd']],
      ['Email Address', ['e', 'f']],
    ]);
  });

  it('puts an entity with several tags into the most common one', () => {
    const groups = groupEntities([entity('a', 'person', ['rare', 'common']), entity('b', 'person', ['common']), entity('c', 'person', ['rare', 'common']), entity('d', 'ip')], 'tag');
    expect(groups.map((g) => [g.label, g.memberIds])).toEqual([['#common', ['a', 'b', 'c']]]);
    expect(groupEntities([entity('a', 'person')], 'none')).toEqual([]);
  });
});

describe('collapsing a group', () => {
  const node = (id: string) => ({ group: 'nodes', data: { id } });
  const edge = (id: string, source: string, target: string) => ({ group: 'edges', data: { id, source, target, color: '#888' } });
  const group = { id: 'G', label: 'IPs', color: '#123', memberIds: ['a', 'b', 'hidden'] };

  it('drops inner links, merges parallel ones and keeps a lone link selectable', () => {
    const out = collapseGroups(
      [...['a', 'b', 'x', 'y'].map(node), edge('inner', 'a', 'b'), edge('e1', 'a', 'x'), edge('e2', 'x', 'b'), edge('e3', 'y', 'a'), edge('far', 'x', 'y')],
      [group],
    );
    const nodes = out.filter((e) => e.group === 'nodes');
    const edges = out.filter((e) => e.group === 'edges');
    expect(nodes.map((n) => n.data.id).sort()).toEqual(['G', 'x', 'y']);
    expect(nodes.find((n) => n.data.id === 'G')!.data).toMatchObject({ label: 'IPs (2)', memberIds: ['a', 'b'], isGroup: true });
    expect(edges).toHaveLength(3);
    expect(edges.find((e) => e.data.isMerged)!.data.label).toBe('2 links');
    expect(edges.find((e) => e.data.id === 'e3')!.data).toMatchObject({ source: 'y', target: 'G' });
    expect(edges.some((e) => e.data.id === 'far')).toBe(true);
  });

  it('leaves no dangling links when two linked groups collapse, and skips empty groups', () => {
    const other = { id: 'H', label: 'H', color: '#1', memberIds: ['x', 'y'] };
    const out = collapseGroups([...['a', 'b', 'x', 'y'].map(node), edge('e1', 'a', 'x'), edge('e2', 'y', 'b')], [group, other]);
    const ids = new Set(out.filter((e) => e.group === 'nodes').map((e) => e.data.id));
    expect([...ids].sort()).toEqual(['G', 'H']);
    out.filter((e) => e.group === 'edges').forEach((e) => expect(ids.has(e.data.source) && ids.has(e.data.target)).toBe(true));
    expect(collapseGroups([node('z')], [group])).toEqual([node('z')]);
  });
});

describe('island layout', () => {
  it('keeps groups apart and places every node', () => {
    const ids = Array.from({ length: 90 }, (_, i) => `n${i}`);
    const groups = [0, 1, 2].map((g) => ({ id: `g${g}`, label: '', color: '', memberIds: ids.filter((_, i) => i % 4 === g) }));
    const edges = ids.slice(1).map((id, i) => ({ source: ids[Math.floor(i / 3)], target: id }));
    const at = computeIslandLayout(ids.map((id) => ({ id, size: 5 })), edges, groups);
    expect(Object.keys(at)).toHaveLength(90);
    const circles = [...groups.map((g) => g.memberIds), ids.filter((_, i) => i % 4 === 3)].map((members) => {
      const x = members.reduce((s, id) => s + at[id].x, 0) / members.length;
      const y = members.reduce((s, id) => s + at[id].y, 0) / members.length;
      return { x, y, r: Math.max(...members.map((id) => Math.hypot(at[id].x - x, at[id].y - y))) };
    });
    circles.forEach((a, i) => circles.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r)));
  });

  it('outlines points', () => {
    const square = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(convexHull([...square, { x: 2, y: 2 }, { x: 1, y: 3 }])).toHaveLength(4);
    expect(convexHull([{ x: 1, y: 1 }])).toEqual([{ x: 1, y: 1 }]);
  });
});

describe('layout history', () => {
  const at = (x: number) => new Map([['a', { x, y: 0 }]]);

  it('undoes, redoes, and forgets redo after a new change', () => {
    const h = new LayoutHistory<Map<string, { x: number; y: number }>>();
    expect(h.undo(at(0))).toBeNull();
    h.record(at(1));
    h.record(at(2));
    expect(h.undo(at(3))).toEqual(at(2));
    expect(h.undo(at(2))).toEqual(at(1));
    expect(h.redo(at(1))).toEqual(at(2));
    h.record(at(9));
    expect(h.canRedo).toBe(false);
  });
});

describe('lasso', () => {
  it('handles a concave outline', () => {
    const u = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 7, y: 10 }, { x: 7, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 10 }, { x: 0, y: 10 }];
    expect(pointInPolygon({ x: 1, y: 8 }, u)).toBe(true);
    expect(pointInPolygon({ x: 5, y: 8 }, u)).toBe(false);
    expect(pointInPolygon({ x: 20, y: 5 }, u)).toBe(false);
  });
});

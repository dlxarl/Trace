import { describe, expect, it } from 'vitest';
import { nodesWithin } from '@/features/graph/focusMode';
import { fitToMinimap, toMinimap, toModel, viewportBox } from '@/features/graph/minimapGeometry';

const node = (id: string) => ({ group: 'nodes', data: { id } });
const edge = (source: string, target: string) => ({ group: 'edges', data: { id: `${source}-${target}`, source, target } });

describe('focus mode', () => {
  // a -> b -> c -> d, e -> a, and x on its own
  const elements = [...'abcdex'].map(node).concat([edge('a', 'b'), edge('b', 'c'), edge('c', 'd'), edge('e', 'a')] as any);

  it('grows one step at a time and ignores link direction', () => {
    expect([...nodesWithin(elements, 'a', 1)].sort()).toEqual(['a', 'b', 'e']);
    expect([...nodesWithin(elements, 'a', 2)].sort()).toEqual(['a', 'b', 'c', 'e']);
    expect([...nodesWithin(elements, 'a', 3)].sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('survives cycles and keeps an unlinked node alone', () => {
    expect(nodesWithin([...elements, edge('d', 'a')], 'a', 3).size).toBe(5);
    expect([...nodesWithin(elements, 'x', 3)]).toEqual(['x']);
  });

  it('is empty when the node is no longer on the graph', () => {
    expect(nodesWithin(elements, 'gone', 2).size).toBe(0);
  });
});

describe('minimap geometry', () => {
  const bounds = { x1: -1000, y1: -200, x2: 1000, y2: 200 };
  const t = fitToMinimap(bounds, 168, 112, 8);

  it('fits the graph inside the padding and centres it', () => {
    expect(toMinimap(t, -1000, 0).x).toBeCloseTo(8);
    expect(toMinimap(t, 1000, 0).x).toBeCloseTo(160);
    expect(toMinimap(t, 0, 0)).toEqual({ x: 84, y: 56 });
  });

  it('maps a click back to the graph', () => {
    const p = toMinimap(t, 340, -75);
    const back = toModel(t, p.x, p.y);
    expect(back.x).toBeCloseTo(340);
    expect(back.y).toBeCloseTo(-75);
  });

  it('clips the viewport frame and copes with a single node', () => {
    expect(viewportBox(t, { x1: -1e5, y1: -1e5, x2: 1e5, y2: 1e5 }, 168, 112)).toEqual({ x: 0, y: 0, width: 168, height: 112 });
    expect(viewportBox(t, { x1: 1e5, y1: 0, x2: 2e5, y2: 10 }, 168, 112).width).toBe(0);
    expect(fitToMinimap({ x1: 5, y1: 5, x2: 5, y2: 5 }, 168, 112).scale).toBe(0.5);
  });
});

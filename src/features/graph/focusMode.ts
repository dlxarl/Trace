/** Focus mode: show one node and everything within a few steps of it. */

export const FOCUS_DEPTHS = [1, 2, 3] as const;
export type FocusDepth = (typeof FOCUS_DEPTHS)[number];

export interface GraphFocus {
  id: string;
  depth: FocusDepth;
}

interface ElementLike {
  group: string;
  data: { id: string; source?: string; target?: string };
}

/**
 * Ids of the nodes within `depth` steps of `rootId`, ignoring link direction.
 * Empty when the root is not on the graph (deleted, filtered out or collapsed).
 */
export function nodesWithin(elements: ElementLike[], rootId: string, depth: number): Set<string> {
  const neighbours = new Map<string, string[]>();
  let hasRoot = false;
  for (const el of elements) {
    if (el.group === 'nodes') {
      if (el.data.id === rootId) hasRoot = true;
      continue;
    }
    const { source, target } = el.data;
    if (!source || !target) continue;
    if (!neighbours.has(source)) neighbours.set(source, []);
    if (!neighbours.has(target)) neighbours.set(target, []);
    neighbours.get(source)!.push(target);
    neighbours.get(target)!.push(source);
  }
  if (!hasRoot) return new Set();

  const seen = new Set([rootId]);
  let frontier = [rootId];
  for (let step = 0; step < depth && frontier.length > 0; step++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const other of neighbours.get(id) || []) {
        if (seen.has(other)) continue;
        seen.add(other);
        next.push(other);
      }
    }
    frontier = next;
  }
  return seen;
}

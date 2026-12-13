/**
 * Grouping of graph nodes by entity type or tag: who belongs where, the
 * "islands" layout that keeps groups apart, and folding a group into one node.
 * Pure: no React, no Cytoscape instance.
 */
import { ENTITY_TYPES, type Entity } from '@/types';
import { graphIconFor } from './graphIcons';
import { computeForceLayout, type LayoutEdge, type LayoutNode, type Positions } from './forceLayout';
import type { Point } from './layoutHistory';

export type GroupBy = 'none' | 'type' | 'tag';

export interface NodeGroup {
  /** Also the id of the node that stands for the group when it is collapsed. */
  id: string;
  label: string;
  color: string;
  icon?: string;
  memberIds: string[];
}

/** A tagged case can have hundreds of tags; only the biggest ones become islands. */
const MAX_GROUPS = 24;

/** Groups of two or more entities, biggest first. An entity with several tags goes to the most common one. */
export function groupEntities(entities: Pick<Entity, 'id' | 'type' | 'tags'>[], by: GroupBy): NodeGroup[] {
  if (by === 'none') return [];
  const members = new Map<string, string[]>();
  const put = (key: string, id: string) => {
    const list = members.get(key);
    if (list) list.push(id);
    else members.set(key, [id]);
  };

  if (by === 'type') {
    entities.forEach((e) => put(e.type, e.id));
  } else {
    const uses = new Map<string, number>();
    entities.forEach((e) => new Set(e.tags || []).forEach((t) => uses.set(t, (uses.get(t) || 0) + 1)));
    entities.forEach((e) => {
      const tags = [...(e.tags || [])].sort((a, b) => uses.get(b)! - uses.get(a)! || a.localeCompare(b));
      if (tags[0]) put(tags[0], e.id);
    });
  }

  return [...members.entries()]
    .filter(([, ids]) => ids.length >= 2)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, MAX_GROUPS)
    .map(([key, memberIds], i) => {
      const type = by === 'type' ? ENTITY_TYPES.find((t) => t.type === key) : undefined;
      return {
        id: `group-${by}-${key}`,
        label: by === 'tag' ? `#${key}` : (type?.label ?? key),
        color: type?.color ?? ENTITY_TYPES[i % ENTITY_TYPES.length].color,
        icon: by === 'type' ? graphIconFor(key as Entity['type']) || undefined : undefined,
        memberIds,
      };
    });
}

/**
 * Replace the members of each collapsed group with one node. Links inside a
 * group disappear; parallel links to the same neighbour become one.
 */
export function collapseGroups(elements: any[], groups: NodeGroup[]): any[] {
  if (groups.length === 0) return elements;
  const groupOf = new Map<string, string>();
  groups.forEach((g) => g.memberIds.forEach((id) => groupOf.set(id, g.id)));

  const present = new Map<string, string[]>();
  const nodes: any[] = [];
  const edges: any[] = [];
  elements.forEach((el) => {
    if (el.group !== 'nodes') {
      edges.push(el);
      return;
    }
    const group = groupOf.get(el.data.id);
    if (!group) nodes.push(el);
    else if (present.has(group)) present.get(group)!.push(el.data.id);
    else present.set(group, [el.data.id]);
  });

  const keptEdges: any[] = [];
  const merged = new Map<string, any[]>();
  edges.forEach((el) => {
    const source = groupOf.get(el.data.source) ?? el.data.source;
    const target = groupOf.get(el.data.target) ?? el.data.target;
    if (source === el.data.source && target === el.data.target) {
      keptEdges.push(el);
      return;
    }
    if (source === target) return;
    const key = source < target ? `${source}|${target}` : `${target}|${source}`;
    const rerouted = { ...el, data: { ...el.data, source, target } };
    if (merged.has(key)) merged.get(key)!.push(rerouted);
    else merged.set(key, [rerouted]);
  });

  const degree = new Map<string, number>();
  merged.forEach((list, key) => {
    key.split('|').forEach((id) => degree.set(id, (degree.get(id) || 0) + list.length));
    if (list.length === 1) {
      keptEdges.push(list[0]); // still one real relationship: keeps its id, so it can be selected
      return;
    }
    const { source, target, color } = list[0].data;
    keptEdges.push({
      group: 'edges',
      data: {
        id: `group-edge-${key}`,
        source,
        target,
        label: `${list.length} links`,
        status: 'confirmed',
        verified: true,
        color,
        lineStyle: 'solid',
        directed: false,
        isMerged: true,
      },
    });
  });

  groups.forEach((g) => {
    const memberIds = present.get(g.id);
    if (!memberIds) return; // everyone in it is filtered out or hidden
    nodes.push({
      group: 'nodes',
      data: {
        id: g.id,
        label: `${g.label} (${memberIds.length})`,
        color: g.color,
        icon: g.icon,
        nodeSize: Math.round(16 + Math.min(16, Math.log2(memberIds.length) * 2.5)),
        degree: degree.get(g.id) || 0,
        isCollection: true,
        isGroup: true,
        memberIds,
        aliases: '',
      },
    });
  });
  return [...nodes, ...keptEdges];
}

/**
 * Lay every group out on its own and pack the results side by side, the most
 * connected ones near each other. Nodes without a group share one more island.
 */
export function computeIslandLayout(nodes: LayoutNode[], edges: LayoutEdge[], groups: NodeGroup[], gap = 70): Positions {
  const islandOf = new Map<string, number>();
  groups.forEach((g, i) => g.memberIds.forEach((id) => islandOf.set(id, i)));
  const rest = groups.length;
  const indexOf = (id: string) => islandOf.get(id) ?? rest;

  const members: LayoutNode[][] = Array.from({ length: rest + 1 }, () => []);
  nodes.forEach((n) => members[indexOf(n.id)].push({ id: n.id, size: n.size }));
  const inner: LayoutEdge[][] = members.map(() => []);
  const between = new Map<string, number>();
  edges.forEach((e) => {
    const a = indexOf(e.source);
    const b = indexOf(e.target);
    if (a === b) inner[a].push(e);
    else between.set(`${Math.min(a, b)}|${Math.max(a, b)}`, (between.get(`${Math.min(a, b)}|${Math.max(a, b)}`) || 0) + 1);
  });

  const islands = members
    .map((list, i) => {
      const at = computeForceLayout(list, inner[i]);
      const points = list.map((n) => at[n.id]);
      const cx = points.reduce((s, p) => s + p.x, 0) / (points.length || 1);
      const cy = points.reduce((s, p) => s + p.y, 0) / (points.length || 1);
      const radius = list.reduce((r, n) => Math.max(r, Math.hypot(at[n.id].x - cx, at[n.id].y - cy) + (n.size ?? 6)), 0);
      return { i, at, cx, cy, radius, x: 0, y: 0 };
    })
    .filter((island) => members[island.i].length > 0)
    .sort((a, b) => b.radius - a.radius);

  const placed: typeof islands = [];
  islands.forEach((island) => {
    // Aim for the linked islands that are already down, then take the nearest free spot.
    let wx = 0;
    let wy = 0;
    let weight = 0;
    placed.forEach((p) => {
      const w = between.get(`${Math.min(p.i, island.i)}|${Math.max(p.i, island.i)}`) || 0;
      wx += p.x * w;
      wy += p.y * w;
      weight += w;
    });
    const aim = weight ? { x: wx / weight, y: wy / weight } : { x: 0, y: 0 };
    const free = (x: number, y: number) => placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.radius + island.radius + gap);
    const step = Math.max(20, island.radius / 4);
    for (let ring = 0; ; ring++) {
      const spots = Math.max(1, ring * 8);
      let best: Point | null = null;
      for (let s = 0; s < spots; s++) {
        const angle = (s / spots) * Math.PI * 2;
        const x = aim.x + Math.cos(angle) * ring * step;
        const y = aim.y + Math.sin(angle) * ring * step;
        // Within a ring prefer the spot closest to the middle, so the whole stays compact.
        if (free(x, y) && (!best || Math.hypot(x, y) < Math.hypot(best.x, best.y) - 1e-6)) best = { x, y };
      }
      if (best) {
        island.x = best.x;
        island.y = best.y;
        break;
      }
    }
    placed.push(island);
  });

  const out: Positions = {};
  placed.forEach((island) =>
    members[island.i].forEach((n) => {
      out[n.id] = { x: island.at[n.id].x - island.cx + island.x, y: island.at[n.id].y - island.cy + island.y };
    }),
  );
  return out;
}

/** Outline around points (monotone chain), counter-clockwise. */
export function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

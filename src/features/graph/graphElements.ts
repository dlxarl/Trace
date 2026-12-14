/**
 * Builds the Cytoscape elements (entity, collection and note nodes; relationship,
 * collection and note-mention edges) for the current case and graph filters.
 * Pure: no React, no Cytoscape instance.
 */
import { Entity, EntityType, ProjectData, Relationship, RelationshipStatus } from '@/types';
import { getEntityTypeLabel } from '@/components/common/EntityIcon';
import { activeAt } from './asOf';
import { graphIconFor } from './graphIcons';
import { GRAPH_EDGE_STYLE, GRAPH_NODE_COLORS, GRAPH_PALETTES, graphNodeColor, nodeDiameter } from './graphTheme';

export type GraphPalette = (typeof GRAPH_PALETTES)[keyof typeof GRAPH_PALETTES];

export interface GraphElementOptions {
  selectedEntityTypes: Set<EntityType>;
  selectedStatuses: Set<RelationshipStatus>;
  /** "As of" date; only applied when asOfValid. */
  asOf: string;
  asOfValid: boolean;
  hiddenNodeIds: Set<string>;
  showNotesOnGraph: boolean;
  initialPositions?: Record<string, { x: number; y: number }>;
  sizeByDegree: boolean;
  clusterLeaves: boolean;
  palette: GraphPalette;
}

export function buildGraphElements(projectData: ProjectData, options: GraphElementOptions): any[] {
  const {
    selectedEntityTypes,
    selectedStatuses,
    asOf,
    asOfValid,
    hiddenNodeIds,
    showNotesOnGraph,
    initialPositions,
    sizeByDegree,
    clusterLeaves,
    palette,
  } = options;
  const relSrc = (r: Relationship) => r.source_entity || (r as any).source;
  const relTgt = (r: Relationship) => r.target_entity || (r as any).target;
  const entityById = new Map<string, Entity>();
  const entityByName = new Map<string, Entity>();
  projectData.entities.forEach((e) => {
    entityById.set(e.id, e);
    entityByName.set(e.name.toLowerCase(), e);
  });

  // Degree drives node size, label priority and layout mass.
  const degreeMap = new Map<string, number>();
  (projectData.relationships || []).forEach((r) => {
    const s = relSrc(r);
    const t = relTgt(r);
    if (s) degreeMap.set(s, (degreeMap.get(s) || 0) + 1);
    if (t) degreeMap.set(t, (degreeMap.get(t) || 0) + 1);
  });
  let maxDegree = 1;
  degreeMap.forEach((d) => {
    if (d > maxDegree) maxDegree = d;
  });
  const sizeFor = (deg: number) => (sizeByDegree ? nodeDiameter(deg, maxDegree) : 10);

  // Detect leaves for Collection Nodes (if clusterLeaves is enabled)
  const clusteredLeafIds = new Set<string>();
  const collectionNodes: any[] = [];
  const collectionEdges: any[] = [];

  if (clusterLeaves) {
    const parentToTypeLeaves = new Map<string, Map<EntityType, Entity[]>>();
    (projectData.relationships || []).forEach((r) => {
      const s = relSrc(r);
      const t = relTgt(r);
      if (!s || !t) return;
      if ((degreeMap.get(t) || 0) === 1 && (degreeMap.get(s) || 0) > 1) {
        const targetEntity = entityById.get(t);
        if (targetEntity && selectedEntityTypes.has(targetEntity.type) && !hiddenNodeIds.has(targetEntity.id)) {
          let typeMap = parentToTypeLeaves.get(s);
          if (!typeMap) parentToTypeLeaves.set(s, (typeMap = new Map()));
          const list = typeMap.get(targetEntity.type) || [];
          list.push(targetEntity);
          typeMap.set(targetEntity.type, list);
        }
      }
    });

    parentToTypeLeaves.forEach((typeMap, parentId) => {
      typeMap.forEach((leafEntities, type) => {
        if (leafEntities.length < 3) return;
        const collectionId = `coll-${parentId}-${type}`;
        leafEntities.forEach((l) => clusteredLeafIds.add(l.id));
        const color = graphNodeColor(type);
        const savedPos = initialPositions?.[collectionId];
        collectionNodes.push({
          group: 'nodes' as const,
          data: {
            id: collectionId,
            label: `${leafEntities.length} × ${getEntityTypeLabel(type)}`,
            type,
            color,
            icon: graphIconFor(type) || undefined,
            nodeSize: 16,
            degree: leafEntities.length,
            isCollection: true,
            collectionCount: leafEntities.length,
            collectionLeaves: leafEntities.map((e) => e.name).join(', '),
          },
          position: savedPos ? { x: savedPos.x, y: savedPos.y } : undefined,
        });
        collectionEdges.push({
          group: 'edges' as const,
          data: {
            id: `edge-${collectionId}`,
            source: parentId,
            target: collectionId,
            label: `contains (${leafEntities.length})`,
            status: 'confirmed',
            verified: true,
            color: palette.edge.confirmed,
            lineStyle: 'dashed',
            directed: false,
          },
        });
      });
    });
  }

  const entityNodes = projectData.entities
    .filter((e) => selectedEntityTypes.has(e.type) && !hiddenNodeIds.has(e.id) && !clusteredLeafIds.has(e.id))
    .map((entity) => {
      const savedPos = initialPositions?.[entity.id];
      const photo = entity.attributes?.photo || entity.attributes?.image || entity.attributes?.avatar;
      const deg = degreeMap.get(entity.id) || 0;
      return {
        group: 'nodes' as const,
        data: {
          id: entity.id,
          label: entity.name,
          type: entity.type,
          color: graphNodeColor(entity.type),
          icon: graphIconFor(entity.type) || undefined,
          nodeSize: sizeFor(deg),
          degree: deg,
          imageUrl: photo || undefined,
          aliases: entity.aliases ? entity.aliases.join(', ') : '',
          isNote: false,
        },
        position: savedPos ? { x: savedPos.x, y: savedPos.y } : undefined,
      };
    });

  const noteNodes =
    showNotesOnGraph && projectData.notes
      ? projectData.notes
          .filter((n) => !hiddenNodeIds.has(n.id))
          .map((note) => {
            const savedPos = initialPositions?.[note.id];
            const noteDeg = degreeMap.get(note.id) || 0;
            return {
              group: 'nodes' as const,
              data: {
                id: note.id,
                label: note.title,
                type: 'note',
                color: GRAPH_NODE_COLORS.note,
                nodeSize: Math.max(10, sizeFor(noteDeg) - 2),
                degree: noteDeg,
                isNote: true,
                aliases: '',
              },
              position: savedPos ? { x: savedPos.x, y: savedPos.y } : undefined,
            };
          })
      : [];

  const allNodes = [...entityNodes, ...collectionNodes, ...noteNodes];
  const activeNodeIds = new Set(allNodes.map((n) => n.data.id));

  const entityEdges = (projectData.relationships || [])
    .filter((rel) => {
      const s = relSrc(rel);
      const t = relTgt(rel);
      return activeNodeIds.has(s) && activeNodeIds.has(t) && (!rel.status || selectedStatuses.has(rel.status)) && (!asOfValid || activeAt(rel, asOf));
    })
    .map((rel) => {
      const status: RelationshipStatus = rel.status || 'confirmed';
      return {
        group: 'edges' as const,
        data: {
          id: rel.id,
          source: relSrc(rel),
          target: relTgt(rel),
          label: rel.type || '',
          status,
          verified: status === 'confirmed' || status === 'supported',
          color: palette.edge[status] ?? palette.edge.confirmed,
          lineStyle: GRAPH_EDGE_STYLE[status] ?? 'solid',
          directed: rel.directed !== false,
          confidence: rel.confidence,
          evidenceCount: (rel.evidence || []).length,
        },
      };
    });

  // Note Wikilink Mentions Edges
  const noteEdges: any[] = [];
  if (showNotesOnGraph && projectData.notes) {
    projectData.notes.forEach((note) => {
      if (!activeNodeIds.has(note.id)) return;
      const noteBody = note.markdownBody || (note as any).raw || '';
      const matches = Array.from(noteBody.matchAll(/\[\[(.*?)\]\]/g));
      matches.forEach((m: any, idx) => {
        const key = m[1].trim();
        const targetEntity = entityById.get(key) || entityByName.get(key.toLowerCase());
        if (targetEntity && activeNodeIds.has(targetEntity.id)) {
          noteEdges.push({
            group: 'edges' as const,
            data: {
              id: `rel-note-${note.id}-${targetEntity.id}-${idx}`,
              source: note.id,
              target: targetEntity.id,
              label: 'mentions',
              status: 'confirmed',
              verified: false,
              color: palette.noteEdge,
              lineStyle: 'dotted',
              directed: false,
            },
          });
        }
      });
    });
  }

  return [...allNodes, ...entityEdges, ...collectionEdges, ...noteEdges];
}

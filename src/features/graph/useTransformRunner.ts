/**
 * Runs a transform on an entity: logs progress for the transform console, marks
 * the node while it runs, places the results in a circle around it and adds them
 * to the case.
 */
import { MutableRefObject, useState } from 'react';
import type { Core } from 'cytoscape';
import { Entity, ProjectData } from '@/types';
import { TransformDefinition, TransformLogEntry } from '@/services/transforms/types';
import type { BatchEntityInput, BatchRelationshipInput } from '@/services/caseActions/batchAdd';

type Position = { x: number; y: number };

export interface TransformRunnerOptions {
  cyRef: MutableRefObject<Core | null>;
  projectData: ProjectData;
  initialPositions?: Record<string, Position>;
  onBatchAddEntitiesAndRelationships?: (
    newEntities: BatchEntityInput[],
    newRels: BatchRelationshipInput[],
    newPositions?: Record<string, { x: number; y: number }>
  ) => Promise<void> | void;
  showToast: (message: string) => void;
}

export function useTransformRunner({
  cyRef,
  projectData,
  initialPositions,
  onBatchAddEntitiesAndRelationships,
  showToast,
}: TransformRunnerOptions) {
  const [logs, setLogs] = useState<TransformLogEntry[]>([]);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [active, setActive] = useState<{
    name: string;
    entityName: string;
    entityId: string;
  } | null>(null);

  const run = async (
    targetEntity: Entity,
    transform: TransformDefinition
  ) => {
    const cy = cyRef.current;
    setIsRunning(true);
    setActive({
      name: transform.name,
      entityName: targetEntity.name,
      entityId: targetEntity.id,
    });

    const startTime = Date.now();
    const logId = `log-${Date.now().toString(36)}`;

    // Add running log
    const initialEntry: TransformLogEntry = {
      id: logId,
      timestamp: new Date().toLocaleTimeString(),
      transformId: transform.id,
      transformName: transform.name,
      entityName: targetEntity.name,
      entityType: targetEntity.type,
      status: 'running',
      message: `Executing "${transform.name}"...`,
    };

    setLogs((prev) => [initialEntry, ...prev]);

    // Add glowing radar indicator to node
    if (cy && !cy.destroyed()) {
      cy.getElementById(targetEntity.id).addClass('transform-running');
    }

    try {
      const result = await transform.run(targetEntity, {
        allEntities: projectData.entities,
        log: (msg) => {
          setLogs((prev) =>
            prev.map((l) => (l.id === logId ? { ...l, message: msg } : l))
          );
        },
      });

      const durationMs = Date.now() - startTime;

      // Calculate radial coordinates around parent node
      const parentPos = initialPositions?.[targetEntity.id] ||
        (cy ? cy.getElementById(targetEntity.id).position() : { x: 300, y: 300 });

      const newPositions: Record<string, { x: number; y: number }> = {};
      const newEntitiesWithPos = result.newEntities.map((ent, idx) => {
        const total = result.newEntities.length || 1;
        const angle = (idx / total) * 2 * Math.PI + 0.2;
        const radius = 130 + (idx % 2) * 45;
        const pos = {
          x: Math.round(parentPos.x + Math.cos(angle) * radius),
          y: Math.round(parentPos.y + Math.sin(angle) * radius),
        };
        const entId = `ent-${Date.now().toString(36)}-${idx}`;
        newPositions[entId] = pos;
        return {
          ...ent,
          id: entId,
          position: pos,
        };
      });

      const newRels = result.newRelationships.map((r) => ({
        source_entity: targetEntity.id,
        target_entity: r.targetEntityName,
        type: r.type,
        status: r.status || 'confirmed',
        confidence: r.confidence ?? 1.0,
        evidence: r.evidence || [`Discovered via ${transform.name}`],
      }));

      if (onBatchAddEntitiesAndRelationships) {
        await onBatchAddEntitiesAndRelationships(newEntitiesWithPos, newRels, newPositions);
      }

      const logMsg =
        result.logs.length > 0
          ? result.logs.join(' • ')
          : `Discovered ${result.newEntities.length} entities and ${result.newRelationships.length} relationships`;

      setLogs((prev) =>
        prev.map((l) =>
          l.id === logId
            ? {
                ...l,
                status: 'success',
                message: logMsg,
                entitiesAdded: result.newEntities.length,
                relationshipsAdded: result.newRelationships.length,
                durationMs,
              }
            : l
        )
      );

      showToast(`Transform complete: +${result.newEntities.length} entities discovered`);
    } catch (err: any) {
      const durationMs = Date.now() - startTime;
      const errorMsg = err.message || String(err);

      setLogs((prev) =>
        prev.map((l) =>
          l.id === logId
            ? {
                ...l,
                status: 'error',
                message: `Failed: ${errorMsg}`,
                durationMs,
              }
            : l
        )
      );

      showToast(`Transform error: ${errorMsg}`);
    } finally {
      setIsRunning(false);
      setActive(null);
      if (cy && !cy.destroyed()) {
        cy.getElementById(targetEntity.id).removeClass('transform-running');
      }
    }
  };

  return { logs, clearLogs: () => setLogs([]), isRunning, active, run };
}

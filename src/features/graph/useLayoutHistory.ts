import { useEffect, useRef, useState } from 'react';
import type { Core } from 'cytoscape';
import { LayoutHistory, type PositionMap } from './layoutHistory';
import type { GroupBy } from './nodeGroups';

interface Step {
  positions: PositionMap;
  /** Islands only make sense with the layout that was made for them. */
  groupBy: GroupBy;
}

const capture = (cy: Core): PositionMap => {
  const positions: PositionMap = new Map();
  cy.nodes().forEach((n) => {
    positions.set(n.id(), { ...n.position() });
  });
  return positions;
};

interface LayoutHistoryOptions {
  /** History starts over when this changes: node ids repeat between cases. */
  caseId: string;
  /** Stops a layout that is still moving nodes; returns true if there was one. */
  stopLayout: () => boolean;
  groupBy: GroupBy;
  onRestoreGroupBy: (by: GroupBy) => void;
}

/** Undo and redo for layouts and node drags. Nodes added or hidden since a step are left alone. */
export function useLayoutHistory(cy: Core | null, { caseId, stopLayout, groupBy, onRestoreGroupBy }: LayoutHistoryOptions) {
  const historyRef = useRef(new LayoutHistory<Step>());
  const groupByRef = useRef(groupBy);
  useEffect(() => {
    groupByRef.current = groupBy;
  });
  const [can, setCan] = useState({ undo: false, redo: false });
  const sync = () => setCan({ undo: historyRef.current.canUndo, redo: historyRef.current.canRedo });

  useEffect(() => {
    historyRef.current.clear();
    sync();
  }, [caseId, cy]);

  // A drag is one step, however many selected nodes move with it.
  useEffect(() => {
    if (!cy) return;
    let before: PositionMap | null = null;
    const onGrab = () => {
      before = capture(cy);
    };
    const onDragEnd = () => {
      if (before) historyRef.current.record({ positions: before, groupBy: groupByRef.current });
      before = null;
      sync();
    };
    cy.on('grabon', 'node', onGrab);
    cy.on('dragfreeon', 'node', onDragEnd);
    return () => {
      if (cy.destroyed()) return;
      cy.off('grabon', 'node', onGrab);
      cy.off('dragfreeon', 'node', onDragEnd);
    };
  }, [cy]);

  /** Call right before a layout the user asked for. Pass the old grouping if it has just been changed. */
  const record = (groupByBefore: GroupBy = groupBy) => {
    if (!cy || cy.destroyed()) return;
    // Pressed again mid-animation: the step before the first layout is the useful one.
    if (stopLayout() && historyRef.current.canUndo) return;
    historyRef.current.record({ positions: capture(cy), groupBy: groupByBefore });
    sync();
  };

  const go = (direction: 'undo' | 'redo') => {
    if (!cy || cy.destroyed()) return;
    stopLayout();
    const step = historyRef.current[direction]({ positions: capture(cy), groupBy });
    if (!step) return;
    if (step.groupBy !== groupBy) onRestoreGroupBy(step.groupBy);
    let moved = 0;
    cy.batch(() => {
      cy.nodes().forEach((n) => {
        const p = step.positions.get(n.id());
        const now = n.position();
        if (!p || (p.x === now.x && p.y === now.y)) return;
        n.position({ ...p });
        moved++;
      });
    });
    // A whole layout came back: show it. After a drag the view stays put.
    if (moved > cy.nodes().length / 2) cy.fit(undefined, 30);
    sync();
  };

  return { canUndo: can.undo, canRedo: can.redo, record, undo: () => go('undo'), redo: () => go('redo') };
}

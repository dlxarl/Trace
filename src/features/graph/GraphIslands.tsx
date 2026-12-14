import React, { useEffect, useRef } from 'react';
import type { Core } from 'cytoscape';
import { Minimize2 } from 'lucide-react';
import { convexHull, type NodeGroup } from './nodeGroups';
import type { Point } from './layoutHistory';

/** Space between the outermost nodes and the edge of their island, in model units. */
const PADDING = 22;

interface GraphIslandsProps {
  cy: Core;
  /** Expanded groups only. */
  groups: NodeGroup[];
  /** Focus mode: only these nodes are on screen. */
  onlyIds: Set<string> | null;
  onCollapse: (groupId: string) => void;
}

/** Coloured areas behind the nodes of each group, with a label that folds the group. */
export const GraphIslands: React.FC<GraphIslandsProps> = ({ cy, groups, onlyIds, onCollapse }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const labels = labelsRef.current;
    if (!canvas || !ctx || !labels || cy.destroyed()) return;
    let hulls: { color: string; hull: Point[]; top: Point; bottom: number; count: number }[] = [];

    const measure = () => {
      hulls = groups.map((g) => {
        const points: Point[] = [];
        g.memberIds.forEach((id) => {
          if (onlyIds && !onlyIds.has(id)) return;
          const n = cy.getElementById(id);
          if (n.nonempty()) points.push(n.position());
        });
        const hull = convexHull(points);
        const xs = hull.map((p) => p.x);
        const top = hull.length ? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.min(...hull.map((p) => p.y)) } : { x: 0, y: 0 };
        return { color: g.color, hull, top, bottom: Math.max(...hull.map((p) => p.y)), count: points.length };
      });
    };

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = cy.width();
      const h = cy.height();
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const zoom = cy.zoom();
      const pan = cy.pan();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * pan.x, dpr * pan.y);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = PADDING * 2;
      hulls.forEach(({ color, hull, top, bottom, count }, i) => {
        const label = labels.children[i] as HTMLElement | undefined;
        if (label) {
          label.style.display = count >= 2 ? '' : 'none';
          // Keep the label reachable while its island runs off the top of the canvas.
          let y = (top.y - PADDING) * zoom + pan.y;
          if (y < 24 && bottom * zoom + pan.y > 48) y = 24;
          label.style.transform = `translate(${Math.round(top.x * zoom + pan.x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
        }
        if (count < 2) return;
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        ctx.beginPath();
        hull.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
    };

    let raf = 0;
    let stale = false;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (cy.destroyed()) return;
        if (stale) measure();
        stale = false;
        draw();
      });
    };
    const onMove = () => {
      stale = true;
      schedule();
    };
    measure();
    draw();
    cy.on('viewport resize', schedule);
    cy.on('position add remove', onMove);
    return () => {
      cancelAnimationFrame(raf);
      if (cy.destroyed()) return;
      cy.off('viewport resize', schedule);
      cy.off('position add remove', onMove);
    };
  }, [cy, groups, onlyIds]);

  return (
    <>
      {/* Opacity on the canvas, not the fills, so that an island and its rounded edge read as one shape. */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none opacity-[0.16]" aria-hidden />
      <div ref={labelsRef} data-graph-surface="canvas" className="absolute inset-0 z-[2] overflow-hidden pointer-events-none">
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => onCollapse(g.id)}
            title={`Collapse ${g.label} into one node`}
            className="absolute top-0 left-0 pointer-events-auto flex items-center gap-1.5 h-[20px] px-1.5 whitespace-nowrap rounded-[3px] border border-[var(--t-border)] bg-[var(--t-raised)] text-[11px] text-zinc-300 hover:text-zinc-100 hover:border-[var(--t-border-strong)]"
          >
            <span className="w-2 h-2 rounded-full" style={{ background: g.color }} aria-hidden />
            {g.label}
            <Minimize2 className="w-2.5 h-2.5 text-zinc-500" aria-hidden />
          </button>
        ))}
      </div>
    </>
  );
};

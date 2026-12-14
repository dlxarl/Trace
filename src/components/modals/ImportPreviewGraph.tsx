import React, { useMemo } from 'react';
import { getEntityTypeColor } from '@/components/common/EntityIcon';
import { computeForceLayout } from '@/features/graph/forceLayout';
import type { ImportPlan } from '@/services/import/plan';

const MAX_NODES = 200;
const R = 7;

interface ImportPreviewGraphProps {
  plan: ImportPlan;
  /** Positions in plan.relationships that will be created. */
  links: number[];
  hovered: string | null;
  onHover: (key: string | null) => void;
}

/** What the import adds to the graph. Positions stay put while decisions change; skipped records fade out. */
export const ImportPreviewGraph: React.FC<ImportPreviewGraphProps> = ({ plan, links, hovered, onHover }) => {
  const { batch } = plan;
  const { pos, view } = useMemo(() => {
    const shown = new Set(batch.entities.slice(0, MAX_NODES).map((e) => e.key));
    const positions = computeForceLayout(
      [...shown].map((id) => ({ id, size: R + 3 })),
      batch.relationships.filter((r) => shown.has(r.source) && shown.has(r.target)).map((r) => ({ source: r.source, target: r.target })),
      // Tool results are mostly one record linked to many: this keeps it in the middle, with room around it.
      { seed: 7, iterations: 400, scalingRatio: 30, gravity: 0.2, padding: 12 },
    );
    const xs = Object.values(positions).map((p) => p.x);
    const ys = Object.values(positions).map((p) => p.y);
    const pad = 24;
    // A couple of nodes should not be blown up to fill the whole panel.
    const w = Math.max(220, Math.max(...xs, 0) - Math.min(...xs, 0) + pad * 2);
    const h = Math.max(220, Math.max(...ys, 0) - Math.min(...ys, 0) + pad * 2);
    const cx = (Math.max(...xs, 0) + Math.min(...xs, 0)) / 2;
    const cy = (Math.max(...ys, 0) + Math.min(...ys, 0)) / 2;
    return { pos: positions, view: `${cx - w / 2} ${cy - h / 2} ${w} ${h}` };
  }, [batch]);
  const created = new Set(links);

  return (
    <svg viewBox={view} className="w-full flex-1 min-h-0" role="img" aria-label="Preview of the changes on the graph">
      {plan.relationships.map((r, i) => {
        const a = pos[r.item.source];
        const b = pos[r.item.target];
        if (!a || !b) return null;
        const exists = r.decision === 'skip';
        const on = created.has(i);
        return (
          <line
            key={r.item.key + i}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={on ? 'var(--t-accent)' : 'var(--t-border-strong)'}
            strokeWidth={1.2}
            strokeDasharray={exists ? undefined : '4 3'}
            opacity={on || exists ? 0.8 : 0.2}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
      {plan.entities.slice(0, MAX_NODES).map((p) => {
        const at = pos[p.item.key];
        if (!at) return null;
        const color = getEntityTypeColor(p.item.type);
        const existing = p.decision === 'link-existing';
        return (
          <g key={p.item.key} transform={`translate(${at.x} ${at.y})`} opacity={p.decision === 'skip' ? 0.2 : 1} onMouseEnter={() => onHover(p.item.key)} onMouseLeave={() => onHover(null)}>
            <title>{`${p.item.name}: ${p.decision === 'skip' ? 'skipped' : existing ? 'already in the case' : 'new'}`}</title>
            {hovered === p.item.key && <circle r={R + 5} fill="var(--t-accent-bg)" stroke="var(--t-accent)" vectorEffect="non-scaling-stroke" />}
            <circle r={R} fill={existing ? 'var(--t-bg)' : color} stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
    </svg>
  );
};

export const PREVIEW_LIMIT = MAX_NODES;

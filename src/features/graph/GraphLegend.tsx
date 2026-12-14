import React from 'react';
import { X } from 'lucide-react';
import { ENTITY_TYPES, RELATIONSHIP_STATUSES, type EntityType, type RelationshipStatus } from '@/types';
import { GRAPH_EDGE_STYLE, GRAPH_NODE_COLORS, type GraphPalette } from './graphTheme';

interface GraphLegendProps {
  palette: GraphPalette;
  typeCounts: Map<string, number>;
  selectedEntityTypes: Set<EntityType>;
  onToggleType: (type: EntityType) => void;
  /** Statuses used by at least one relationship of the case. */
  statuses: Set<RelationshipStatus>;
  showNotes: boolean;
  showCollections: boolean;
  onClose: () => void;
  className?: string;
}

const DASH = { solid: undefined, dashed: '4 3', dotted: '1 2.5' } as const;

const Line: React.FC<{ color: string; dash?: string; children?: React.ReactNode }> = ({ color, dash, children }) => (
  <svg width="22" height="10" viewBox="0 0 22 10" className="shrink-0" aria-hidden>
    <line x1="1" y1="5" x2="21" y2="5" stroke={color} strokeWidth="1.6" strokeDasharray={dash} strokeLinecap="round" />
    {children}
  </svg>
);

const Row: React.FC<{ mark: React.ReactNode; label: string }> = ({ mark, label }) => (
  <div className="flex items-center gap-2 px-2.5 h-[20px]">
    <span className="w-[22px] flex justify-center shrink-0">{mark}</span>
    <span className="text-zinc-400">{label}</span>
  </div>
);

/** What the colours and lines on the canvas mean. Lists only what this case uses; entity rows toggle the type filter. */
export const GraphLegend: React.FC<GraphLegendProps> = ({
  palette,
  typeCounts,
  selectedEntityTypes,
  onToggleType,
  statuses,
  showNotes,
  showCollections,
  onClose,
  className = '',
}) => {
  const types = ENTITY_TYPES.filter((t) => typeCounts.get(t.type));
  const lines = RELATIONSHIP_STATUSES.filter((s) => statuses.has(s.status));
  return (
    <section
      aria-label="Graph legend"
      className={`absolute bottom-2 z-[9] w-[184px] max-h-[calc(100%-16px)] flex flex-col bg-[var(--t-raised)] border border-[var(--t-border)] rounded-[4px] text-[11.5px] ${className}`}
    >
      <div className="h-[24px] shrink-0 flex items-center justify-between pl-2.5 pr-1 border-b border-[var(--t-border)]">
        <span className="t-label">Legend</span>
        <button type="button" onClick={onClose} className="t-icon-btn !w-5 !h-5" title="Hide legend" aria-label="Hide legend">
          <X />
        </button>
      </div>
      <div className="overflow-y-auto py-1">
        {types.map((t) => {
          const on = selectedEntityTypes.has(t.type);
          return (
            <button
              key={t.type}
              type="button"
              aria-pressed={on}
              onClick={() => onToggleType(t.type)}
              title={on ? `Hide ${t.label} on the graph` : `Show ${t.label} on the graph`}
              className="w-full flex items-center gap-2 px-2.5 h-[20px] text-left hover:bg-[var(--t-hover)]"
            >
              <span className="w-[22px] flex justify-center shrink-0">
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: t.color, opacity: on ? 1 : 0.35 }} />
              </span>
              <span className={`flex-1 truncate ${on ? 'text-zinc-300' : 'text-zinc-600 line-through'}`}>{t.label}</span>
              <span className="font-mono text-[10px] text-zinc-600 tabular-nums">{typeCounts.get(t.type)}</span>
            </button>
          );
        })}
        {showNotes && (
          <Row mark={<span className="w-2.5 h-2.5 rounded-[2px] opacity-70" style={{ background: GRAPH_NODE_COLORS.note }} />} label="Note" />
        )}
        {showCollections && <Row mark={<span className="w-3 h-3 rounded-[2px] border border-dashed border-zinc-500" />} label="Collapsed group" />}

        {lines.length > 0 && (
          <>
            <div className="h-px my-1 bg-[var(--t-border)]" />
            {lines.map((s) => (
              <Row key={s.status} mark={<Line color={palette.edge[s.status]} dash={DASH[GRAPH_EDGE_STYLE[s.status]]} />} label={s.label} />
            ))}
            <div className="h-px my-1 bg-[var(--t-border)]" />
            <Row
              mark={
                <Line color={palette.edge.confirmed}>
                  <circle cx="11" cy="5" r="2.6" fill={palette.edge.confirmed} />
                </Line>
              }
              label="Has a source"
            />
            <Row
              mark={
                <Line color={palette.edge.confirmed}>
                  <circle cx="11" cy="5" r="2.6" fill={palette.bg} stroke={palette.warn} strokeWidth="1.2" />
                </Line>
              }
              label="No source yet"
            />
          </>
        )}
      </div>
    </section>
  );
};

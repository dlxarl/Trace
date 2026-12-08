import React from 'react';
import { ENTITY_TYPES, EntityType, RELATIONSHIP_STATUSES, RelationshipStatus } from '@/types';
import { StatusGlyph } from '@/components/common/StatusBadge';

interface GraphFilterPanelProps {
  selectedEntityTypes: Set<EntityType>;
  typeCounts: Map<string, number>;
  onToggleType: (type: EntityType) => void;
  onShowAllTypes: () => void;
  selectedStatuses: Set<RelationshipStatus>;
  onToggleStatus: (status: RelationshipStatus) => void;
  asOf: string;
  asOfValid: boolean;
  onAsOfChange: (value: string) => void;
}

/** Dropdown of the graph toolbar: entity types, verification statuses and the "as of" date. */
export const GraphFilterPanel: React.FC<GraphFilterPanelProps> = ({
  selectedEntityTypes,
  typeCounts,
  onToggleType,
  onShowAllTypes,
  selectedStatuses,
  onToggleStatus,
  asOf,
  asOfValid,
  onAsOfChange,
}) => (
    <div className="t-menu absolute top-full mt-1 left-0 z-40 w-60 !py-0 text-[12px]">
      <div className="h-[26px] flex items-center justify-between px-2.5 border-b border-[var(--t-border)]">
        <span className="t-label">Entity types</span>
        <button
          type="button"
          className="text-[11px] text-zinc-500 hover:text-zinc-200"
          onClick={() => onShowAllTypes()}
        >
          All
        </button>
      </div>
      <div className="py-1 max-h-64 overflow-y-auto">
        {ENTITY_TYPES.map((t) => {
          const checked = selectedEntityTypes.has(t.type);
          const n = typeCounts.get(t.type) || 0;
          return (
            <label key={t.type} className="flex items-center gap-2 px-2.5 h-[22px] hover:bg-[var(--t-hover)] cursor-pointer">
              <input type="checkbox" checked={checked} onChange={() => onToggleType(t.type)} className="accent-[var(--t-accent)] w-3 h-3" />
              <span className="t-swatch" style={{ background: t.color, opacity: checked ? 1 : 0.35 }} />
              <span className={`flex-1 ${checked ? 'text-zinc-200' : 'text-zinc-600'}`}>{t.label}</span>
              <span className="font-mono text-[10px] text-zinc-600 tabular-nums">{n}</span>
            </label>
          );
        })}
      </div>
      <div className="h-[26px] flex items-center px-2.5 border-y border-[var(--t-border)]">
        <span className="t-label">Verification</span>
      </div>
      <div className="py-1">
        {RELATIONSHIP_STATUSES.map((s) => {
          const checked = selectedStatuses.has(s.status);
          return (
            <label key={s.status} className="flex items-center gap-2 px-2.5 h-[22px] hover:bg-[var(--t-hover)] cursor-pointer">
              <input type="checkbox" checked={checked} onChange={() => onToggleStatus(s.status)} className="accent-[var(--t-accent)] w-3 h-3" />
              <StatusGlyph status={s.status} width={14} />
              <span className={`flex-1 ${checked ? 'text-zinc-200' : 'text-zinc-600'}`}>{s.label}</span>
            </label>
          );
        })}
      </div>
      <div className="h-[26px] flex items-center px-2.5 border-y border-[var(--t-border)]">
        <span className="t-label">As of date</span>
      </div>
      <div className="px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <input
            className={`t-input flex-1 ${asOf && !asOfValid ? '!border-rose-500/60' : ''}`}
            placeholder="2021 · 2021-06 · 2021-06-15"
            value={asOf}
            onChange={(e) => onAsOfChange(e.target.value)}
            aria-label="Show the graph as of this date"
          />
          {asOf && (
            <button type="button" className="text-[11px] text-zinc-500 hover:text-zinc-200" onClick={() => onAsOfChange('')}>
              Clear
            </button>
          )}
        </div>
        <div className="text-[10.5px] text-zinc-600 mt-1 leading-snug">
          {asOf && !asOfValid ? 'Use YYYY, YYYY-MM or YYYY-MM-DD.' : 'Hides links that were not in effect then. Links without dates are always shown.'}
        </div>
      </div>
    </div>
);

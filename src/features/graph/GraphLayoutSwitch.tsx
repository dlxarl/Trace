import React from 'react';
import { Select } from '@/components/common/Select';
import type { GraphLayoutName } from '@/services/preferences';

export const GRAPH_LAYOUTS: { id: GraphLayoutName; label: string; title: string }[] = [
  { id: 'force', label: 'Force', title: 'Force-directed (ForceAtlas2)' },
  { id: 'breadthfirst', label: 'Tree', title: 'Hierarchical' },
  { id: 'concentric', label: 'Radial', title: 'Concentric by degree' },
  { id: 'grid', label: 'Grid', title: 'Grid' },
];

interface GraphLayoutSwitchProps {
  value: string;
  /** Narrow toolbar: show a select instead of the segmented control. */
  compact: boolean;
  onChange: (layout: string) => void;
}

/** Layout picker of the graph toolbar. */
export const GraphLayoutSwitch: React.FC<GraphLayoutSwitchProps> = ({ value, compact, onChange }) => {
  if (compact) {
    return (
      <Select value={value} onChange={(e) => onChange(e.target.value)} className="t-input !w-auto !pr-1 cursor-pointer" title="Layout">
        {GRAPH_LAYOUTS.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </Select>
    );
  }
  return (
    <div className="flex items-stretch h-[24px] border border-[var(--t-border)] rounded-[3px] overflow-hidden" role="radiogroup" aria-label="Layout">
      {GRAPH_LAYOUTS.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={value === l.id}
          onClick={() => onChange(l.id)}
          className={`px-2 text-[11.5px] border-l border-[var(--t-border)] first:border-l-0 ${
            value === l.id ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200 hover:bg-[var(--t-hover)]'
          }`}
          title={l.title}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
};

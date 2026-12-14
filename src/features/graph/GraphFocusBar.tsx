import React from 'react';
import { Crosshair, X } from 'lucide-react';
import { FOCUS_DEPTHS, type FocusDepth } from './focusMode';

interface GraphFocusBarProps {
  name: string;
  depth: FocusDepth;
  shown: number;
  total: number;
  onDepthChange: (depth: FocusDepth) => void;
  onExit: () => void;
}

/** Strip above the canvas while focus mode is on: whose surroundings, how many steps, and the way out. */
export const GraphFocusBar: React.FC<GraphFocusBarProps> = ({ name, depth, shown, total, onDepthChange, onExit }) => (
  <div
    role="group"
    aria-label="Focus mode"
    className="absolute top-2 left-1/2 -translate-x-1/2 z-10 max-w-[calc(100%-16px)] h-[28px] flex items-center gap-2 pl-2 pr-1 bg-[var(--t-raised)] border border-[var(--t-border-strong)] rounded-[4px] text-[11.5px]"
  >
    <Crosshair className="w-3.5 h-3.5 shrink-0 text-[var(--t-accent-strong)]" aria-hidden />
    <span className="truncate max-w-[200px] text-zinc-200" title={name}>
      {name}
    </span>
    <div className="flex items-stretch h-[20px] shrink-0 border border-[var(--t-border)] rounded-[3px] overflow-hidden" role="radiogroup" aria-label="Steps from this entity">
      {FOCUS_DEPTHS.map((d) => (
        <button
          key={d}
          type="button"
          role="radio"
          aria-checked={depth === d}
          onClick={() => onDepthChange(d)}
          className={`px-2 tabular-nums border-l border-[var(--t-border)] first:border-l-0 ${
            depth === d ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200 hover:bg-[var(--t-hover)]'
          }`}
          title={d === 1 ? 'Direct neighbours' : `Up to ${d} steps away`}
        >
          {d}
        </button>
      ))}
    </div>
    <span className="font-mono text-[10.5px] text-zinc-500 tabular-nums whitespace-nowrap">
      {shown} of {total}
    </span>
    <button type="button" onClick={onExit} className="t-icon-btn !w-5 !h-5" title="Show the whole graph  (Esc)" aria-label="Exit focus mode">
      <X />
    </button>
  </div>
);

import React from 'react';
import { Boxes, Check, ChevronDown, Maximize2, Minimize2 } from 'lucide-react';
import type { GroupBy } from './nodeGroups';

interface GraphGroupMenuProps {
  open: boolean;
  onToggleOpen: () => void;
  showLabel: boolean;
  groupBy: GroupBy;
  onGroupBy: (by: GroupBy) => void;
  groupCount: number;
  collapsedCount: number;
  onCollapseAll: () => void;
  onExpandAll: () => void;
  clusterLeaves: boolean;
  onToggleClusterLeaves: () => void;
}

const OPTIONS: { id: GroupBy; label: string }[] = [
  { id: 'none', label: 'No groups' },
  { id: 'type', label: 'By entity type' },
  { id: 'tag', label: 'By tag' },
];

/** "Group" dropdown of the graph toolbar. */
export const GraphGroupMenu: React.FC<GraphGroupMenuProps> = ({
  open,
  onToggleOpen,
  showLabel,
  groupBy,
  onGroupBy,
  groupCount,
  collapsedCount,
  onCollapseAll,
  onExpandAll,
  clusterLeaves,
  onToggleClusterLeaves,
}) => {
  const pick = (action: () => void) => () => {
    action();
    onToggleOpen();
  };
  return (
    <div className="relative" data-graph-menu>
      <button
        type="button"
        onClick={onToggleOpen}
        className={`t-btn !bg-transparent !border-transparent hover:!bg-[var(--t-hover)] !px-1.5 ${groupBy !== 'none' || clusterLeaves ? '!text-[var(--t-accent-strong)]' : ''}`}
        aria-expanded={open}
        title="Group nodes by type or tag"
      >
        <Boxes className="w-3.5 h-3.5" />
        {showLabel && <span>Group</span>}
        <ChevronDown className="w-3 h-3 text-zinc-500" />
      </button>
      {open && (
        <div className="t-menu absolute top-full mt-1 left-0 z-40 w-56">
          {OPTIONS.map((o) => (
            <button key={o.id} type="button" className="t-menu-item" aria-pressed={groupBy === o.id} onClick={pick(() => onGroupBy(o.id))}>
              <Check className={groupBy === o.id ? '' : 'invisible'} />
              <span className="flex-1">{o.label}</span>
            </button>
          ))}
          {groupBy !== 'none' && (
            <>
              <div className="t-menu-sep" />
              <button type="button" className="t-menu-item disabled:opacity-40 disabled:pointer-events-none" disabled={collapsedCount >= groupCount} onClick={pick(onCollapseAll)}>
                <Minimize2 />
                <span className="flex-1">Collapse all groups</span>
              </button>
              <button type="button" className="t-menu-item disabled:opacity-40 disabled:pointer-events-none" disabled={collapsedCount === 0} onClick={pick(onExpandAll)}>
                <Maximize2 />
                <span className="flex-1">Expand all groups</span>
              </button>
            </>
          )}
          <div className="t-menu-sep" />
          <button type="button" className="t-menu-item" aria-pressed={clusterLeaves} onClick={pick(onToggleClusterLeaves)}>
            <Check className={clusterLeaves ? '' : 'invisible'} />
            <span className="flex-1">Collapse leaf entities</span>
          </button>
        </div>
      )}
    </div>
  );
};

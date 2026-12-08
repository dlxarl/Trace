import React from 'react';
import { Share2 } from 'lucide-react';

export interface ConnectionDrag {
  sourceId: string;
  sourceName: string;
  sourceType: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  targetId?: string;
  targetName?: string;
}

/** Curved arrow and label drawn while dragging a new relationship between nodes (connect mode). */
export const ConnectionDragOverlay: React.FC<{ drag: ConnectionDrag }> = ({ drag }) => (
  <>
              <svg className="fixed inset-0 w-screen h-screen pointer-events-none z-50">
          <defs>
            <marker
              id="rel-arrow-head"
              viewBox="0 0 10 10"
              refX="6"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#8b5cf6" />
            </marker>
          </defs>
          <path
            d={`M ${drag.startX} ${drag.startY} Q ${(drag.startX + drag.currentX) / 2} ${(drag.startY + drag.currentY) / 2 - 25}, ${drag.currentX} ${drag.currentY}`}
            stroke="#8b5cf6"
            strokeWidth="2.5"
            strokeDasharray="6,4"
            fill="none"
            markerEnd="url(#rel-arrow-head)"
          />
          <circle cx={drag.startX} cy={drag.startY} r="4.5" fill="#8b5cf6" />
          <circle
            cx={drag.currentX}
            cy={drag.currentY}
            r={drag.targetId ? '8' : '4.5'}
            fill={drag.targetId ? '#10b981' : '#8b5cf6'}
            stroke={drag.targetId ? '#ffffff' : 'none'}
            strokeWidth="2"
          />
        </svg>

      {/* Floating drag label near the cursor */}
        <div
          className="fixed pointer-events-none z-50 transform -translate-x-1/2 -translate-y-12 bg-[var(--t-hover)]/95 border border-indigo-500/40 text-white px-3 py-1.5 rounded-full shadow-popover text-xs flex items-center space-x-2"
          style={{ left: drag.currentX, top: drag.currentY }}
        >
          <Share2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />
          {drag.targetName ? (
            <span className="font-medium">
              Connect to <b className="text-emerald-300">{drag.targetName}</b>
            </span>
          ) : (
            <span className="text-zinc-300">
              Drag from <b className="text-purple-300">{drag.sourceName}</b> to target node
            </span>
          )}
        </div>
  </>
);

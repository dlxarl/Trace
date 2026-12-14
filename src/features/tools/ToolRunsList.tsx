import React from 'react';
import { AlertTriangle, Check, History, RotateCcw, Trash2 } from 'lucide-react';
import { getToolSpec, type ToolId } from '@/services/tools/catalog';
import type { ImportBatch } from '@/services/import/types';
import type { ToolRunRecord } from '@/services/tools/toolStore';
import { EmptyState } from '@/components/common/EmptyState';
import { ToolLogo } from './parts';

interface ToolRunsListProps {
  runs: ToolRunRecord[];
  /** Hide the tool name/logo column when already inside a single tool's panel. */
  showTool?: boolean;
  isBusy: (toolId: ToolId) => boolean;
  isInstalled: (toolId: ToolId) => boolean;
  onReview: (batch: ImportBatch) => void;
  onRerun: (record: ToolRunRecord) => void;
  onDelete: (record: ToolRunRecord) => void;
  onOpenTool?: (toolId: ToolId) => void;
}

function fmtWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Per-case tool run history with review, re-run, and delete actions. */
export const ToolRunsList: React.FC<ToolRunsListProps> = ({
  runs,
  showTool = true,
  isBusy,
  isInstalled,
  onReview,
  onRerun,
  onDelete,
  onOpenTool,
}) => {
  if (runs.length === 0) {
    return (
      <EmptyState
        icon={<History />}
        title="No tool runs recorded for this case yet"
        description="Runs launched while this case is open are saved in .trace/runs/ so you can review findings again or re-run them later."
      />
    );
  }

  return (
    <div className="rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)] divide-y divide-[var(--t-border-subtle)]">
      {runs.map((run) => {
        const spec = getToolSpec(run.toolId);
        const busy = isBusy(run.toolId);
        const installed = isInstalled(run.toolId);
        const batchCount = run.targets?.length ?? 1;

        return (
          <div key={run.id} className="px-3 py-2 flex flex-wrap items-center gap-2.5 hover:bg-[var(--t-hover)]">
            {showTool && spec && (
              <button
                type="button"
                onClick={() => onOpenTool?.(run.toolId)}
                className="inline-flex items-center gap-1.5 text-left shrink-0 hover:underline"
                title={`Open ${spec.name}`}
              >
                <ToolLogo spec={spec} className="w-5 h-5 text-[10px]" />
                <span className="font-medium text-zinc-100">{spec.name}</span>
              </button>
            )}

            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {run.outcome === 'done' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-label="Completed" />
              ) : (
                <AlertTriangle
                  className={`w-3.5 h-3.5 shrink-0 ${run.outcome === 'failed' ? 'text-rose-400' : 'text-amber-400'}`}
                  aria-label={run.outcome}
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-mono text-zinc-200 truncate">{run.value}</span>
                  {batchCount > 1 && (
                    <span className="px-1.5 h-[16px] inline-flex items-center rounded-[2px] border border-[var(--t-border)] bg-[var(--t-bg)] text-[10px] font-mono text-zinc-400 shrink-0">
                      {batchCount} entities
                    </span>
                  )}
                  <span className="text-[11px] text-zinc-500 truncate">{run.summary}</span>
                </div>
                <div className="text-[10.5px] text-zinc-600 flex items-center gap-2">
                  <span>{fmtWhen(run.startedAt)}</span>
                  {run.added && <span className="text-emerald-400">· Added to case</span>}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {run.hits > 0 && run.batch && (
                <button
                  type="button"
                  onClick={() => onReview(run.batch)}
                  className={`t-btn !h-[22px] ${run.added ? '' : 't-btn-primary'}`}
                >
                  {run.added ? 'Review again' : `Review (${run.hits})`}
                </button>
              )}
              <button
                type="button"
                className="t-btn !h-[22px]"
                disabled={busy || !installed}
                onClick={() => onRerun(run)}
                title={!installed ? `${run.toolName} is not installed` : 'Run again with the same target(s)'}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Re-run</span>
              </button>
              <button
                type="button"
                className="t-icon-btn !w-[22px] !h-[22px] hover:!text-rose-400"
                onClick={() => onDelete(run)}
                title="Remove from run history"
                aria-label={`Delete run ${run.value}`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

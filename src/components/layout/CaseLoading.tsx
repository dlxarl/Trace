import React from 'react';
import { CloudOff } from 'lucide-react';
import type { LoadProblem } from '@/hooks/useCaseLoading';
import { SkeletonRows } from '@/components/common/Skeleton';

interface LoadingDetailsProps {
  cloudService: string | null;
  files: { done: number; total: number } | null;
  onCancel: () => void;
}

/** What is being loaded, why it may take long, and a way out. */
export const LoadingDetails: React.FC<LoadingDetailsProps> = ({ cloudService, files, onCancel }) => (
  <div className="flex flex-col gap-1.5 text-[12px]" role="status">
    <p className="text-zinc-200">{cloudService ? `Loading files from cloud (${cloudService})…` : 'Loading files…'}</p>
    {cloudService && <p className="text-[11.5px] text-zinc-400 leading-relaxed">This can take longer while your system downloads the files.</p>}
    <div className="flex items-center justify-between min-h-[24px] mt-1">
      <span className="text-[11px] font-mono tabular-nums text-zinc-400">{files && files.total > 0 ? `${files.done} of ${files.total} files` : ''}</span>
      <button type="button" className="t-btn" onClick={onCancel} style={{ WebkitAppRegion: 'no-drag' as any }}>
        Cancel
      </button>
    </div>
  </div>
);

/** Covers the main view while another case is loading slowly. */
export const CaseLoadingPanel: React.FC<LoadingDetailsProps & { caseName?: string }> = ({ caseName, ...details }) => {
  const { files } = details;
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[var(--t-bg)]">
      <div className="w-72 flex flex-col gap-2">
        {caseName && <p className="text-[13px] font-semibold text-zinc-100 truncate">{caseName}</p>}
        <div className="h-px w-full bg-[var(--t-border)] overflow-hidden">
          <div
            className="h-full bg-[var(--t-accent)] transition-[width] duration-200 ease-out"
            style={{ width: `${files && files.total > 0 ? Math.max(4, (files.done / files.total) * 100) : 4}%` }}
          />
        </div>
        <LoadingDetails {...details} />
        <SkeletonRows count={3} compact label="Loading case records…" />
      </div>
    </div>
  );
};

interface CaseProblemPanelProps {
  problem: LoadProblem;
  caseName?: string;
  cloudService: string | null;
  /** Other cases that can be opened instead. */
  others: { id: string; name: string }[];
  /** Name of the case that is still open behind this panel. */
  openCaseName?: string;
  onRetry: () => void;
  onOpen: (id: string) => void;
  onBack: () => void;
}

const SHOWN_FILES = 8;
const SHOWN_CASES = 6;

/** Shown instead of a case that could not be read completely. */
export const CaseProblemPanel: React.FC<CaseProblemPanelProps> = ({ problem, caseName, cloudService, others, openCaseName, onRetry, onOpen, onBack }) => {
  const what = caseName ? `“${caseName}”` : 'The working folder';
  const cancelled = problem.reason === 'cancelled';
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[var(--t-bg)] p-4 overflow-y-auto">
      <div className="w-full max-w-[420px] flex flex-col gap-3 text-[12px]" role="alert">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-zinc-100">
          <CloudOff className="w-4 h-4 shrink-0 text-zinc-400" />
          <span className="truncate">{cancelled ? `${what} was not opened` : `${what} could not be loaded completely`}</span>
        </div>
        <p className="text-zinc-400 leading-relaxed">
          {cancelled
            ? 'Loading was cancelled. Nothing was changed.'
            : cloudService
              ? `Some files are not on this computer yet. Check the internet connection and that ${cloudService} is running, then retry. Nothing was changed.`
              : 'Some files could not be read. Nothing was changed.'}
        </p>
        {problem.files.length > 0 && (
          <ul className="font-mono text-[11px] text-zinc-400 border border-[var(--t-border)] rounded-[3px] px-2 py-1.5 select-text">
            {problem.files.slice(0, SHOWN_FILES).map((f) => (
              <li key={f} className="truncate" title={f}>
                {f}
              </li>
            ))}
            {problem.files.length > SHOWN_FILES && <li>and {problem.files.length - SHOWN_FILES} more</li>}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <button type="button" className="t-btn t-btn-primary" onClick={onRetry}>
            Retry
          </button>
          {openCaseName && (
            <button type="button" className="t-btn truncate" onClick={onBack}>
              Back to “{openCaseName}”
            </button>
          )}
        </div>
        {!openCaseName && others.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="t-label">Open another case</span>
            {others.slice(0, SHOWN_CASES).map((c) => (
              <button key={c.id} type="button" className="t-menu-item text-left truncate" onClick={() => onOpen(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

import React from 'react';
import { AlertTriangle, Download, Loader2 } from 'lucide-react';
import { isSystemTool, type ToolSpec } from '@/services/tools/catalog';
import type { CardStatus, ToolState } from '@/services/tools/toolStore';
import { Elapsed, InstallProgress, ToolLogo } from './parts';

interface ToolCardProps {
  spec: ToolSpec;
  status: CardStatus;
  state: ToolState;
  desktop: boolean;
  onOpen: () => void;
  onInstall: () => void;
  onUpdate: () => void;
}

/** One tool in the overview: what it does, its state, and the next useful action. */
export const ToolCard: React.FC<ToolCardProps> = ({ spec, status, state, desktop, onOpen, onInstall, onUpdate }) => {
  const setting = status.kind === 'working' && (status.job === 'install' || status.job === 'update');
  const systemTool = isSystemTool(spec);
  return (
    <div className="relative flex flex-col gap-2.5 p-3 rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)] hover:border-[var(--t-border-hover)] focus-within:border-[var(--t-accent)]">
      <div className="flex items-start gap-2.5">
        <ToolLogo spec={spec} className="w-8 h-8 text-[14px]" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            {/* The button covers the whole card; the action below sits above it. */}
            <button type="button" onClick={onOpen} className="text-[13px] font-semibold text-zinc-100 text-left outline-none after:absolute after:inset-0">
              {spec.name}
            </button>
            <span className="text-[11px] text-zinc-500">{spec.category}</span>
          </div>
          <p className="text-[11.5px] text-zinc-400 leading-snug mt-0.5">{spec.tagline}</p>
        </div>
      </div>
      <div className="mt-auto min-h-[26px] flex items-center gap-2">
        {setting ? (
          <div className="flex-1">
            <InstallProgress log={state.log} startedAt={state.startedAt} />
          </div>
        ) : (
          <>
            <div className="flex-1 min-w-0 text-[11.5px]">
              <StatusText status={status} startedAt={state.startedAt} />
            </div>
            <div className="relative z-10">
              {desktop && status.kind === 'absent' && !systemTool && (
                <button type="button" className="t-btn" onClick={onInstall} aria-label={`Install ${spec.name}`}>
                  <Download className="w-3.5 h-3.5" />
                  Install
                </button>
              )}
              {status.kind === 'update' && !systemTool && (
                <button type="button" className="t-btn" onClick={onUpdate} aria-label={`Update ${spec.name}`}>
                  Update
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export const StatusText: React.FC<{ status: CardStatus; startedAt?: number }> = ({ status, startedAt }) => {
  switch (status.kind) {
    case 'working':
      return (
        <span className="flex items-center gap-1.5 text-zinc-300">
          <Loader2 className="w-3 h-3 motion-safe:animate-spin" />
          {status.job === 'run' ? 'Running' : status.job === 'uninstall' ? 'Uninstalling' : status.job === 'update' ? 'Updating' : 'Installing'}
          {status.job === 'run' && <Elapsed startedAt={startedAt} />}
        </span>
      );
    case 'error':
      return (
        <span className="flex items-center gap-1.5 text-[var(--t-danger)]">
          <AlertTriangle className="w-3 h-3" />
          {status.text}
        </span>
      );
    case 'results':
      return (
        <span className="text-[var(--t-accent-strong)]">
          {status.hits} result{status.hits === 1 ? '' : 's'} to review
        </span>
      );
    case 'update':
      return <span className="text-[var(--t-warn)]">Version {status.version} is available</span>;
    case 'installed':
      return (
        <span className="text-zinc-400">
          {status.system ? 'System binary' : 'Installed'}
          {status.version && <span className="font-mono text-[11px] text-zinc-500"> {status.version}</span>}
        </span>
      );
    default:
      return <span className="text-zinc-500">{status.system ? 'System binary not found' : 'Not installed'}</span>;
  }
};

import React from 'react';

/** Full-window splash while the workspace and the first case load. */
export const StartupScreen: React.FC<{ progress: number; showBuildId: boolean; children?: React.ReactNode }> = ({ progress, showBuildId, children }) => (
    <div
      className="fixed inset-0 z-[100] bg-[var(--t-bg)] flex flex-col items-center justify-center select-none"
      style={{ WebkitAppRegion: 'drag' as any }}
    >
      <div className="w-64 flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] font-semibold tracking-[0.08em] text-zinc-200">TRACE</span>
          <span className="text-[10px] font-mono text-zinc-500">{__APP_VERSION__}</span>
        </div>
        <div className="h-px w-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-[var(--t-accent)] transition-[width] duration-200 ease-out"
            style={{ width: `${Math.min(100, Math.max(8, progress))}%` }}
          />
        </div>
        {children}
        {showBuildId && (
          <div className="text-[10px] font-mono text-zinc-600 truncate select-text" title={`Build ID (UTC time – commit)\n${__BUILD_ID__}`}>
            build {__BUILD_ID__}
          </div>
        )}
      </div>
    </div>
);

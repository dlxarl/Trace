import { GetDesktopApp } from '@/components/common/DesktopApp';
import React from 'react';
import { Bot, RefreshCw, Sparkles } from 'lucide-react';
import { CodeBlock } from '@/components/common/CodeBlock';
import type { McpAuditEntry } from '@/services/mcp/proposals';
import { Notice } from './parts';

export type McpStatus = Awaited<ReturnType<NonNullable<NonNullable<Window['electronAPI']>['mcp']>['status']>>;

const OUTCOME_LABEL: Record<string, { label: string; cls: string }> = {
  queued: { label: 'queued', cls: 'text-emerald-400' },
  denied_disabled: { label: 'write off', cls: 'text-amber-400' },
  denied_locked: { label: 'locked', cls: 'text-rose-400' },
  denied_not_found: { label: 'not found', cls: 'text-rose-400' },
  invalid_args: { label: 'invalid', cls: 'text-amber-400' },
  error: { label: 'error', cls: 'text-rose-400' },
};

/** MCP server configuration: read toggle, separate Allow write toggle, and write audit log. */
export const McpPanel: React.FC<{
  mcp: McpStatus | null;
  available: boolean;
  pendingCount?: number;
  auditEntries?: McpAuditEntry[];
  onToggle: () => void;
  onToggleWrite: () => void;
  onOpenProposals?: () => void;
  onRefreshAudit?: () => void;
}> = ({
  mcp,
  available,
  pendingCount = 0,
  auditEntries = [],
  onToggle,
  onToggleWrite,
  onOpenProposals,
  onRefreshAudit,
}) => {
  const json = mcp
    ? JSON.stringify({ mcpServers: { trace: { command: mcp.command, args: mcp.args, env: mcp.env } } }, null, 2)
    : '';
  const cli = mcp ? `claude mcp add trace -e ELECTRON_RUN_AS_NODE=1 -- "${mcp.command}" "${mcp.args[0]}"` : '';

  return (
    <div className="max-w-[860px] px-5 py-4 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-[4px] bg-[var(--t-raised)] border border-[var(--t-border)] flex items-center justify-center shrink-0">
          <Bot className="w-4 h-4 text-zinc-300" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-[15px] font-semibold text-zinc-50">MCP server</h2>
          <div className="text-zinc-400">Let local AI agents read investigations and optionally queue proposals for review</div>
        </div>
        {available && mcp && (
          <button
            type="button"
            role="switch"
            aria-label="Enable MCP server"
            aria-checked={mcp.enabled}
            onClick={onToggle}
            title={mcp.enabled ? 'Turn MCP access off' : 'Turn MCP access on'}
            className={`mt-1 w-9 h-[20px] rounded-full p-[2px] flex transition-colors ${mcp.enabled ? 'bg-[var(--t-accent-fill)] justify-end' : 'bg-[var(--t-switch-off)] justify-start'}`}
          >
            <span className="w-4 h-4 rounded-full bg-[var(--t-on-accent)]" />
          </button>
        )}
      </div>

      {!available ? (
        <>
          <Notice>The MCP server is available in the desktop app.</Notice>
          <GetDesktopApp className="self-start" />
        </>
      ) : (
        mcp && (
          <>
            <div className={`text-[12px] ${mcp.enabled ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {mcp.enabled
                ? 'On — connected AI clients can list and read unlocked cases in your workspace.'
                : 'Off — AI clients get no tools and no data, even if they are configured.'}
            </div>
            {!mcp.available && <Notice>The server bundle was not found ({mcp.args[0]}). Run “npm run build:mcp” in a source checkout.</Notice>}

            <div className="rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)] p-3 space-y-2.5">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-zinc-100">Allow write</div>
                  <div className="text-[11.5px] text-zinc-400">
                    Off by default. Exposes <span className="font-mono text-zinc-300">propose_entity</span>,{' '}
                    <span className="font-mono text-zinc-300">propose_relationship</span>,{' '}
                    <span className="font-mono text-zinc-300">propose_note</span> and{' '}
                    <span className="font-mono text-zinc-300">attach_source</span>. Proposals enter the{' '}
                    <span className="text-zinc-200">AI proposals</span> queue as <span className="text-zinc-200">Candidate</span> tagged{' '}
                    <span className="font-mono text-zinc-300">mcp</span> — case files are never modified without your confirmation.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Allow write"
                  aria-checked={mcp.writeEnabled}
                  onClick={onToggleWrite}
                  title={mcp.writeEnabled ? 'Turn Allow write off' : 'Turn Allow write on'}
                  className={`mt-0.5 w-9 h-[20px] rounded-full p-[2px] flex shrink-0 transition-colors ${mcp.writeEnabled ? 'bg-[var(--t-accent-fill)] justify-end' : 'bg-[var(--t-switch-off)] justify-start'}`}
                >
                  <span className="w-4 h-4 rounded-full bg-[var(--t-on-accent)]" />
                </button>
              </div>
              {mcp.writeEnabled && !mcp.enabled && (
                <div className="text-[11.5px] text-amber-400">
                  MCP server access is currently Off — turn the top MCP switch On for clients to use proposal tools.
                </div>
              )}
              <div className="flex items-center justify-between pt-1 border-t border-[var(--t-border-subtle)] text-[11.5px]">
                <span className="text-zinc-400">
                  Locked (encrypted) cases always refuse both reads and write proposals.
                </span>
                {onOpenProposals && (
                  <button type="button" className="t-btn" onClick={onOpenProposals}>
                    <Sparkles className="w-3 h-3" />
                    AI proposals{pendingCount > 0 ? ` (${pendingCount})` : ''}
                  </button>
                )}
              </div>
            </div>

            <p className="text-zinc-300 leading-relaxed">
              Read tools let agents list cases, search entities, inspect entity and relationship details, walk neighbourhoods, follow evidence and find paths.
              Both switches take effect immediately on the next request; no client restart is needed.
            </p>
            <CodeBlock label="Claude Desktop / any MCP client (JSON config)" text={json} lang="json" />
            <CodeBlock label="Claude Code" text={cli} lang="shell" />

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="t-label">MCP write audit log</span>
                {onRefreshAudit && (
                  <button type="button" className="t-btn !h-[22px]" onClick={onRefreshAudit}>
                    <RefreshCw className="w-3 h-3" />
                    Refresh
                  </button>
                )}
              </div>
              {auditEntries.length === 0 ? (
                <div className="rounded-[3px] border border-[var(--t-border)] bg-[var(--t-panel)] px-3 py-2.5 text-[11.5px] text-zinc-500">
                  No MCP write calls have been recorded in this workspace yet.
                </div>
              ) : (
                <div className="max-h-[220px] overflow-y-auto rounded-[3px] border border-[var(--t-border)] bg-[var(--t-panel)] divide-y divide-[var(--t-border-subtle)]">
                  {auditEntries.map((entry) => {
                    const badge = OUTCOME_LABEL[entry.outcome] ?? { label: entry.outcome, cls: 'text-zinc-400' };
                    return (
                      <div key={entry.id} className="px-3 py-1.5 flex items-center gap-2 text-[11.5px]">
                        <span className="font-mono text-[10.5px] text-zinc-500 shrink-0 tabular-nums">
                          {entry.at.replace('T', ' ').slice(0, 19)}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-200 shrink-0">{entry.tool}</span>
                        {entry.projectId && (
                          <span className="font-mono text-[10.5px] text-zinc-500 shrink-0 truncate max-w-[140px]">
                            [{entry.projectId}]
                          </span>
                        )}
                        <span className={`font-mono text-[10.5px] shrink-0 ${badge.cls}`}>{badge.label}</span>
                        <span className="text-zinc-400 truncate flex-1" title={entry.summary}>
                          {entry.summary}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="text-[11px] text-zinc-500">
              Workspace: <span className="font-mono">{mcp.workspacePath}</span>
            </div>
          </>
        )
      )}
    </div>
  );
};

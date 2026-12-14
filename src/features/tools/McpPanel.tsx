import React from 'react';
import { Bot } from 'lucide-react';
import { CodeBlock } from '@/components/common/CodeBlock';
import { Notice } from './parts';

export type McpStatus = Awaited<ReturnType<NonNullable<NonNullable<Window['electronAPI']>['mcp']>['status']>>;

/** Read-only MCP server: the switch and how to connect a client. */
export const McpPanel: React.FC<{ mcp: McpStatus | null; available: boolean; onToggle: () => void }> = ({ mcp, available, onToggle }) => {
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
          <div className="text-zinc-400">Let AI agents read your investigations — read-only</div>
        </div>
        {available && mcp && (
          <button
            type="button"
            role="switch"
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
        <Notice>The MCP server is available in the desktop app.</Notice>
      ) : (
        mcp && (
          <>
            <div className={`text-[12px] ${mcp.enabled ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {mcp.enabled
                ? 'On — connected AI clients can list and read the cases in your workspace.'
                : 'Off — AI clients get no tools and no data, even if they are configured.'}
            </div>
            {!mcp.available && <Notice>The server bundle was not found ({mcp.args[0]}). Run “npm run build:mcp” in a source checkout.</Notice>}
            <p className="text-zinc-300 leading-relaxed">
              Agents can list cases, search entities, read entity and relationship details, walk neighbourhoods, follow evidence and find paths
              between entities. They cannot create, edit or delete anything. The switch takes effect immediately; no client restart needed.
            </p>
            <CodeBlock label="Claude Desktop / any MCP client (JSON config)" text={json} lang="json" />
            <CodeBlock label="Claude Code" text={cli} lang="shell" />
            <div className="text-[11px] text-zinc-600">
              Workspace: <span className="font-mono">{mcp.workspacePath}</span>
            </div>
          </>
        )
      )}
    </div>
  );
};

import { GetDesktopApp } from '@/components/common/DesktopApp';
import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Download, History, LayoutGrid, Loader2, RefreshCw, Search, Sparkles } from 'lucide-react';
import type { ProjectData } from '@/types';
import { TOOL_CATALOG, type ToolId, type ToolSpec } from '@/services/tools/catalog';
import type { ImportBatch } from '@/services/import/types';
import type { ImportRecords } from '@/services/import/plan';
import type { McpAuditEntry, McpProposal } from '@/services/mcp/proposals';
import {
  cancelTool,
  cardStatus,
  caseToolRuns,
  checkToolUpdates,
  deleteCaseToolRun,
  installPython,
  installTool,
  loadCaseToolRuns,
  refreshTools,
  rerunToolRecord,
  runTool,
  runToolBatch,
  toolState,
  uninstallTool,
  updateTool,
  useTools,
  type CardStatus,
  type ToolRunRecord,
} from '@/services/tools/toolStore';
import type { LogLine } from '@/services/tools/toolLog';
import { EmptyState } from '@/components/common/EmptyState';
import { SkeletonCards, SkeletonRows } from '@/components/common/Skeleton';
import { AiProposalsPanel } from './AiProposalsPanel';
import { McpPanel, type McpStatus } from './McpPanel';
import { Notice, ToolLogo } from './parts';
import { ToolCard } from './ToolCard';
import { ToolPanel } from './ToolPanel';
import { ToolRunsList } from './ToolRunsList';

export interface ToolLaunchRequest {
  toolId?: ToolId;
  view?: 'proposals' | 'mcp';
  entityIds?: string[];
  at: number;
}

interface ToolsViewProps {
  projectData: ProjectData | null;
  selectedEntityId?: string | null;
  /** Show this tool or sub-panel with the selected entity(ies) filled in; `at` makes each request distinct. */
  request?: ToolLaunchRequest;
  caseName: (id: string) => string;
  /** Hand a parsed run result to the import review dialog. */
  onReviewBatch: (batch: ImportBatch) => void;
  /** Saves a History version first, applies approved AI proposals, and removes them from the queue. */
  onApplyProposals?: (records: ImportRecords, appliedProposalIds: string[]) => Promise<void>;
}

type Selection = { kind: 'all' } | { kind: 'runs' } | { kind: 'proposals' } | { kind: 'tool'; id: string } | { kind: 'mcp' };

/**
 * Tools: external OSINT tools that run on this machine, per-case run history,
 * and the read-only MCP server switch. Tool output never goes straight into the
 * case: it is turned into an import batch and reviewed first.
 */
export const ToolsView: React.FC<ToolsViewProps> = ({
  projectData,
  selectedEntityId,
  request,
  caseName,
  onReviewBatch,
  onApplyProposals,
}) => {
  const desktop = !!window.electronAPI?.tools;
  const mcpApi = window.electronAPI?.mcp;
  const tools = useTools();
  const { status, python, updates, updateCheck } = tools;
  const [mcp, setMcp] = useState<McpStatus | null>(null);
  const [proposals, setProposals] = useState<McpProposal[]>([]);
  const [loadingProposals, setLoadingProposals] = useState(false);
  const [auditEntries, setAuditEntries] = useState<McpAuditEntry[]>([]);
  const [sel, setSel] = useState<Selection>(() => {
    if (request?.view === 'proposals') return { kind: 'proposals' };
    if (request?.view === 'mcp') return { kind: 'mcp' };
    if (request?.toolId) return { kind: 'tool', id: request.toolId };
    return { kind: 'all' };
  });
  const [query, setQuery] = useState('');

  const activeCaseId = projectData?.project.id;
  const runs = caseToolRuns(tools, activeCaseId);

  const loadProposals = useCallback(async () => {
    if (!mcpApi || !activeCaseId) {
      setProposals([]);
      return;
    }
    setLoadingProposals(true);
    try {
      setProposals(await mcpApi.listProposals(activeCaseId));
    } catch {
      setProposals([]);
    } finally {
      setLoadingProposals(false);
    }
  }, [mcpApi, activeCaseId]);

  const loadAudit = useCallback(async () => {
    if (!mcpApi) return;
    try {
      setAuditEntries(await mcpApi.auditLog({ limit: 50 }));
    } catch {
      setAuditEntries([]);
    }
  }, [mcpApi]);

  useEffect(() => {
    refreshTools().catch((e) => console.warn('Could not read the tool status:', e));
    mcpApi?.status().then(setMcp, () => setMcp(null));
    void loadAudit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeCaseId) {
      void loadCaseToolRuns(activeCaseId);
    }
    void loadProposals();
  }, [activeCaseId, loadProposals]);

  useEffect(() => {
    if (!mcpApi) return;
    const onFocus = () => {
      void loadProposals();
      if (sel.kind === 'mcp') void loadAudit();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [mcpApi, loadProposals, loadAudit, sel.kind]);

  useEffect(() => {
    if (!request) return;
    if (request.view === 'proposals') setSel({ kind: 'proposals' });
    else if (request.view === 'mcp') setSel({ kind: 'mcp' });
    else if (request.toolId) setSel({ kind: 'tool', id: request.toolId });
  }, [request]);

  const toggleMcp = async () => {
    if (!mcpApi || !mcp) return;
    await mcpApi.setEnabled(!mcp.enabled);
    setMcp(await mcpApi.status());
  };

  const toggleMcpWrite = async () => {
    if (!mcpApi || !mcp) return;
    await mcpApi.setWriteEnabled(!mcp.writeEnabled);
    setMcp(await mcpApi.status());
  };

  const installed = (id: string) => status?.tools.find((t) => t.id === id);
  const isToolBusy = (id: ToolId) => !!toolState(tools, id).job;
  const isToolInstalled = (id: ToolId) => !!installed(id)?.installed;

  const spec = sel.kind === 'tool' ? TOOL_CATALOG.find((t) => t.id === sel.id) : undefined;
  const q = query.trim().toLowerCase();
  const matches = (t: ToolSpec) =>
    !q || `${t.name} ${t.tagline} ${t.category} ${t.pip?.package ?? t.system?.bin ?? ''}`.toLowerCase().includes(q);
  const onComputer = TOOL_CATALOG.filter((t) => installed(t.id)?.installed);
  const available = TOOL_CATALOG.filter((t) => !installed(t.id)?.installed);
  const pipInstalledCount = onComputer.filter((t) => !!t.pip).length;
  const updateCount = Object.keys(updates).length;

  const handleRerun = (rec: ToolRunRecord) => {
    setSel({ kind: 'tool', id: rec.toolId });
    void rerunToolRecord(rec, projectData?.entities ?? []);
  };

  const cards = (title: string, list: ToolSpec[]) =>
    list.length > 0 && (
      <section>
        <h3 className="t-label mb-2">{title}</h3>
        <div className="grid gap-2.5 grid-cols-[repeat(auto-fill,minmax(210px,1fr))]">
          {list.map((t) => (
            <ToolCard
              key={t.id}
              spec={t}
              status={cardStatus(tools, t.id)}
              state={toolState(tools, t.id)}
              desktop={desktop}
              onOpen={() => setSel({ kind: 'tool', id: t.id })}
              onInstall={() => installTool(t)}
              onUpdate={() => updateTool(t)}
            />
          ))}
        </div>
      </section>
    );

  return (
    <div className="h-full flex flex-col bg-[var(--t-bg)] text-[12px]">
      <div className="h-[32px] shrink-0 flex items-center gap-2 px-3 border-b border-[var(--t-border)] bg-[var(--t-panel)]">
        <span className="t-label">Tools</span>
        <span className="text-[11px] text-zinc-500 truncate max-[1100px]:hidden">
          External OSINT tools run on this computer. You review results before they enter the case.
        </span>
        <div className="flex-1" />
        {status?.python.found && (
          <span className="font-mono text-[10.5px] whitespace-nowrap text-zinc-500" title={status.python.command}>
            {status.python.managed ? 'portable python' : 'python'} {status.python.version}
          </span>
        )}
        {status && !status.python.found && (
          <>
            <span className="text-[11px] whitespace-nowrap text-amber-400">Python not found</span>
            <button
              type="button"
              className="t-btn !h-[22px]"
              disabled={python.busy}
              onClick={installPython}
              title="Download a portable Python 3.12 for TRACE (about 25 MB, checksum-verified, no admin rights)"
            >
              {python.busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
              {python.busy ? 'Installing Python…' : 'Install Python'}
            </button>
          </>
        )}
        {desktop && pipInstalledCount > 0 && (
          <button
            type="button"
            className="t-btn !h-[22px] whitespace-nowrap"
            disabled={updateCheck.busy}
            onClick={checkToolUpdates}
            title="Asks PyPI about newer versions of the installed tools"
          >
            <RefreshCw className={`w-3 h-3 ${updateCheck.busy ? 'animate-spin' : ''}`} />
            {updateCheck.busy ? 'Checking…' : 'Check for updates'}
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 flex">
        <aside className="w-[220px] max-[1280px]:w-[180px] shrink-0 border-r border-[var(--t-border)] bg-[var(--t-panel)] overflow-y-auto py-1">
          <ListRow active={sel.kind === 'all'} onClick={() => setSel({ kind: 'all' })}>
            <LayoutGrid className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="flex-1 truncate">All tools</span>
            <span className="font-mono text-[10px] text-zinc-500 tabular-nums">{TOOL_CATALOG.length}</span>
          </ListRow>
          {activeCaseId && (
            <ListRow active={sel.kind === 'runs'} onClick={() => setSel({ kind: 'runs' })}>
              <History className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="flex-1 truncate">Run history</span>
              {runs.length > 0 && <span className="font-mono text-[10px] text-zinc-500 tabular-nums">{runs.length}</span>}
            </ListRow>
          )}
          {mcpApi && (
            <>
              <ListRow
                active={sel.kind === 'proposals'}
                onClick={() => {
                  setSel({ kind: 'proposals' });
                  void loadProposals();
                }}
              >
                <Sparkles className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="flex-1 truncate">AI proposals</span>
                {proposals.length > 0 && (
                  <span className="font-mono text-[10px] px-1.5 py-[1px] rounded-full bg-[var(--t-accent-fill)] text-[var(--t-on-accent)] tabular-nums">
                    {proposals.length}
                  </span>
                )}
              </ListRow>
              <ListRow
                active={sel.kind === 'mcp'}
                onClick={() => {
                  setSel({ kind: 'mcp' });
                  void loadAudit();
                }}
              >
                <Bot className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="flex-1 truncate">MCP server</span>
                <span className={`text-[10.5px] ${mcp?.enabled ? 'text-emerald-400' : 'text-zinc-500'}`}>
                  {mcp?.enabled ? (mcp.writeEnabled ? 'R/W' : 'On') : 'Off'}
                </span>
              </ListRow>
            </>
          )}
          {desktop && !status ? (
            <SkeletonRows count={5} compact label="Checking installed tools…" />
          ) : (
            <>
              {onComputer.length > 0 && <ListHead title="Installed" />}
              {onComputer.map((t) => (
                <ToolRow
                  key={t.id}
                  spec={t}
                  status={cardStatus(tools, t.id)}
                  active={spec?.id === t.id}
                  onClick={() => setSel({ kind: 'tool', id: t.id })}
                />
              ))}
              {available.length > 0 && <ListHead title="Available" />}
              {available.map((t) => (
                <ToolRow
                  key={t.id}
                  spec={t}
                  status={cardStatus(tools, t.id)}
                  active={spec?.id === t.id}
                  onClick={() => setSel({ kind: 'tool', id: t.id })}
                />
              ))}
            </>
          )}
        </aside>

        <section className="flex-1 min-w-0 overflow-y-auto">
          {(python.busy || python.error || python.log.length > 0) && <PythonPanel {...python} />}
          {sel.kind === 'proposals' && mcpApi ? (
            <AiProposalsPanel
              projectData={projectData}
              proposals={proposals}
              loading={loadingProposals}
              onRefresh={() => void loadProposals()}
              onOpenMcpSettings={() => {
                setSel({ kind: 'mcp' });
                void loadAudit();
              }}
              onApply={async (records, appliedIds) => {
                if (!onApplyProposals) return;
                await onApplyProposals(records, appliedIds);
                await loadProposals();
              }}
              onClearAll={async () => {
                if (!activeCaseId) return;
                await mcpApi.clearProposals(activeCaseId);
                await loadProposals();
              }}
            />
          ) : sel.kind === 'mcp' && mcpApi ? (
            <McpPanel
              mcp={mcp}
              available
              pendingCount={proposals.length}
              auditEntries={auditEntries}
              onToggle={toggleMcp}
              onToggleWrite={toggleMcpWrite}
              onOpenProposals={() => {
                setSel({ kind: 'proposals' });
                void loadProposals();
              }}
              onRefreshAudit={() => void loadAudit()}
            />
          ) : sel.kind === 'runs' ? (
            <div className="max-w-[860px] px-5 py-4 space-y-3">
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-50">Run history</h2>
                <p className="text-zinc-400">
                  Tool runs recorded for {activeCaseId ? `“${caseName(activeCaseId)}”` : 'the open case'}. Review past results again or re-run with
                  one click.
                </p>
              </div>
              <ToolRunsList
                runs={runs}
                showTool
                isBusy={isToolBusy}
                isInstalled={isToolInstalled}
                onReview={onReviewBatch}
                onRerun={handleRerun}
                onDelete={(rec) => deleteCaseToolRun(rec.caseId, rec.id)}
                onOpenTool={(id) => setSel({ kind: 'tool', id })}
              />
            </div>
          ) : spec ? (
            <ToolPanel
              key={`${spec.id}:${request?.at ?? ''}:${projectData?.project.id ?? ''}`}
              spec={spec}
              desktop={desktop}
              platform={status?.platform}
              pythonFound={status?.python.found ?? true}
              installed={installed(spec.id)}
              newVersion={updates[spec.id]}
              state={toolState(tools, spec.id)}
              projectData={projectData}
              selectedEntityId={selectedEntityId}
              initialEntityIds={request?.toolId === spec.id ? request.entityIds : undefined}
              history={runs.filter((r) => r.toolId === spec.id)}
              isToolBusy={isToolBusy}
              isToolInstalled={isToolInstalled}
              caseName={caseName}
              onBack={() => setSel({ kind: 'all' })}
              onRefresh={() => void refreshTools()}
              onInstall={() => installTool(spec)}
              onUpdate={() => updateTool(spec)}
              onUninstall={() => uninstallTool(spec)}
              onRun={(value, target) => runTool(spec, value, { target, caseId: projectData?.project.id })}
              onRunBatch={(items) => runToolBatch(spec, items, { caseId: projectData?.project.id })}
              onRerun={handleRerun}
              onDeleteRun={(rec) => deleteCaseToolRun(rec.caseId, rec.id)}
              onCancel={() => cancelTool(spec)}
              onReview={onReviewBatch}
            />
          ) : (
            <div className="px-5 py-4 space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  className="t-input !w-[260px]"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${TOOL_CATALOG.length} tools…`}
                  spellCheck={false}
                  aria-label="Search tools"
                />
                {updateCheck.error ? (
                  <span className="text-[11.5px] text-[var(--t-danger)]">{updateCheck.error}</span>
                ) : (
                  updateCheck.checkedAt && (
                    <span className="text-[11.5px] text-zinc-400">
                      {updateCount === 0
                        ? 'All installed tools are up to date'
                        : `${updateCount} update${updateCount === 1 ? '' : 's'} available`}
                    </span>
                  )
                )}
                {!desktop && (
                  <>
                    <span className="text-[11.5px] text-zinc-400">Tools can be installed and run in the desktop app.</span>
                    <GetDesktopApp />
                  </>
                )}
              </div>
              {desktop && !status ? (
                <SkeletonCards count={4} label="Checking installed tools…" />
              ) : (
                <>
                  {cards('Installed', onComputer.filter(matches))}
                  {cards('Available', available.filter(matches))}
                  {q && !TOOL_CATALOG.some(matches) && (
                    <EmptyState
                      icon={<Search />}
                      title={`No tools match “${query.trim()}”`}
                      description="Search by tool name, category, or package."
                      actions={
                        <button type="button" onClick={() => setQuery('')} className="t-btn">
                          Clear search
                        </button>
                      }
                    />
                  )}
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

const PythonPanel: React.FC<{ busy: boolean; error: string; log: LogLine[] }> = ({ busy, error, log }) => (
  <div className="max-w-[860px] px-5 pt-4 space-y-2">
    <div className="t-label">{busy ? 'Installing portable Python…' : error ? 'Python installation failed' : 'Python installed'}</div>
    {error && <Notice tone="error">{error}</Notice>}
    <div className="max-h-[140px] overflow-y-auto rounded-[3px] border border-[var(--t-border)] bg-[var(--t-code-bg)] px-2.5 py-2 font-mono text-[11px] leading-[1.55] select-text">
      {log.map((l, i) => (
        <div
          key={i}
          className={l.stream === 'stderr' ? 'text-rose-300/80' : l.stream === 'info' ? 'text-[var(--t-accent-strong)]' : 'text-zinc-400'}
        >
          {l.line}
        </div>
      ))}
    </div>
  </div>
);

const ListHead: React.FC<{ title: string }> = ({ title }) => (
  <div className="h-[26px] flex items-center px-3 mt-1">
    <span className="t-label">{title}</span>
  </div>
);

const ListRow: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    aria-current={active || undefined}
    className={`w-full h-[30px] flex items-center gap-2 px-3 text-left ${
      active ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-300 hover:bg-[var(--t-hover)]'
    }`}
  >
    {children}
  </button>
);

const DOT: Partial<Record<CardStatus['kind'], [string, string]>> = {
  error: ['var(--t-danger)', 'Error'],
  results: ['var(--t-accent)', 'Results to review'],
  update: ['var(--t-warn)', 'Update available'],
};

const ToolRow: React.FC<{ spec: ToolSpec; active: boolean; status: CardStatus; onClick: () => void }> = ({ spec, active, status, onClick }) => {
  const dot = DOT[status.kind];
  return (
    <ListRow active={active} onClick={onClick}>
      <ToolLogo spec={spec} className="w-[18px] h-[18px] text-[10px]" />
      <span className="flex-1 min-w-0 truncate">{spec.name}</span>
      {status.kind === 'working' && <Loader2 className="w-3 h-3 animate-spin text-zinc-400" />}
      {dot && <span className="w-[7px] h-[7px] rounded-full" style={{ background: dot[0] }} title={dot[1]} role="img" aria-label={dot[1]} />}
    </ListRow>
  );
};

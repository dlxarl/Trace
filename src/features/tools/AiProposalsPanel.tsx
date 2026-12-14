import React, { useEffect, useMemo, useState } from 'react';
import { Bot, Check, History, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type { ProjectData } from '@/types';
import { EmptyState } from '@/components/common/EmptyState';
import { SkeletonRows } from '@/components/common/Skeleton';
import { ImportReview } from '@/components/modals/ImportReview';
import { buildImportRecords, planImport, type ImportPlan, type ImportRecords } from '@/services/import/plan';
import { importChanges } from '@/services/import/review';
import { proposalsToImportBatch, type McpProposal } from '@/services/mcp/proposals';
import { Notice } from './parts';

interface AiProposalsPanelProps {
  projectData: ProjectData | null;
  proposals: McpProposal[];
  loading: boolean;
  onRefresh: () => void;
  onOpenMcpSettings: () => void;
  /** Saves a History version first, commits approved records, and removes applied proposals from the queue. */
  onApply: (records: ImportRecords, appliedProposalIds: string[]) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export const AiProposalsPanel: React.FC<AiProposalsPanelProps> = ({
  projectData,
  proposals,
  loading,
  onRefresh,
  onOpenMcpSettings,
  onApply,
  onClearAll,
}) => {
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signature = useMemo(
    () => `${projectData?.project.id ?? ''}:${proposals.map((p) => p.id).join(',')}`,
    [projectData?.project.id, proposals],
  );

  useEffect(() => {
    setError(null);
    setConfirmClear(false);
    if (!projectData || proposals.length === 0) {
      setPlan(null);
      return;
    }
    const batch = proposalsToImportBatch(proposals, projectData);
    setPlan(planImport(batch, projectData));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, projectData?.entities.length, projectData?.relationships.length]);

  const changes = useMemo(() => (plan ? importChanges(plan) : null), [plan]);
  const hasChanges = Boolean(
    changes && (changes.created > 0 || changes.links.length > 0 || changes.notes > 0 || changes.sources > 0),
  );

  const handleApply = async () => {
    if (!plan || !projectData || busy || !hasChanges) return;
    setBusy(true);
    setError(null);
    try {
      const existingIds = new Set<string>([
        ...projectData.entities.map((e) => e.id),
        ...projectData.relationships.map((r) => r.id),
        ...projectData.sources.map((s) => s.id),
        ...projectData.notes.map((n) => n.id),
      ]);
      const records = buildImportRecords(plan, { existingIds, project: projectData });
      const proposalIds = new Set(proposals.map((p) => p.id));
      const appliedIds = records.appliedKeys.filter((k) => proposalIds.has(k));
      await onApply(records, appliedIds);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onClearAll();
      setConfirmClear(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!projectData) {
    return (
      <div className="max-w-[920px] px-5 py-6">
        <EmptyState
          icon={<Sparkles />}
          title="No active investigation"
          description="Open an unlocked investigation to review AI proposals queued via MCP."
        />
      </div>
    );
  }

  return (
    <div className="max-w-[980px] px-5 py-4 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-[4px] bg-[var(--t-raised)] border border-[var(--t-border)] flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4 text-zinc-300" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-[15px] font-semibold text-zinc-50">AI proposals</h2>
          <p className="text-zinc-400">
            Proposals queued via MCP for “{projectData.project.name}”. Every proposal starts as <span className="text-zinc-300">Candidate</span> with tag{' '}
            <span className="font-mono text-zinc-300">mcp</span>; a version is saved in <span className="text-zinc-300">History</span> before anything is applied.
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button type="button" className="t-btn" onClick={onRefresh} disabled={loading || busy} title="Reload queued proposals from disk">
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button type="button" className="t-btn" onClick={onOpenMcpSettings}>
            <Bot className="w-3 h-3" />
            MCP settings
          </button>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {loading && proposals.length === 0 ? (
        <SkeletonRows count={5} label="Loading queued AI proposals…" />
      ) : proposals.length === 0 ? (
        <div className="rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)] py-6">
          <EmptyState
            icon={<Sparkles />}
            title="No pending AI proposals"
            description="When “Allow write” is enabled in MCP server settings, AI agents can queue proposed entities, relationships, notes and evidence sources here for your review."
            actions={
              <button type="button" className="t-btn" onClick={onOpenMcpSettings}>
                <Bot className="w-3 h-3" />
                Configure MCP server
              </button>
            }
          />
        </div>
      ) : (
        <div className="rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)] overflow-hidden">
          {plan && changes && (
            <>
              <ImportReview plan={plan} changes={changes} projectData={projectData} onChange={setPlan} />
              <div className="px-3 py-2.5 border-t border-[var(--t-border)] bg-[var(--t-raised)] flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-[11.5px] text-zinc-400 tabular-nums mr-auto">
                  <History className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span>
                    {changes.created} new {changes.created === 1 ? 'entity' : 'entities'} · {changes.links.length} new {changes.links.length === 1 ? 'link' : 'links'}
                    {changes.notes > 0 ? ` · ${changes.notes} ${changes.notes === 1 ? 'note' : 'notes'}` : ''}
                    {changes.sources > 0 ? ` · ${changes.sources} ${changes.sources === 1 ? 'source' : 'sources'}` : ''}
                    {changes.linked > 0 ? ` · ${changes.linked} existing linked` : ''}
                  </span>
                </span>

                {confirmClear ? (
                  <>
                    <span className="text-[11.5px] text-zinc-300">Dismiss all {proposals.length} queued proposal(s)?</span>
                    <button type="button" className="t-btn" disabled={busy} onClick={() => setConfirmClear(false)}>
                      Keep
                    </button>
                    <button type="button" className="t-btn text-[var(--t-danger)]" disabled={busy} onClick={handleClear}>
                      <Trash2 className="w-3 h-3" />
                      Dismiss all
                    </button>
                  </>
                ) : (
                  <button type="button" className="t-btn" disabled={busy} onClick={() => setConfirmClear(true)}>
                    <Trash2 className="w-3 h-3" />
                    Dismiss all
                  </button>
                )}

                <button type="button" className="t-btn t-btn-primary" disabled={!hasChanges || busy} onClick={handleApply}>
                  <Check className="w-3 h-3" />
                  {busy ? 'Applying…' : 'Save version & apply to case'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

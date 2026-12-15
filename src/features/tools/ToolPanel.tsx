import { GetDesktopApp } from '@/components/common/DesktopApp';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import type { Entity, ProjectData } from '@/types';
import type { ImportBatch } from '@/services/import/types';
import { isSystemTool, systemInstallHint, type ToolId, type ToolSpec } from '@/services/tools/catalog';
import { entityInputForTool, pickToolFile, type ToolRunRecord, type ToolState } from '@/services/tools/toolStore';
import { EntityIcon, getEntityTypeColor } from '@/components/common/EntityIcon';
import { Select } from '@/components/common/Select';
import { InstallProgress, Notice, ToolLogo } from './parts';
import { ToolLog } from './ToolLog';
import { ToolRunsList } from './ToolRunsList';

interface ToolPanelProps {
  spec: ToolSpec;
  desktop: boolean;
  platform?: string;
  pythonFound: boolean;
  installed?: { installed: boolean; version?: string; system?: boolean; installHint?: string };
  /** Newer version, when the user has checked for updates. */
  newVersion?: string;
  state: ToolState;
  projectData: ProjectData | null;
  selectedEntityId?: string | null;
  /** Preselected entities from Records or Graph batch launch. */
  initialEntityIds?: string[];
  history: ToolRunRecord[];
  isToolBusy: (id: ToolId) => boolean;
  isToolInstalled: (id: ToolId) => boolean;
  caseName: (id: string) => string;
  onBack: () => void;
  onRefresh: () => void;
  onInstall: () => void;
  onUpdate: () => void;
  onUninstall: () => void;
  onRun: (value: string, entity?: Entity) => void;
  onRunBatch: (items: { rawInput: string; entity?: Entity }[]) => void;
  onRerun: (record: ToolRunRecord) => void;
  onDeleteRun: (record: ToolRunRecord) => void;
  onCancel: () => void;
  onReview: (batch: ImportBatch) => void;
}

export const ToolPanel: React.FC<ToolPanelProps> = ({
  spec,
  desktop,
  platform,
  pythonFound,
  installed,
  newVersion,
  state,
  projectData,
  selectedEntityId,
  initialEntityIds,
  history,
  isToolBusy,
  isToolInstalled,
  caseName,
  onBack,
  onRefresh,
  onInstall,
  onUpdate,
  onUninstall,
  onRun,
  onRunBatch,
  onRerun,
  onDeleteRun,
  onCancel,
  onReview,
}) => {
  const candidates = useMemo(
    () =>
      (projectData?.entities || [])
        .filter((e) => spec.input.entityTypes.includes(e.type))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [projectData, spec],
  );

  const initialBatch = useMemo(() => {
    const ids = (initialEntityIds ?? []).filter((id) => candidates.some((c) => c.id === id));
    return ids;
  }, [initialEntityIds, candidates]);

  const singleStartId = initialBatch.length === 1 ? initialBatch[0] : selectedEntityId;
  const preselected = candidates.find((e) => e.id === singleStartId);

  const [mode, setMode] = useState<'single' | 'batch'>(initialBatch.length > 1 ? 'batch' : 'single');
  const [batchIds, setBatchIds] = useState<Set<string>>(() => new Set(initialBatch.length > 1 ? initialBatch : candidates.map((c) => c.id)));
  const [entityId, setEntityId] = useState<string>(preselected?.id ?? '');
  const [value, setValue] = useState<string>(preselected ? entityInputForTool(spec, preselected) : '');
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [copiedHint, setCopiedHint] = useState(false);

  const entity = candidates.find((e) => e.id === entityId);
  const { job, log, error, result, batchProgress } = state;
  const systemTool = isSystemTool(spec);
  const isInstalled = !!installed?.installed;
  const running = job === 'run';
  const settingUp = job === 'install' || job === 'update';
  const otherCase = result?.caseId && result.caseId !== projectData?.project.id ? result.caseId : undefined;
  const newEntity =
    spec.input.kind === 'username'
      ? 'account'
      : spec.input.kind === 'file'
        ? 'document'
        : spec.input.kind === 'domain_or_ip'
          ? 'domain/IP'
          : spec.input.kind;

  const sysHint = installed?.installHint ?? systemInstallHint(spec, platform);
  const selectedBatchEntities = useMemo(() => candidates.filter((c) => batchIds.has(c.id)), [candidates, batchIds]);

  const toggleBatchEntity = (id: string) => {
    setBatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBrowseFile = async () => {
    const picked = await pickToolFile();
    if (picked) setValue(picked);
  };

  return (
    <div className="max-w-[860px] px-5 py-4 space-y-4">
      <button type="button" className="inline-flex items-center gap-1 text-[11.5px] text-zinc-400 hover:text-zinc-100" onClick={onBack}>
        <ArrowLeft className="w-3.5 h-3.5" />
        All tools
      </button>
      <div className="flex flex-wrap items-start gap-3">
        <ToolLogo spec={spec} className="w-9 h-9 text-[15px]" />
        <div className="flex-1 min-w-[200px]">
          <div className="flex items-baseline gap-2">
            <h2 className="text-[15px] font-semibold text-zinc-50">{spec.name}</h2>
            {isInstalled && <span className="font-mono text-[10.5px] text-zinc-500">{installed?.version}</span>}
          </div>
          <div className="text-zinc-400">{spec.tagline}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
            <span>{spec.category}</span>
            <span>{spec.license}</span>
            {spec.pip ? (
              <span>
                pip: <span className="font-mono">{spec.pip.package}</span>
              </span>
            ) : (
              spec.system && (
                <span>
                  system binary: <span className="font-mono">{spec.system.bin}</span>
                </span>
              )
            )}
            <span>{spec.durationHint}</span>
            <a
              href={spec.homepage}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[var(--t-accent-strong)] hover:underline"
            >
              Project page <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!desktop ? (
            <GetDesktopApp />
          ) : systemTool ? (
            <button type="button" className="t-btn" disabled={!!job} onClick={onRefresh} title="Re-check PATH for this binary">
              <RefreshCw className="w-3.5 h-3.5" />
              {isInstalled ? 'Re-check' : 'Check again'}
            </button>
          ) : isInstalled ? (
            <>
              {newVersion && (
                <button type="button" className="t-btn" disabled={!!job} onClick={onUpdate}>
                  Update to {newVersion}
                </button>
              )}
              <button
                type="button"
                className={`t-btn ${confirmUninstall ? '!text-rose-400 !border-rose-500/50' : ''}`}
                disabled={!!job}
                onClick={() => {
                  setConfirmUninstall(!confirmUninstall);
                  if (confirmUninstall) onUninstall();
                }}
                onBlur={() => setConfirmUninstall(false)}
              >
                <Trash2 className="w-3.5 h-3.5 opacity-70" />
                {confirmUninstall ? 'Click to confirm' : 'Uninstall'}
              </button>
            </>
          ) : (
            <button type="button" className="t-btn t-btn-primary" disabled={!!job} onClick={onInstall}>
              <Download className="w-3.5 h-3.5" />
              {error?.during === 'install' ? 'Try again' : 'Install'}
            </button>
          )}
        </div>
      </div>

      <p className="text-zinc-300 leading-relaxed">{spec.description}</p>

      {desktop && systemTool && !isInstalled && (
        <Notice>
          <div className="space-y-1.5">
            <div>
              <span className="font-medium text-zinc-100">{spec.name}</span> was not found on your system PATH. Install it with your system
              package manager, then click <span className="font-medium text-zinc-100">Check again</span>:
            </div>
            {sysHint && (
              <div className="flex items-center gap-2 pt-0.5">
                <code className="px-2 py-1 rounded-[3px] bg-[var(--t-code-bg)] border border-[var(--t-border)] font-mono text-[11px] text-zinc-200 select-text">
                  {sysHint}
                </code>
                <button
                  type="button"
                  className="t-btn !h-[22px]"
                  onClick={() => {
                    navigator.clipboard.writeText(sysHint);
                    setCopiedHint(true);
                    setTimeout(() => setCopiedHint(false), 1800);
                  }}
                >
                  {copiedHint ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedHint ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            )}
          </div>
        </Notice>
      )}

      {desktop && !systemTool && !pythonFound && !isInstalled && (
        <Notice>
          Python was not found on this computer. Installing will first download a portable Python 3.12 for TRACE (about 25 MB, checksum-verified,
          no admin rights, stored in TRACE&apos;s data folder).
        </Notice>
      )}
      {settingUp && <InstallProgress log={log} startedAt={state.startedAt} />}
      {error && <Notice tone="error">{error.message}</Notice>}

      {isInstalled && (
        <div className="rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)]">
          {candidates.length >= 2 && spec.input.kind !== 'file' && (
            <div className="px-3 pt-2.5 flex items-center justify-between gap-2">
              <div className="flex border border-[var(--t-border)] rounded-[3px] overflow-hidden h-[22px]" role="radiogroup" aria-label="Target mode">
                {([
                  ['single', 'Single target'],
                  ['batch', `Batch (${candidates.length} matching)`],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={mode === id}
                    disabled={running}
                    onClick={() => setMode(id)}
                    className={`px-2.5 text-[11px] border-l border-[var(--t-border)] first:border-l-0 ${
                      mode === id ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {mode === 'batch' && (
                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setBatchIds(new Set(candidates.map((c) => c.id)))}
                    className="text-[var(--t-accent-strong)] hover:underline"
                  >
                    Select all
                  </button>
                  <span>·</span>
                  <button type="button" disabled={running} onClick={() => setBatchIds(new Set())} className="hover:text-zinc-200">
                    Clear
                  </button>
                </div>
              )}
            </div>
          )}

          {mode === 'batch' && candidates.length >= 2 && spec.input.kind !== 'file' ? (
            <div className="p-3 space-y-2.5">
              <div className="max-h-[180px] overflow-y-auto rounded-[3px] border border-[var(--t-border)] bg-[var(--t-bg)] divide-y divide-[var(--t-border-subtle)]">
                {candidates.map((c) => {
                  const checked = batchIds.has(c.id);
                  const resolved = entityInputForTool(spec, c);
                  return (
                    <label key={c.id} className="flex items-center gap-2 px-2.5 h-[26px] hover:bg-[var(--t-hover)] cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-[var(--t-accent)]"
                        checked={checked}
                        disabled={running}
                        onChange={() => toggleBatchEntity(c.id)}
                      />
                      <span style={{ color: getEntityTypeColor(c.type) }} className="inline-flex shrink-0">
                        <EntityIcon type={c.type} className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-zinc-100 truncate">{c.name}</span>
                      {resolved !== c.name && <span className="font-mono text-[10.5px] text-zinc-500 truncate">({resolved})</span>}
                    </label>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500">
                  Runs sequentially across {selectedBatchEntities.length} selected entit{selectedBatchEntities.length === 1 ? 'y' : 'ies'} and merges
                  all findings into one review.
                </span>
                {running ? (
                  <button type="button" className="t-btn shrink-0" onClick={onCancel}>
                    <Square className="w-3 h-3" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    className="t-btn t-btn-primary shrink-0"
                    disabled={selectedBatchEntities.length === 0 || !!job}
                    onClick={() =>
                      onRunBatch(
                        selectedBatchEntities.map((ent) => ({
                          rawInput: entityInputForTool(spec, ent),
                          entity: ent,
                        })),
                      )
                    }
                  >
                    <Play className="w-3 h-3" />
                    Run on {selectedBatchEntities.length}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="px-3 py-2.5 flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 min-w-[220px] flex-1">
                <span className="text-[11px] text-zinc-500">Case entity</span>
                <Select
                  className="t-input"
                  value={entityId}
                  onChange={(e) => {
                    setEntityId(e.target.value);
                    const ent = candidates.find((c) => c.id === e.target.value);
                    if (ent) setValue(entityInputForTool(spec, ent));
                  }}
                  disabled={running}
                >
                  <option value="">None (results get a new {newEntity} entity)</option>
                  {candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </label>
              <div className="flex flex-col gap-1 min-w-[220px] flex-1">
                <label htmlFor={`tool-input-${spec.id}`} className="text-[11px] text-zinc-500">
                  {spec.input.label}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id={`tool-input-${spec.id}`}
                    className="t-input font-mono flex-1"
                    value={value}
                    placeholder={spec.input.placeholder}
                    onChange={(e) => setValue(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !job && value.trim() && onRun(value, entity)}
                    disabled={running}
                    spellCheck={false}
                  />
                  {spec.input.kind === 'file' && desktop && (
                    <button type="button" className="t-btn shrink-0" disabled={running} onClick={handleBrowseFile}>
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Browse…</span>
                    </button>
                  )}
                </div>
              </div>
              {running ? (
                <button type="button" className="t-btn" onClick={onCancel}>
                  <Square className="w-3 h-3" />
                  Stop
                </button>
              ) : (
                <button type="button" className="t-btn t-btn-primary" disabled={!value.trim() || !!job} onClick={() => onRun(value, entity)}>
                  <Play className="w-3 h-3" />
                  Run
                </button>
              )}
            </div>
          )}

          {mode === 'single' && entity && (
            <div className="px-3 pb-2 -mt-1 text-[11px] text-zinc-500 flex items-center gap-1.5">
              Results will be linked to
              <span style={{ color: getEntityTypeColor(entity.type) }} className="inline-flex">
                <EntityIcon type={entity.type} className="w-3 h-3" />
              </span>
              <span className="text-zinc-300">{entity.name}</span>
            </div>
          )}
          {running && (
            <div className="px-3 pb-2 text-[11px] text-zinc-500">
              {batchProgress
                ? `Target ${batchProgress.current} of ${batchProgress.total}: ${batchProgress.label} · You can work in other tabs while the batch runs.`
                : 'You can work in other tabs. The run continues and its results wait here.'}
            </div>
          )}
          {result && (
            <div className="px-3 py-2 border-t border-[var(--t-border-subtle)] flex flex-wrap items-center gap-2">
              {result.outcome === 'done' ? (
                <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              )}
              <div className="flex-1 min-w-0">
                <div className="text-zinc-300 truncate">
                  <span className="font-mono text-zinc-400">{result.value}</span> · {result.summary}
                </div>
                {otherCase && result.hits > 0 && (
                  <div className="text-[11px] text-amber-400">Run for “{caseName(otherCase)}”. Open that case to add the results.</div>
                )}
              </div>
              {result.recordId && history.some((h) => h.id === result.recordId) && !running && (
                <button
                  type="button"
                  className="t-btn"
                  disabled={!!job}
                  onClick={() => {
                    const rec = history.find((h) => h.id === result.recordId);
                    if (rec) onRerun(rec);
                  }}
                >
                  <RotateCcw className="w-3 h-3" />
                  Re-run
                </button>
              )}
              {result.added ? (
                <span className="text-[11.5px] text-zinc-400">Added to the case</span>
              ) : (
                <button
                  type="button"
                  className="t-btn t-btn-primary"
                  disabled={result.hits === 0 || !projectData || !!otherCase}
                  onClick={() => onReview(result.batch)}
                >
                  Review results
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {(log.length > 0 || settingUp || running) && (
        <ToolLog
          key={`${state.logOf}:${state.runId ?? state.startedAt}`}
          tool={spec.id}
          title={state.logOf === 'run' ? 'Output' : 'Installation log'}
          lines={log}
          live={settingUp || running}
        />
      )}

      {history.length > 0 && (
        <section className="space-y-2">
          <div className="t-label">Previous runs in this case ({history.length})</div>
          <ToolRunsList
            runs={history}
            showTool={false}
            isBusy={isToolBusy}
            isInstalled={isToolInstalled}
            onReview={onReview}
            onRerun={onRerun}
            onDelete={onDeleteRun}
          />
        </section>
      )}

      <div className="text-[11px] text-zinc-500 leading-relaxed">
        {systemTool ? (
          <>
            Runs your system <span className="font-mono text-zinc-400">{spec.system?.bin}</span> executable offline against the chosen file, with no
            network access. Findings are added as <span className="text-zinc-400">Candidate</span> records tagged with the tool name after your review.
          </>
        ) : (
          <>
            Installed into an isolated Python environment inside TRACE&apos;s data folder; uninstalling removes it completely. The tool contacts the
            listed services from your computer. Findings are added as <span className="text-zinc-400">Candidate</span> links tagged with the tool
            name, with the original output kept as provenance.
          </>
        )}
      </div>
    </div>
  );
};

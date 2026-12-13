import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, Download, ExternalLink, Play, Square, Trash2 } from 'lucide-react';
import type { Entity, ProjectData } from '@/types';
import type { ImportBatch } from '@/services/import/types';
import type { ToolSpec } from '@/services/tools/catalog';
import type { ToolState } from '@/services/tools/toolStore';
import { EntityIcon, getEntityTypeColor } from '@/components/common/EntityIcon';
import { Select } from '@/components/common/Select';
import { InstallProgress, Notice, ToolLogo } from './parts';
import { ToolLog } from './ToolLog';

interface ToolPanelProps {
  spec: ToolSpec;
  desktop: boolean;
  pythonFound: boolean;
  installed?: { installed: boolean; version?: string };
  /** Newer version, when the user has checked for updates. */
  newVersion?: string;
  state: ToolState;
  projectData: ProjectData | null;
  selectedEntityId?: string | null;
  caseName: (id: string) => string;
  onBack: () => void;
  onInstall: () => void;
  onUpdate: () => void;
  onUninstall: () => void;
  onRun: (value: string, entity?: Entity) => void;
  onCancel: () => void;
  onReview: (batch: ImportBatch) => void;
}

export const ToolPanel: React.FC<ToolPanelProps> = ({
  spec,
  desktop,
  pythonFound,
  installed,
  newVersion,
  state,
  projectData,
  selectedEntityId,
  caseName,
  onBack,
  onInstall,
  onUpdate,
  onUninstall,
  onRun,
  onCancel,
  onReview,
}) => {
  const candidates = useMemo(
    () => (projectData?.entities || []).filter((e) => spec.input.entityTypes.includes(e.type)).sort((a, b) => a.name.localeCompare(b.name)),
    [projectData, spec],
  );
  const preselected = candidates.find((e) => e.id === selectedEntityId);
  const [entityId, setEntityId] = useState<string>(preselected?.id ?? '');
  const [value, setValue] = useState<string>(preselected ? preselected.name.replace(/^@/, '') : '');
  const [confirmUninstall, setConfirmUninstall] = useState(false);

  const entity = candidates.find((e) => e.id === entityId);
  const { job, log, error, result } = state;
  const isInstalled = !!installed?.installed;
  const running = job === 'run';
  const settingUp = job === 'install' || job === 'update';
  const otherCase = result?.caseId && result.caseId !== projectData?.project.id ? result.caseId : undefined;
  const newEntity = spec.input.kind === 'username' ? 'account' : spec.input.kind;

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
            <span>pip: <span className="font-mono">{spec.pip.package}</span></span>
            <span>{spec.durationHint}</span>
            <a href={spec.homepage} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[var(--t-accent)] hover:underline">
              Project page <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!desktop ? (
            <span className="text-[11px] text-zinc-500">Desktop app only</span>
          ) : isInstalled ? (
            <>
              {newVersion && (
                <button type="button" className="t-btn" disabled={!!job} onClick={onUpdate}>
                  Update to {newVersion}
                </button>
              )}
              <button
                type="button"
                className={`t-btn ${confirmUninstall ? '!text-rose-300 !border-rose-500/50' : ''}`}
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

      {desktop && !pythonFound && !isInstalled && (
        <Notice>
          Python was not found on this computer. Installing will first download a portable Python 3.12 for TRACE (about 25 MB, checksum-verified,
          no admin rights, stored in TRACE's data folder).
        </Notice>
      )}
      {settingUp && <InstallProgress log={log} startedAt={state.startedAt} />}
      {error && <Notice tone="error">{error.message}</Notice>}

      {isInstalled && (
        <div className="rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)]">
          <div className="px-3 py-2.5 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 min-w-[220px] flex-1">
              <span className="text-[11px] text-zinc-500">Case entity</span>
              <Select
                className="t-input"
                value={entityId}
                onChange={(e) => {
                  setEntityId(e.target.value);
                  const ent = candidates.find((c) => c.id === e.target.value);
                  if (ent) setValue(ent.name.replace(/^@/, ''));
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
            <label className="flex flex-col gap-1 min-w-[200px] flex-1">
              <span className="text-[11px] text-zinc-500">{spec.input.label}</span>
              <input
                className="t-input font-mono"
                value={value}
                placeholder={spec.input.placeholder}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !job && value.trim() && onRun(value, entity)}
                disabled={running}
                spellCheck={false}
              />
            </label>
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
          {entity && (
            <div className="px-3 pb-2 -mt-1 text-[11px] text-zinc-500 flex items-center gap-1.5">
              Results will be linked to
              <span style={{ color: getEntityTypeColor(entity.type) }} className="inline-flex">
                <EntityIcon type={entity.type} className="w-3 h-3" />
              </span>
              <span className="text-zinc-300">{entity.name}</span>
            </div>
          )}
          {running && <div className="px-3 pb-2 text-[11px] text-zinc-500">You can work in other tabs. The run continues and its results wait here.</div>}
          {result && (
            <div className="px-3 py-2 border-t border-[var(--t-border-subtle)] flex items-center gap-2">
              {result.outcome === 'done' ? <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />}
              <div className="flex-1 min-w-0">
                <div className="text-zinc-300 truncate">
                  <span className="font-mono text-zinc-400">{result.value}</span> · {result.summary}
                </div>
                {otherCase && result.hits > 0 && <div className="text-[11px] text-amber-400">Run for “{caseName(otherCase)}”. Open that case to add the results.</div>}
              </div>
              {result.added ? (
                <span className="text-[11.5px] text-zinc-400">Added to the case</span>
              ) : (
                <button type="button" className="t-btn t-btn-primary" disabled={result.hits === 0 || !projectData || !!otherCase} onClick={() => onReview(result.batch)}>
                  Review results
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {(log.length > 0 || settingUp || running) && (
        <ToolLog key={`${state.logOf}:${state.runId}`} tool={spec.id} title={state.logOf === 'run' ? 'Output' : 'Installation log'} lines={log} live={settingUp || running} />
      )}

      <div className="text-[11px] text-zinc-500 leading-relaxed">
        Installed into an isolated Python environment inside TRACE's data folder; uninstalling removes it completely. The tool contacts the
        listed websites from your computer. Findings are added as <span className="text-zinc-400">Candidate</span> links tagged with the tool name, with the
        original output line kept as provenance.
      </div>
    </div>
  );
};

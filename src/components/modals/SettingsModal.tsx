import React, { useEffect, useId, useRef, useState } from 'react';
import { useDialogA11y } from '@/components/common/Dialog';
import { showInFileManager } from '@/utils/fileManager';
import {
  X,
  Folder,
  FolderOpen,
  Download,
  RefreshCw,
  Trash2,
  Keyboard,
  Loader2,
  ExternalLink,
  SlidersHorizontal,
  HardDrive,
  Network as NetworkIcon,
  Info,
} from 'lucide-react';
import { ReleaseNotes } from '@/components/common/ReleaseNotes';
import { Toggle } from '@/components/common/Toggle';
import { Row, Section } from '@/components/common/SettingsParts';
import { NetworkSection } from './NetworkSection';
import { usePreferences, setPreferences } from '@/services/preferences';
import { useReleaseNotes } from '@/services/updates/useReleaseNotes';
import type { ProjectSummary, StorageUsage, Workspace } from '@/types';
import { GRAPH_LAYOUTS } from '@/features/graph/GraphLayoutSwitch';
import { formatBytes } from '@/utils/format';
import type { ScrollMode } from '@/utils/wheelGestures';
import { useTheme, type ThemeMode } from '@/services/theme';
import { checkForUpdates, RELEASES_PAGE_URL, type UpdateCheckResult } from '@/services/updates/updateChecker';

type SettingsTab = 'general' | 'files' | 'network' | 'about';
const SETTINGS_TABS: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }>; desktopOnly?: boolean }[] = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'files', label: 'Files & storage', icon: HardDrive },
  { id: 'network', label: 'Network & keys', icon: NetworkIcon, desktopOnly: true },
  { id: 'about', label: 'About & updates', icon: Info },
];

const GRAPH_SCROLL: { id: ScrollMode; label: string; title: string }[] = [
  { id: 'auto', label: 'Auto', title: 'Two fingers on a trackpad move the graph, a mouse wheel zooms' },
  { id: 'pan', label: 'Pan', title: 'Scrolling always moves the graph; pinch or Cmd/Ctrl + scroll zooms' },
  { id: 'zoom', label: 'Zoom', title: 'Scrolling always zooms; drag the canvas or hold Shift to move' },
];

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspace?: Workspace | null;
  activeProjectId?: string;
  isDesktop?: boolean;
  onSelectDirectory?: () => void;
  onOpenInExplorer?: (projectId?: string) => void;
  onExportZip: () => void;
  onRebuildIndex: () => void;
  onOpenShortcuts: () => void;
  /** Opens History & backups for the active case. */
  onOpenHistory?: () => void;
  /** Changes whenever cases are added or removed, so the usage numbers refresh. */
  projectsVersion?: ProjectSummary[];
  loadStorageUsage?: () => Promise<StorageUsage>;
  /** Opens the delete confirmation for a case. */
  onDeleteProject?: (projectId: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  workspace,
  activeProjectId,
  isDesktop = false,
  onSelectDirectory,
  onOpenInExplorer,
  onExportZip,
  onRebuildIndex,
  onOpenShortcuts,
  onOpenHistory,
  projectsVersion,
  loadStorageUsage,
  onDeleteProject,
}) => {
  const [resetConfirm, setResetConfirm] = useState(false);
  const { mode: themeMode, setMode: setThemeMode } = useTheme();
  const { autosave, graphLayout, hoverGlow, graphScroll } = usePreferences();
  const [tab, setTab] = useState<SettingsTab>('general');
  const [updateState, setUpdateState] = useState<'idle' | 'checking'>('idle');
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);

  const handleCheckForUpdates = async () => {
    if (updateState === 'checking') return;
    setUpdateState('checking');
    setUpdateResult(null);
    // Non-blocking: the dialog and app stay interactive while this resolves.
    const result = await checkForUpdates(__APP_VERSION__);
    setUpdateResult(result);
    setUpdateState('idle');
  };

  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  useDialogA11y(isOpen, onClose, dialogRef);

  if (!isOpen) return null;

  const handleClearData = () => {
    if (!resetConfirm) {
      setResetConfirm(true);
      return;
    }
    localStorage.clear();
    window.location.reload();
  };

  const storagePath = workspace?.workspacePath || workspace?.name || '~/Documents/trace';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-6 bg-[var(--t-overlay)]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        tabIndex={-1}
        className="t-dialog-enter bg-[var(--t-panel)] border border-[var(--t-border-strong)] rounded-[4px] w-full max-w-[760px] shadow-popover flex flex-col max-h-[85vh] overflow-hidden text-[12px] outline-none"
      >
        {/* Header */}
        <div className="h-[48px] shrink-0 flex items-center justify-between pl-5 pr-3 border-b border-[var(--t-border)]">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[13px] font-semibold text-zinc-100 leading-tight">Application Settings</h2>
            <p id={subtitleId} className="text-[11px] text-zinc-500 leading-tight mt-0.5">Appearance, saving, files, network and updates</p>
          </div>
          <button type="button" onClick={onClose} className="t-icon-btn" title="Close  (Esc)" aria-label="Close settings">
            <X />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex">
        <nav aria-label="Settings sections" className="w-[168px] shrink-0 border-r border-[var(--t-border)] py-2 overflow-y-auto">
          {SETTINGS_TABS.filter((t) => !t.desktopOnly || isDesktop).map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => setTab(t.id)}
              className={`w-full text-left px-4 h-[30px] flex items-center gap-2 text-[12px] ${tab === t.id ? 'bg-[var(--t-active)] text-zinc-100 border-l-2 border-[var(--t-accent)] pl-[14px]' : 'text-zinc-400 hover:text-zinc-100 hover:bg-[var(--t-hover)]'}`}
            >
              <t.icon className="w-3.5 h-3.5 opacity-70" />
              {t.label}
            </button>
          ))}
        </nav>
        <div className="flex-1 min-w-0 overflow-y-auto px-5 py-4 space-y-5">
{tab === 'files' && (
<>
          <Section title="Workspace & File System">
            <Row
              label={isDesktop ? 'Working directory' : 'Browser offline storage'}
              description={isDesktop ? 'Folder where case Markdown files are stored' : 'Cases are stored in this browser profile'}
              stacked
            >
              <div
                className="h-[26px] px-2.5 flex items-center rounded-[3px] bg-[var(--t-bg)] border border-[var(--t-border)] font-mono text-[11px] text-zinc-400 truncate select-all"
                title={storagePath}
              >
                {storagePath}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {isDesktop && onSelectDirectory && (
                  <button type="button" onClick={onSelectDirectory} className="t-btn">
                    <Folder className="w-3.5 h-3.5 opacity-70" />
                    Change folder
                  </button>
                )}
                {onOpenInExplorer && (
                  <button type="button" onClick={() => onOpenInExplorer(activeProjectId)} className="t-btn">
                    <FolderOpen className="w-3.5 h-3.5 opacity-70" />
                    {isDesktop ? showInFileManager() : 'Download project files'}
                  </button>
                )}
              </div>
            </Row>
            <Row label="Export project" description="Canonical Markdown structure as a .zip archive">
              <button type="button" onClick={onExportZip} className="t-btn" disabled={!activeProjectId}>
                <Download className="w-3.5 h-3.5 opacity-70" />
                Export .zip
              </button>
            </Row>
            <Row label="Search index" description="Rebuild the SQLite full-text index from Markdown files">
              <button type="button" onClick={onRebuildIndex} className="t-btn" disabled={!activeProjectId}>
                <RefreshCw className="w-3.5 h-3.5 opacity-70" />
                Rebuild index
              </button>
            </Row>
          </Section>

          {loadStorageUsage && (
            <StorageSection isOpen={isOpen} version={projectsVersion} load={loadStorageUsage} activeProjectId={activeProjectId} onDeleteProject={onDeleteProject} />
          )}
</>
)}

{tab === 'general' && (
<>
          <Section title="Appearance">
            <Row label="Theme" description="Follow the system setting, or always use light or dark">
              <div role="radiogroup" aria-label="Theme" className="flex items-stretch h-[24px] border border-[var(--t-border)] rounded-[3px] overflow-hidden">
                {([
                  { id: 'system', label: 'System' },
                  { id: 'light', label: 'Light' },
                  { id: 'dark', label: 'Dark' },
                ] as { id: ThemeMode; label: string }[]).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={themeMode === t.id}
                    onClick={() => setThemeMode(t.id)}
                    className={`px-3 text-[11.5px] border-l border-[var(--t-border)] first:border-l-0 ${
                      themeMode === t.id ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200 hover:bg-[var(--t-hover)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </Row>
          </Section>

          <Section title="Saving">
            <Row label="Autosave" description="Save edits a moment after you stop typing. Turn off to save only with the Save button.">
              <Toggle on={autosave} onClick={() => setPreferences({ autosave: !autosave })} />
            </Row>
            {isDesktop && (
              <Row label="Versions and backups" description="Every case keeps a version history and rolling backups.">
                <button type="button" className="t-btn" disabled={!activeProjectId} onClick={onOpenHistory} title={activeProjectId ? undefined : 'Open a case first'}>
                  Open…
                </button>
              </Row>
            )}
          </Section>
</>
)}

{tab === 'network' && isDesktop && <NetworkSection isOpen={isOpen} />}

{tab === 'general' && (
<>
          <Section title="Graph">
            <Row label="Glow on hover" description="Soft circular highlight around the hovered node">
              <Toggle on={hoverGlow} onClick={() => setPreferences({ hoverGlow: !hoverGlow })} />
            </Row>
            <Row label="Scroll on graph" description="Auto: a trackpad moves the graph, a mouse wheel zooms">
              <div className="flex items-stretch h-[24px] border border-[var(--t-border)] rounded-[3px] overflow-hidden">
                {GRAPH_SCROLL.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    title={m.title}
                    aria-pressed={graphScroll === m.id}
                    onClick={() => setPreferences({ graphScroll: m.id })}
                    className={`px-3 text-[11.5px] border-l border-[var(--t-border)] first:border-l-0 ${
                      graphScroll === m.id ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200 hover:bg-[var(--t-hover)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </Row>
            <Row label="Default graph layout" description="For cases whose nodes have no saved positions">
              <div className="flex items-stretch h-[24px] border border-[var(--t-border)] rounded-[3px] overflow-hidden">
                {GRAPH_LAYOUTS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    title={l.title}
                    aria-pressed={graphLayout === l.id}
                    onClick={() => setPreferences({ graphLayout: l.id })}
                    className={`px-3 text-[11.5px] border-l border-[var(--t-border)] first:border-l-0 ${
                      graphLayout === l.id ? 'bg-[var(--t-active)] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200 hover:bg-[var(--t-hover)]'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </Row>
          </Section>

          <Section title="Keyboard & Navigation">
            <Row label="Keyboard shortcuts" description="All hotkeys in one sheet">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenShortcuts();
                }}
                className="t-btn"
              >
                <Keyboard className="w-3.5 h-3.5 opacity-70" />
                View shortcuts
                <span className="t-kbd ml-0.5">?</span>
              </button>
            </Row>
          </Section>

</>
)}

{tab === 'about' && (
<>
          <Section title="About & Updates">
            <Row label="Trace" description={`Installed version ${__APP_VERSION__}`}>
              <button type="button" onClick={handleCheckForUpdates} className="t-btn" disabled={updateState === 'checking'}>
                {updateState === 'checking' ? (
                  <Loader2 className="w-3.5 h-3.5 opacity-70 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 opacity-70" />
                )}
                {updateState === 'checking' ? 'Checking…' : 'Check for Updates'}
              </button>
            </Row>
            {updateResult && <UpdateResultRow result={updateResult} />}
          </Section>

          <ChangelogSection />

          <Section title="Danger Zone" danger>
            <Row label="Reset local application data" description="Clears local storage and re-seeds the sample project. Cannot be undone.">
              <button
                type="button"
                onClick={handleClearData}
                className={`t-btn ${resetConfirm ? '!bg-rose-500/80 !border-rose-500/80 !text-on-accent' : '!text-rose-400 hover:!border-rose-500/50'}`}
              >
                <Trash2 className="w-3.5 h-3.5 opacity-80" />
                {resetConfirm ? 'Click again to confirm' : 'Reset storage'}
              </button>
            </Row>
          </Section>
</>
)}
        </div>
        </div>

        {/* Footer */}
        <div className="h-[48px] shrink-0 px-5 border-t border-[var(--t-border)] flex items-center justify-between gap-4">
          <div className="min-w-0 flex items-baseline gap-2 select-text">
            <span className="text-[12px] font-semibold text-zinc-300 shrink-0">Trace</span>
            <span className="text-[10.5px] font-mono text-zinc-500 shrink-0">{__APP_VERSION__}</span>
            {isDesktop && (
              <span className="text-[10.5px] font-mono text-zinc-600 truncate select-text" title={`Build ID (UTC time – commit)\n${__BUILD_ID__}`}>
                build {__BUILD_ID__}
              </span>
            )}
          </div>
          <button type="button" onClick={onClose} className="t-btn t-btn-primary !px-4 shrink-0">
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

/** How much space TRACE's data takes, with one row per case and a delete action. */
const StorageSection: React.FC<{
  isOpen: boolean;
  version?: ProjectSummary[];
  load: () => Promise<StorageUsage>;
  activeProjectId?: string;
  onDeleteProject?: (id: string) => void;
}> = ({ isOpen, version, load, activeProjectId, onDeleteProject }) => {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    load()
      .then((u) => alive && (setUsage(u), setError('')))
      .catch(() => alive && setError('Could not measure storage.'));
    return () => {
      alive = false;
    };
  }, [isOpen, version, load]);

  const parts: { label: string; bytes: number }[] = usage
    ? [
        { label: 'Investigations', bytes: usage.projectsBytes },
        ...(usage.kind === 'disk'
          ? [
              { label: 'Installed tools', bytes: usage.toolsBytes },
              { label: 'Portable Python', bytes: usage.pythonBytes },
              { label: 'Removed, kept on disk', bytes: usage.removedBytes },
              { label: 'Versions & backups', bytes: usage.safetyBytes ?? 0 },
            ]
          : [{ label: 'Settings & other', bytes: Math.max(0, usage.totalBytes - usage.projectsBytes) }]),
      ].filter((p) => p.bytes > 0 || p.label === 'Investigations')
    : [];
  const total = Math.max(1, usage?.totalBytes ?? 1);
  const COLORS = ['bg-[var(--t-accent)]', 'bg-[#739cc0]', 'bg-[#b5a2d4]', 'bg-[#c6a463]'];

  return (
    <Section title="Storage">
      {error && <div className="px-4 py-3 text-[11.5px] text-amber-400">{error}</div>}
      {usage && (
        <>
          <div className="px-4 py-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[12px] font-medium text-zinc-200">TRACE data</span>
              <span className="font-mono text-[12px] text-zinc-100 tabular-nums">{formatBytes(usage.totalBytes)}</span>
            </div>
            <div className="mt-2 h-[6px] rounded-full bg-[var(--t-bg)] overflow-hidden flex">
              {parts.map((p, i) => (
                <div key={p.label} className={COLORS[i % COLORS.length]} style={{ width: `${(p.bytes / total) * 100}%` }} title={`${p.label}: ${formatBytes(p.bytes)}`} />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-[11.5px]">
              {parts.map((p, i) => (
                <div key={p.label} className="flex items-center gap-2 min-w-0">
                  <span className={`w-2 h-2 rounded-[2px] shrink-0 ${COLORS[i % COLORS.length]}`} />
                  <span className="text-zinc-400 truncate flex-1">{p.label}</span>
                  <span className="font-mono text-zinc-300 tabular-nums">{formatBytes(p.bytes)}</span>
                </div>
              ))}
            </div>
            {usage.kind === 'browser' && (
              <div className="mt-2 text-[11px] text-zinc-500">
                Browsers usually allow only 5–10 MB here. Export the cases you want to keep; the desktop app stores them as files without this limit.
              </div>
            )}
          </div>
          <div className="px-4 py-2 border-t border-[var(--t-border)] text-[10px] uppercase tracking-wider text-zinc-600">Investigations</div>
          {usage.projects.length === 0 && <div className="px-4 pb-3 text-[11.5px] text-zinc-600">No investigations.</div>}
          {usage.projects.map((p) => (
            <div key={p.id} className="px-4 h-[34px] flex items-center gap-3 border-t border-[var(--t-border)] first:border-t-0">
              <span className="flex-1 min-w-0 truncate text-[12px] text-zinc-200" title={p.id}>
                {p.name}
                {p.id === activeProjectId && <span className="ml-2 text-[10px] text-[var(--t-accent)]">open</span>}
              </span>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums">{formatBytes(p.bytes)}</span>
              {onDeleteProject && (
                <button type="button" className="t-icon-btn !w-6 !h-6 hover:!text-rose-400" title={`Remove "${p.name}"…`} onClick={() => onDeleteProject(p.id)}>
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
          <div className="px-4 py-2 border-t border-[var(--t-border)] text-[11px] text-zinc-600 font-mono truncate" title={usage.location}>
            {usage.location}
          </div>
        </>
      )}
      {!usage && !error && <div className="px-4 py-3 text-[11.5px] text-zinc-500">Measuring…</div>}
    </Section>
  );
};

/** Release notes of the installed version, straight from its GitHub release (cached for offline use). */
const ChangelogSection: React.FC = () => {
  const { state, reload } = useReleaseNotes(__APP_VERSION__);
  const release = state.status === 'ok' ? state.release : state.status === 'loading' ? state.cached : null;
  return (
    <Section title={`Changelog · ${__APP_VERSION__}`}>
      <div className="px-4 py-3 text-[11.5px]">
        {release ? (
          <>
            <div className="flex items-center gap-2 mb-2">
              <span className="text-zinc-100 font-medium truncate">{release.name}</span>
              {release.prerelease && <span className="t-kbd !text-[10px]">pre-release</span>}
              <span className="text-zinc-500 font-mono text-[10.5px]">{release.publishedAt.slice(0, 10)}</span>
              <div className="flex-1" />
              <a href={release.url} target="_blank" rel="noopener noreferrer" className="t-btn shrink-0">
                <ExternalLink className="w-3.5 h-3.5 opacity-70" />
                GitHub
              </a>
            </div>
            {release.notes.trim() ? (
              <ReleaseNotes markdown={release.notes} className="max-h-[240px] overflow-y-auto rounded-[3px] border border-[var(--t-border)] bg-[var(--t-bg)] px-3 py-2" />
            ) : (
              <div className="text-zinc-500">This release has no written notes.</div>
            )}
          </>
        ) : state.status === 'loading' ? (
          <div className="flex items-center gap-2 text-zinc-500">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Loading release notes…
          </div>
        ) : state.status === 'not-found' ? (
          <div className="text-zinc-500">
            No release notes are published for {__APP_VERSION__} yet — this is probably a local or unreleased build.{' '}
            <a href={RELEASES_PAGE_URL} target="_blank" rel="noopener noreferrer" className="text-[var(--t-accent)] hover:underline">
              All releases
            </a>
          </div>
        ) : (
          <div>
            <div className="text-amber-400">Could not load the changelog</div>
            <div className="text-zinc-500 mt-0.5">{state.status === 'error' ? state.message : ''}</div>
            <button type="button" className="t-btn mt-2" onClick={reload}>
              <RefreshCw className="w-3.5 h-3.5 opacity-70" />
              Try again
            </button>
          </div>
        )}
      </div>
    </Section>
  );
};

/** Outcome of a "Check for Updates" request. Never downloads anything. */
const UpdateResultRow: React.FC<{ result: UpdateCheckResult }> = ({ result }) => {
  if (result.status === 'error') {
    return (
      <div className="px-4 py-3 text-[11.5px]" role="status">
        <div className="text-amber-400">Could not check for updates</div>
        <div className="text-zinc-500 mt-0.5">{result.message}</div>
        <a href={RELEASES_PAGE_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 mt-1.5 text-[var(--t-accent)] hover:underline">
          Open releases page <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    );
  }
  if (result.status === 'up-to-date') {
    return (
      <div className="px-4 py-3 text-[11.5px]" role="status">
        <div className="text-emerald-400">Trace is up to date.</div>
        <div className="text-zinc-500 mt-0.5">
          {result.latest ? `Latest release: ${result.latest.version}` : 'No newer release found.'}
        </div>
      </div>
    );
  }
  const { latest } = result;
  return (
    <div className="px-4 py-3 text-[11.5px]" role="status">
      <div className="flex items-center gap-2">
        <span className="text-zinc-100 font-medium">Update available: {latest.version}</span>
        {latest.prerelease && <span className="t-kbd !text-[10px]">pre-release</span>}
        <span className="text-zinc-500 font-mono text-[10.5px]">{latest.publishedAt.slice(0, 10)}</span>
        <div className="flex-1" />
        <a href={latest.url} target="_blank" rel="noopener noreferrer" className="t-btn t-btn-primary">
          <ExternalLink className="w-3.5 h-3.5" />
          View release
        </a>
      </div>
      {(window as any).electronAPI?.installedVia === 'nix' && (
        <div className="text-zinc-500 mt-1.5">
          Installed with Nix: update with <code className="font-mono">nix profile upgrade</code>, or <code className="font-mono">nix flake update</code> in the flake that pins Trace.
        </div>
      )}
      {latest.notes && <ReleaseNotes markdown={latest.notes} className="mt-2 max-h-[220px] overflow-y-auto rounded-[3px] border border-[var(--t-border)] bg-[var(--t-bg)] px-3 py-2" />}
    </div>
  );
};



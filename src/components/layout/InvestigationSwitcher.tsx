import React, { useEffect, useRef, useState } from 'react';
import { showInFileManager } from '@/utils/fileManager';
import { Check, ChevronDown, Folder, FolderOpen, Lock, Plus, Upload } from 'lucide-react';
import type { ProjectSummary } from '@/types';

interface InvestigationSwitcherProps {
  projects: ProjectSummary[];
  activeProjectId?: string;
  /** One import dialog for archives, folders and project.md (macOS desktop). */
  importOneDialog: boolean;
  isDesktop: boolean;
  onSelectProject: (id: string) => void;
  onNewProject: () => void;
  onImport: (mode: 'any' | 'zip' | 'folder') => void;
  /** Desktop only. */
  onChangeWorkingFolder?: () => void;
  onReveal: () => void;
}

/** Title-bar menu: the current case, the list of cases, and new / import / folder actions. */
export const InvestigationSwitcher: React.FC<InvestigationSwitcherProps> = ({
  projects,
  activeProjectId,
  importOneDialog,
  isDesktop,
  onSelectProject,
  onNewProject,
  onImport,
  onChangeWorkingFolder,
  onReveal,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const currentProject = projects.find((p) => p.id === activeProjectId);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', handleOutsideClick);
    return () => window.removeEventListener('pointerdown', handleOutsideClick);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative flex items-stretch shrink-0 border-r border-[var(--t-border)]"
      style={{ WebkitAppRegion: 'no-drag' as any }}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-1.5 px-2.5 max-w-[260px] text-[12px] hover:bg-[var(--t-hover)] ${
          open ? 'bg-[var(--t-hover)]' : ''
        }`}
        title={currentProject?.name}
      >
        <span className="flex items-baseline gap-1.5 min-w-0">
          <span className="t-label !text-[9.5px] shrink-0">Case</span>
          <span className="font-medium text-zinc-100 truncate">{currentProject ? currentProject.name : 'Select investigation'}</span>
        </span>
        <ChevronDown className="w-3 h-3 text-zinc-500 shrink-0" />
      </button>

      {open && (
        <div className="t-menu absolute top-full left-0 mt-px w-80 z-50">
          <div className="px-2.5 pt-1 pb-1.5 flex items-center justify-between">
            <span className="t-label">Investigations</span>
            <span className="text-[10px] text-zinc-500 font-mono">{projects.length}</span>
          </div>
          <div className="max-h-64 overflow-y-auto">
            {projects.map((p) => {
              const isActive = p.id === activeProjectId;
              return (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => {
                    onSelectProject(p.id);
                    setOpen(false);
                  }}
                  className="t-menu-item"
                >
                  <span className="w-3 shrink-0">{isActive && <Check />}</span>
                  <span className="truncate flex-1">{p.name}</span>
                  {p.locked ? (
                    <span className="text-[10px] flex items-center gap-1 opacity-70 shrink-0" title="Encrypted. Click to unlock.">
                      <Lock className="w-3 h-3" /> locked
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono opacity-60 shrink-0">{p.entityCount}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="t-menu-sep" />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onNewProject();
            }}
            className="t-menu-item"
          >
            <Plus />
            <span>New investigation…</span>
          </button>
          {importOneDialog ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onImport('any');
              }}
              className="t-menu-item"
              title="Choose a case folder, a .zip archive or a project.md file"
            >
              <Upload />
              <span>Import investigation…</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onImport('zip');
                }}
                className="t-menu-item"
                title="Open a case archive (.zip) exported from TRACE"
              >
                <Upload />
                <span>Import investigation (.zip)…</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onImport('folder');
                }}
                className="t-menu-item"
                title="Open a case folder that contains project.md"
              >
                <Folder />
                <span>Import investigation folder…</span>
              </button>
            </>
          )}
          {onChangeWorkingFolder && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onChangeWorkingFolder?.();
              }}
              className="t-menu-item"
            >
              <Folder />
              <span>Choose working folder…</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onReveal();
            }}
            className="t-menu-item"
          >
            <FolderOpen />
            <span>{isDesktop ? showInFileManager() : 'Download project files'}</span>
          </button>
        </div>
      )}
    </div>
  );
};

import React from 'react';

interface WorkspaceStartProps {
  importOneDialog: boolean;
  onOpenGraph: () => void;
  onOpenOverview: () => void;
  onOpenSearch: () => void;
  onOpenPalette: () => void;
  onNewEntity: () => void;
  onNewRelationship: () => void;
  onNewProject: () => void;
  onImport: (mode: 'any' | 'zip' | 'folder') => void;
}

/** Shown in the workspace when every tab is closed: ways to open a view or create something. */
export const WorkspaceStart: React.FC<WorkspaceStartProps> = ({
  importOneDialog,
  onOpenGraph,
  onOpenOverview,
  onOpenSearch,
  onOpenPalette,
  onNewEntity,
  onNewRelationship,
  onNewProject,
  onImport,
}) => (
      <div className="absolute inset-0 flex items-center justify-center bg-[var(--t-bg)]">
        <div className="w-[300px] text-[12px]">
          <div className="t-label mb-2 px-2">Open</div>
          {[
            { label: 'Graph', hint: '⌘G', run: onOpenGraph },
            { label: 'Case brief', hint: '⌘O', run: onOpenOverview },
            { label: 'Full-text search', hint: '⌘F', run: onOpenSearch },
            { label: 'Go to anything…', hint: '⌘K', run: onOpenPalette },
          ].map((a) => (
            <button key={a.label} type="button" onClick={a.run} className="t-row w-full !h-[26px] !px-2 justify-between rounded-[3px]">
              <span>{a.label}</span>
              <span className="t-kbd">{a.hint}</span>
            </button>
          ))}
          <div className="t-label mt-4 mb-2 px-2">Create</div>
          {[
            { label: 'New entity…', run: onNewEntity },
            { label: 'New relationship…', run: onNewRelationship },
            { label: 'New investigation…', run: onNewProject },
            { label: importOneDialog ? 'Import investigation…' : 'Import investigation (.zip)…', run: () => onImport(importOneDialog ? 'any' : 'zip') },
            ...(importOneDialog ? [] : [{ label: 'Import investigation folder…', run: () => onImport('folder') }]),
          ].map((a) => (
            <button key={a.label} type="button" onClick={a.run} className="t-row w-full !h-[26px] !px-2 rounded-[3px]">
              {a.label}
            </button>
          ))}
        </div>
      </div>
);

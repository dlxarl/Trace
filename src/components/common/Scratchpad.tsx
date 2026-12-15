import React, { lazy, Suspense, useState } from 'react';
import { ExternalLink, Maximize2, Minimize2, NotebookPen, ScanText, X } from 'lucide-react';
import type { Note } from '@/types';
import { useScratchText } from '@/hooks/useScratchText';
import { draftKey } from '@/services/drafts';
import { currentPlatform } from '@/utils/fileManager';

// Loaded when the scratchpad is first opened, so the editor does not slow down the start.
const LiveMarkdown = lazy(() => import('./LiveMarkdown'));

export const SCRATCH_ID = 'scratchpad';

/** Body of the scratchpad note as plain text ("" when it does not exist yet). */
export const scratchText = (notes: Note[]): string => notes.find((n) => n.id === SCRATCH_ID)?.markdownBody ?? '';
export const countLines = (text: string): number => text.split('\n').filter((l) => l.trim()).length;

interface Props {
  projectId: string;
  notes: Note[];
  onSave: (text: string) => Promise<void>;
  onExtract: (text: string) => void;
  onOpenAsNote: () => void;
  onOpenWikilink: (target: string) => void;
}

type View = 'closed' | 'small' | 'full';

/**
 * A floating place for quick captures. The text is stored in the case as the
 * note “scratchpad”, so it is covered by history, backups and encryption like
 * everything else.
 */
export const Scratchpad: React.FC<Props> = (props) => {
  const [view, setView] = useState<View>('closed');
  // One panel per case: leaving a case saves its text there and starts the next one clean.
  return <ScratchpadPanel key={props.projectId} {...props} view={view} setView={setView} />;
};

const ScratchpadPanel: React.FC<Props & { view: View; setView: (v: View) => void }> = ({ projectId, notes, onSave, onExtract, onOpenAsNote, onOpenWikilink, view, setView }) => {
  const { text, change, flush } = useScratchText(draftKey(projectId, 'scratchpad', SCRATCH_ID), scratchText(notes), onSave);
  const full = view === 'full';
  const lines = countLines(text);
  const shortcut = currentPlatform() === 'darwin' ? '⌘⇧F' : 'Ctrl+Shift+F';

  const close = () => {
    flush();
    setView('closed');
  };
  /** Leaves the scratchpad for another view of the case. */
  const leave = (action: () => void) => {
    flush();
    if (full) setView('small');
    action();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setView(full ? 'small' : 'full');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (full) setView('small');
      else close();
    } else if (full && e.key === 'Tab') {
      // Full screen covers the app, so focus stays inside.
      const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), [contenteditable="true"]')];
      const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
      }
    } else if (mod && !e.defaultPrevented) {
      return; // not used by the text field: app-wide shortcuts keep working
    }
    // Typing must not trigger single-key shortcuts of the graph behind.
    e.stopPropagation();
  };

  return (
    <div className="fixed right-4 bottom-[34px] z-[60] flex flex-col items-end gap-2 pointer-events-none">
      {view !== 'closed' && (
        <div
          role="dialog"
          aria-label="Scratchpad"
          aria-modal={full}
          onKeyDown={onKeyDown}
          className={`pointer-events-auto bg-[var(--t-panel)] text-[12px] flex flex-col ${
            full ? 'fixed inset-x-0 top-[30px] bottom-[22px]' : 'w-[340px] rounded-[6px] border border-[var(--t-border-strong)] shadow-popover overflow-hidden'
          }`}
        >
          <div className="h-[30px] shrink-0 flex items-center gap-2 pl-3 pr-1.5 border-b border-[var(--t-border)]">
            <span className="font-semibold text-zinc-100">Scratchpad</span>
            <span className="text-[10.5px] text-zinc-600">Markdown · saved with the case</span>
            <div className="flex-1" />
            <button
              type="button"
              className="t-icon-btn"
              onClick={() => setView(full ? 'small' : 'full')}
              title={full ? `Back to small window (${shortcut})` : `Full screen (${shortcut})`}
              aria-label={full ? 'Back to small window' : 'Full screen'}
            >
              {full ? <Minimize2 /> : <Maximize2 />}
            </button>
            <button type="button" className="t-icon-btn" onClick={close} title="Close" aria-label="Close scratchpad">
              <X />
            </button>
          </div>
          <div className={`min-h-0 bg-[var(--t-bg)] border-b border-[var(--t-border)] ${full ? 'flex-1 lm-full' : 'h-[220px]'}`}>
            <Suspense fallback={<div className="p-2.5 text-zinc-600">Loading…</div>}>
              <LiveMarkdown
                autoFocus
                value={text}
                onChange={change}
                label="Scratchpad text"
                placeholder="Jot down handles, numbers, links, ideas… Markdown works."
                onOpenWikilink={(target) => leave(() => onOpenWikilink(target))}
                className="h-full"
              />
            </Suspense>
          </div>
          <div className="shrink-0 flex items-center gap-1.5 p-1.5">
            <button
              type="button"
              className="t-btn"
              disabled={!text.trim()}
              onClick={() => leave(() => onExtract(text))}
              title="List emails, domains, phones and handles in this text and review them before adding"
            >
              <ScanText className="w-3 h-3" />
              Find entities
            </button>
            <button type="button" className="t-btn" disabled={!text.trim()} onClick={() => leave(onOpenAsNote)} title="Open it in the note editor">
              <ExternalLink className="w-3 h-3" />
              Open as note
            </button>
            <div className="flex-1" />
            <button type="button" className="t-btn" disabled={!text} onClick={() => change('')} title="Empty the scratchpad (undo in the text brings it back)">
              Clear
            </button>
          </div>
        </div>
      )}
      {!full && (
        <button
          type="button"
          onClick={() => (view === 'closed' ? setView('small') : close())}
          aria-expanded={view !== 'closed'}
          title="Scratchpad: quick notes saved with the case"
          className="pointer-events-auto h-[28px] pl-2.5 pr-3 flex items-center gap-1.5 rounded-full border border-[var(--t-border-strong)] bg-[var(--t-panel)] text-zinc-300 hover:text-zinc-50 shadow-popover text-[11.5px]"
        >
          <NotebookPen className="w-3.5 h-3.5" />
          Scratchpad
          {lines > 0 && <span className="font-mono text-[10px] text-[var(--t-accent-strong)]">{lines}</span>}
        </button>
      )}
    </div>
  );
};

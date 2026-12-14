import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Dialog, DialogSection } from '@/components/common/Dialog';
import { EmptyState } from '@/components/common/EmptyState';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutItem {
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  category: string;
  items: ShortcutItem[];
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  const [query, setQuery] = useState('');
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);
  const modKey = isMac ? '⌘' : 'Ctrl';
  const delCombo = isMac ? ['⌘', '⌫'] : ['Del'];

  const shortcutGroups: ShortcutGroup[] = useMemo(
    () => [
      {
        category: 'General & Navigation',
        items: [
          { keys: [modKey, 'K'], description: 'Open Command Palette' },
          { keys: [modKey, 'G'], description: 'Open Interactive Graph' },
          { keys: [modKey, 'O'], description: 'Open Case Brief (Project Overview)' },
          { keys: [modKey, 'F'], description: 'Open Full-Text Search' },
          { keys: [modKey, ','], description: 'Open Application Settings' },
          { keys: ['?'], description: 'Open Keyboard Shortcuts' },
          { keys: [modKey, '['], description: 'Toggle left Explorer sidebar' },
          { keys: [modKey, ']'], description: 'Toggle right Inspector sidebar' },
        ],
      },
      {
        category: 'Explorer Sidebar',
        items: [
          { keys: ['←', '→'], description: 'Switch Explorer tabs, or collapse / expand entity type groups' },
          { keys: ['↑', '↓'], description: 'Move through entities, relationships, sources, notes, or bookmarks' },
          { keys: ['Home', 'End'], description: 'Jump to first or last item in the Explorer list' },
          { keys: ['Enter'], description: 'Open focused item in preview tab (or toggle group)' },
          { keys: ['Shift', 'Enter'], description: 'Open focused item as a pinned tab' },
          { keys: ['/'], description: 'Focus the Explorer filter box (↓ returns to list)' },
          { keys: ['N'], description: 'Create new record in the active Explorer section' },
          { keys: delCombo, description: 'Delete the focused record' },
        ],
      },
      {
        category: 'Records (Table & Cards)',
        items: [
          { keys: ['↑', '↓'], description: 'Move between rows or card rows (← / → also moves across cards)' },
          { keys: ['Space'], description: 'Select or deselect the focused record' },
          { keys: ['Shift', '↑ / ↓'], description: 'Extend selection across multiple records' },
          { keys: [modKey, 'A'], description: 'Select all visible records' },
          { keys: ['Esc'], description: 'Clear active record selection' },
          { keys: ['Enter'], description: 'Open the focused entity' },
          { keys: ['T'], description: 'Tag selected records (selects focused row if none checked)' },
          { keys: ['M'], description: 'Open Merge dialog for selected records' },
          { keys: ['/'], description: 'Focus the Records filter box (↓ jumps into table/cards)' },
          { keys: ['N'], description: 'Create a new entity' },
          { keys: delCombo, description: 'Delete selected records (or focused record)' },
        ],
      },
      {
        category: 'Tabs & Editors',
        items: [
          { keys: ['Click'], description: 'Open in preview tab (replaced on next click if unedited)' },
          { keys: ['Double-Click'], description: 'Keep or pin tab' },
          { keys: ['←', '→'], description: 'Cycle between open tabs when the tab bar is focused' },
          { keys: [modKey, 'S'], description: 'Save current editor or case brief immediately' },
          { keys: [modKey, 'Shift', 'F'], description: 'Toggle Scratchpad full-screen mode' },
          { keys: ['Esc'], description: 'Close topmost dialog, menu, or full-screen Scratchpad' },
        ],
      },
      {
        category: 'Interactive Graph Canvas',
        items: [
          { keys: ['Drag'], description: 'Move the canvas or a node' },
          { keys: ['S'], description: 'Lasso selection (hold Shift to add to current selection)' },
          { keys: ['I'], description: 'Focus on the selected entity and its neighborhood (Esc exits)' },
          { keys: [modKey, 'Z'], description: 'Undo node move or layout (with Shift: redo)' },
          { keys: ['Right-Click'], description: 'Open node, edge, group, or canvas context menu' },
        ],
      },
      {
        category: 'Trackpad & Mouse',
        items: [
          { keys: ['Two fingers'], description: 'Move around the graph' },
          { keys: ['Pinch'], description: 'Zoom the graph or timeline at the cursor' },
          { keys: [modKey, 'Scroll'], description: 'Zoom the graph or timeline at the cursor' },
          { keys: ['Mouse wheel'], description: 'Zoom the graph (change in Settings → Scroll on graph)' },
          { keys: ['Shift', 'Mouse wheel'], description: 'Move the graph sideways' },
        ],
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [modKey, isMac]
  );

  const q = query.trim().toLowerCase();
  const filteredGroups = useMemo(
    () =>
      shortcutGroups
        .map((g) => ({
          ...g,
          items: q
            ? g.items.filter(
                (it) =>
                  it.description.toLowerCase().includes(q) ||
                  g.category.toLowerCase().includes(q) ||
                  it.keys.some((k) => k.toLowerCase().includes(q))
              )
            : g.items,
        }))
        .filter((g) => g.items.length > 0),
    [shortcutGroups, q]
  );

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Keyboard shortcuts"
      subtitle="Navigation, Explorer, Records, editors, and graph"
      width={620}
      footer={
        <button type="button" onClick={onClose} className="t-btn">
          Close
        </button>
      }
    >
      <div className="px-3 py-2 border-b border-[var(--t-border)] bg-[var(--t-panel)] sticky top-0 z-10">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter shortcuts…"
            aria-label="Filter keyboard shortcuts"
            className="t-input !pl-7"
          />
        </div>
      </div>

      {filteredGroups.length === 0 ? (
        <EmptyState
          icon={<Search />}
          title={`No shortcuts match “${query.trim()}”`}
          actions={
            <button type="button" onClick={() => setQuery('')} className="t-btn">
              Clear filter
            </button>
          }
        />
      ) : (
        filteredGroups.map((group) => (
          <DialogSection key={group.category} title={group.category}>
            <div className="divide-y divide-[var(--t-border-subtle)]">
              {group.items.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between gap-3 px-3 py-1.5 hover:bg-[var(--t-hover)]">
                  <span className="text-[12px] text-zinc-200">{item.description}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.keys.map((k, kIdx) => (
                      <kbd key={kIdx} className="t-kbd !text-[10.5px] !px-1.5 !py-0.5 bg-[var(--t-raised)] !text-zinc-200">
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </DialogSection>
        ))
      )}
    </Dialog>
  );
};

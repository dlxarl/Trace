/** Right-click menu for a record in the explorer: open, pin, link, bookmark, copy, delete. */
import React from 'react';
import { Bookmark, Copy, ExternalLink, Hash, Pin, Share2, Trash2 } from 'lucide-react';
import type { TabType } from '@/types';

export type ExplorerItemType = 'entity' | 'relationship' | 'source' | 'note';

export interface ExplorerContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  itemType: ExplorerItemType;
  itemId: string;
  itemTitle: string;
  extra?: any;
}

interface ExplorerContextMenuProps {
  menu: ExplorerContextMenuState;
  onClose: () => void;
  onOpenTab: (type: TabType, targetId?: string, title?: string, options?: { isPreview?: boolean; isPinned?: boolean }) => void;
  onCreateRelationship: (sourceEntityId?: string) => void;
  onTogglePin?: (sourceId: string) => void;
  isPinned?: (sourceId: string) => boolean;
  onDeleteEntity?: (id: string) => void;
  onDeleteRelationship?: (id: string) => void;
  onDeleteSource?: (id: string) => void;
  onDeleteNote?: (id: string) => void;
}

export const ExplorerContextMenu: React.FC<ExplorerContextMenuProps> = ({
  menu,
  onClose,
  onOpenTab,
  onCreateRelationship,
  onTogglePin,
  isPinned,
  onDeleteEntity,
  onDeleteRelationship,
  onDeleteSource,
  onDeleteNote,
}) => {
  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    onClose();
  };
  return (
    <div
      data-sidebar-context-menu
      className="t-menu fixed z-[80] w-52 select-none"
      style={{
        top: `${Math.min(menu.y, window.innerHeight - 240)}px`,
        left: `${Math.min(menu.x, window.innerWidth - 220)}px`,
      }}
    >
      <div className="px-2.5 pt-1 pb-1.5 border-b border-[var(--t-border)] mb-[3px]">
        <div className="text-[10px] uppercase font-mono text-zinc-400 font-semibold truncate">
          {menu.itemType}
        </div>
        <div className="text-xs font-semibold text-white truncate">{menu.itemTitle}</div>
      </div>

      <div className="space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onOpenTab(menu.itemType, menu.itemId, menu.itemTitle, { isPreview: true });
            onClose();
          }}
          className="t-menu-item"
        >
          <ExternalLink className="w-3.5 h-3.5 text-obsidian-accent" />
          <span>Open in Preview</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenTab(menu.itemType, menu.itemId, menu.itemTitle, { isPinned: true, isPreview: false });
            onClose();
          }}
          className="t-menu-item"
        >
          <Pin className="w-3.5 h-3.5 opacity-70" />
          <span>Open & Pin Tab</span>
        </button>

        {menu.itemType === 'entity' && (
          <button
            type="button"
            onClick={() => {
              onCreateRelationship(menu.itemId);
              onClose();
            }}
            className="t-menu-item"
          >
            <Share2 className="w-3.5 h-3.5 opacity-70" />
            <span>Create Relationship...</span>
          </button>
        )}

        {menu.itemType === 'source' && onTogglePin && (
          <button
            type="button"
            onClick={() => {
              onTogglePin(menu.itemId);
              onClose();
            }}
            className="t-menu-item"
          >
            <Bookmark />
            <span>{isPinned?.(menu.itemId) ? 'Remove from Quick Access' : 'Pin to Quick Access'}</span>
          </button>
        )}

        <div className="t-menu-sep" />

        <button
          type="button"
          onClick={() => copyToClipboard(menu.itemTitle)}
          className="t-menu-item"
        >
          <Copy />
          <span>Copy Title</span>
        </button>

        <button
          type="button"
          onClick={() => copyToClipboard(menu.itemId)}
          className="t-menu-item"
        >
          <Hash />
          <span>Copy ID</span>
        </button>

        <div className="t-menu-sep" />

        <button
          type="button"
          onClick={() => {
            if (menu.itemType === 'entity') onDeleteEntity?.(menu.itemId);
            else if (menu.itemType === 'relationship') onDeleteRelationship?.(menu.itemId);
            else if (menu.itemType === 'source') onDeleteSource?.(menu.itemId);
            else if (menu.itemType === 'note') onDeleteNote?.(menu.itemId);
            onClose();
          }}
          className="t-menu-item !text-rose-400 hover:!bg-rose-500/70 hover:!text-on-accent"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete {menu.itemType}</span>
        </button>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { EntityType } from '@/types';
import { EntityIcon, getEntityTypeColor, getEntityTypeLabel } from '@/components/common/EntityIcon';

interface DroppedEntityPromptProps {
  type: EntityType;
  /** Graph coordinates where the node will be placed. */
  position: { x: number; y: number };
  onCreate: (type: EntityType, position: { x: number; y: number }, name: string) => Promise<void> | void;
  onClose: () => void;
}

/** Asks for the name of an entity dropped from the palette onto the canvas. */
export const DroppedEntityPrompt: React.FC<DroppedEntityPromptProps> = ({ type, position, onCreate, onClose }) => {
  const [name, setName] = useState('');
  return (
          <div className="fixed inset-0 z-[70] bg-[var(--t-overlay)] flex items-center justify-center p-4">
      <div className="bg-[var(--t-raised)] border border-[var(--t-border)] rounded max-w-sm w-full p-4 shadow-popover text-xs space-y-3 animate-in zoom-in-95 duration-100">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div
              className="w-6 h-6 rounded flex items-center justify-center"
              style={{
                backgroundColor: `${getEntityTypeColor(type)}25`,
                color: getEntityTypeColor(type),
                border: `1px solid ${getEntityTypeColor(type)}60`,
              }}
            >
              <EntityIcon type={type} className="w-3.5 h-3.5" />
            </div>
            <span className="font-semibold text-white capitalize text-sm">
              Add {getEntityTypeLabel(type)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onClose()}
            className="text-zinc-400 hover:text-white p-1 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onCreate(type, position, name.trim() || `New ${type}`);
            onClose();
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">
              Entity Value / Name
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                type === 'domain'
                  ? 'e.g. example.com'
                  : type === 'ip'
                  ? 'e.g. 1.1.1.1'
                  : type === 'email'
                  ? 'e.g. user@target.org'
                  : type === 'account'
                  ? 'e.g. username'
                  : 'e.g. Name'
              }
              className="w-full bg-[var(--t-hover)] border border-[var(--t-border)] focus:border-[var(--t-accent)] rounded-lg px-2.5 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end space-x-2 pt-1">
            <button
              type="button"
              onClick={() => onClose()}
              className="px-3 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 bg-obsidian-accent hover:bg-obsidian-accentHover text-on-accent font-medium rounded-lg shadow-sm transition-colors"
            >
              Place Node
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

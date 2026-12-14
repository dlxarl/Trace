import React, { useState } from 'react';
import { Dialog } from '@/components/common/Dialog';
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
  const label = getEntityTypeLabel(type);
  const color = getEntityTypeColor(type);

  return (
    <Dialog
      isOpen
      onClose={onClose}
      width={380}
      title={
        <span className="inline-flex items-center gap-2">
          <span
            className="w-4 h-4 rounded-[2px] inline-flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${color}24`, color }}
          >
            <EntityIcon type={type} className="w-3 h-3" />
          </span>
          <span>Add {label}</span>
        </span>
      }
      footer={
        <>
          <button type="button" onClick={onClose} className="t-btn">
            Cancel
          </button>
          <button type="submit" form="dropped-entity-form" className="t-btn t-btn-primary">
            Place node
          </button>
        </>
      }
    >
      <form
        id="dropped-entity-form"
        onSubmit={async (e) => {
          e.preventDefault();
          await onCreate(type, position, name.trim() || `New ${type}`);
          onClose();
        }}
        className="p-3.5 space-y-2.5"
      >
        <div>
          <label htmlFor="dropped-entity-name" className="block text-[11px] text-zinc-500 mb-1">
            Entity value or name
          </label>
          <input
            id="dropped-entity-name"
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
            className="t-input"
          />
        </div>
      </form>
    </Dialog>
  );
};

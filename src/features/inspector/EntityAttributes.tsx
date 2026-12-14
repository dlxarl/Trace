import React, { useId, useRef, useState } from 'react';
import { ExternalLink, Plus, X } from 'lucide-react';
import type { Entity } from '@/types';
import { ATTRIBUTE_PRESETS, isEditableValue, isPhotoKey, parseAttributeValue } from '@/features/entities/attributes';
import { isSafeUrl } from '@/utils/url';
import { InlineValue } from './InlineValue';

interface EntityAttributesProps {
  entity: Entity;
  /** Hide attributes that have no value yet. */
  hideEmpty: boolean;
  /** Without it the values are read-only. */
  onSave?: (entity: Entity) => void;
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === '';

/** Attribute rows of the inspector's property list: click a value to change it. Render inside a `t-kv` list. */
export const EntityAttributes: React.FC<EntityAttributesProps> = ({ entity, hideEmpty, onSave }) => {
  const attributes = entity.attributes || {};
  const rows = Object.entries(attributes).filter(([k, v]) => !isPhotoKey(k) && !(hideEmpty && isEmpty(v)));

  const set = (key: string, value: unknown) => onSave?.({ ...entity, attributes: { ...attributes, [key]: value } });
  const remove = (key: string) => {
    const { [key]: _removed, ...rest } = attributes;
    onSave?.({ ...entity, attributes: rest });
  };

  return (
    <>
      {rows.map(([key, value]) => {
        const text = isEmpty(value) ? '' : isEditableValue(value) ? String(value) : JSON.stringify(value);
        const editable = !!onSave && isEditableValue(value ?? null);
        return (
          <React.Fragment key={key}>
            <dt title={key}>{key}</dt>
            <dd className="group/attr flex items-start gap-0.5 !overflow-visible">
              <div className="flex-1 min-w-0">
                {editable ? (
                  <InlineValue value={text} label={key} onSave={(t) => set(key, parseAttributeValue(t, value))} />
                ) : (
                  <div className="truncate" title={text}>
                    {text || '—'}
                  </div>
                )}
              </div>
              {isSafeUrl(text) && (
                <a href={text} target="_blank" rel="noopener noreferrer" className="t-icon-btn !w-4 !h-4 reveal-on-row" title="Open link" aria-label={`Open ${key}`}>
                  <ExternalLink className="!w-3 !h-3" />
                </a>
              )}
              {editable && (
                <button type="button" className="t-icon-btn !w-4 !h-4 reveal-on-row hover:!text-rose-400" title={`Remove ${key}`} aria-label={`Remove ${key}`} onClick={() => remove(key)}>
                  <X className="!w-3 !h-3" />
                </button>
              )}
            </dd>
          </React.Fragment>
        );
      })}
      {onSave && <AddAttribute taken={Object.keys(attributes)} onAdd={set} />}
    </>
  );
};

/** "Add attribute" row: a name with suggestions, then a value. */
const AddAttribute: React.FC<{ taken: string[]; onAdd: (key: string, value: string) => void }> = ({ taken, onAdd }) => {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const valueRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const name = key.trim();
  const exists = taken.includes(name);

  const close = () => {
    setOpen(false);
    setKey('');
    setValue('');
  };
  const add = () => {
    if (!name || exists || !value.trim()) return false;
    onAdd(name, value.trim());
    close();
    return true;
  };

  if (!open) {
    return (
      <div className="col-span-2 py-[3px]">
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-[11.5px] text-zinc-500 hover:text-zinc-200">
          <Plus className="w-3 h-3" />
          Add attribute
        </button>
      </div>
    );
  }
  return (
    <div
      className="col-span-2 py-[3px]"
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        // Leaving saves a complete row and closes an untouched one; a half-filled row stays.
        if (!add() && !name && !value.trim()) close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      }}
    >
      <div className="flex gap-1">
        <input
          autoFocus
          type="text"
          list={listId}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && valueRef.current?.focus()}
          placeholder="Name"
          aria-label="Attribute name"
          aria-invalid={exists}
          spellCheck={false}
          className={`t-input !h-[20px] !px-1 !text-[11.5px] !w-[38%] shrink-0 ${exists ? '!border-rose-500/70' : ''}`}
        />
        <input
          ref={valueRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder={ATTRIBUTE_PRESETS.find((p) => p.key === name)?.placeholder ?? 'Value'}
          aria-label="Attribute value"
          spellCheck={false}
          className="t-input !h-[20px] !px-1 !text-[11.5px]"
        />
      </div>
      <datalist id={listId}>
        {ATTRIBUTE_PRESETS.filter((p) => !taken.includes(p.key)).map((p) => (
          <option key={p.key} value={p.key}>
            {p.label}
          </option>
        ))}
      </datalist>
      {exists && <div className="text-[10.5px] text-rose-400 mt-0.5">This entity already has “{name}”.</div>}
    </div>
  );
};

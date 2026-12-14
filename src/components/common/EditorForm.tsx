/** Building blocks shared by the entity, relationship, source and note editors. */
import React, { useId, useState } from 'react';
import { Save, Trash2, X } from 'lucide-react';
import { SaveBadge } from './SaveBadge';

interface EditorLayoutProps {
  id: string;
  title: React.ReactNode;
  dirty: boolean;
  canSave: boolean;
  onSave: () => void;
  onDelete: () => void;
  /** "Delete entity" etc. */
  deleteLabel: string;
  /** Picture or icon left of the title. */
  leading?: React.ReactNode;
  /** Badges next to the id. */
  meta?: React.ReactNode;
  /** Buttons before Save. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}

/** Editor page: sticky header with the record's name, Save and Delete, then sections. */
export const EditorLayout: React.FC<EditorLayoutProps> = ({ id, title, dirty, canSave, onSave, onDelete, deleteLabel, leading, meta, actions, children }) => (
  <div className="h-full flex flex-col bg-[var(--t-bg)] overflow-y-auto">
    <div className="sticky top-0 z-20 h-[40px] shrink-0 flex items-center justify-between gap-3 pl-4 pr-2 bg-[var(--t-panel)] border-b border-[var(--t-border)]">
      <div className="flex items-center gap-3 min-w-0">
        {leading}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10.5px] text-zinc-600 truncate">{id}</span>
            {meta}
            <SaveBadge dirty={dirty} />
          </div>
          <h1 className="text-[13.5px] font-semibold text-zinc-50 leading-tight truncate">{title}</h1>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {actions}
        <button type="button" onClick={onSave} disabled={!canSave} className={`t-btn ${canSave ? 't-btn-primary' : ''}`}>
          <Save className="w-3.5 h-3.5" />
          <span>Save</span>
        </button>
        <button type="button" onClick={onDelete} className="t-icon-btn hover:!text-rose-400" title={deleteLabel} aria-label={deleteLabel}>
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
    <div className="px-6 pt-1 pb-6 max-w-[980px] w-full">{children}</div>
  </div>
);

/** Titled block of an editor, separated from the previous one by a line. */
export const FormSection: React.FC<{ title: string; count?: number; actions?: React.ReactNode; children: React.ReactNode }> = ({ title, count, actions, children }) => (
  <section className="py-4 space-y-3 border-t border-[var(--t-border)] first:border-t-0">
    <div className="flex items-center justify-between gap-3 min-h-[24px]">
      <h2 className="t-label !text-zinc-400">
        {title}
        {count !== undefined && <span className="ml-1.5 font-mono text-zinc-600 tabular-nums">{count}</span>}
      </h2>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
    {children}
  </section>
);

/** Fields side by side on wide editors. */
export const FieldGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">{children}</div>
);

interface FieldProps {
  label: string;
  required?: boolean;
  hint?: React.ReactNode;
  error?: string | false;
  /** A single control gets the label's id by itself; pass a function to place it by hand. */
  children: React.ReactNode | ((id: string) => React.ReactNode);
}

/** Label, control, then an error or a hint. */
export const Field: React.FC<FieldProps> = ({ label, required, hint, error, children }) => {
  const id = useId();
  const control =
    typeof children === 'function'
      ? children(id)
      : React.isValidElement<{ id?: string }>(children) && typeof children.type !== 'symbol'
        ? React.cloneElement(children, { id })
        : children;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[11px] text-zinc-500 mb-1">
        {label}
        {required && <span className="text-zinc-600"> *</span>}
      </label>
      {control}
      {error ? (
        <p className="text-[11px] text-rose-400 mt-1">{error}</p>
      ) : (
        hint && <p className="text-[11px] text-zinc-600 mt-1">{hint}</p>
      )}
    </div>
  );
};

interface ChipInputProps {
  id?: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  /** Shown before each value, e.g. "#". A typed prefix is dropped. */
  prefix?: string;
  suggestions?: string[];
}

/** List of short texts (aliases, tags): Enter or comma adds, × or Backspace removes. */
export const ChipInput: React.FC<ChipInputProps> = ({ id, values, onChange, placeholder, prefix = '', suggestions }) => {
  const [text, setText] = useState('');
  const listId = useId();
  const add = () => {
    const raw = text.trim();
    const value = prefix && raw.startsWith(prefix) ? raw.slice(prefix.length).trim() : raw;
    setText('');
    if (value && !values.includes(value)) onChange([...values, value]);
  };
  return (
    <div className="flex flex-wrap items-center gap-1 min-h-[24px] px-1 py-[2px] bg-[var(--t-bg)] border border-[var(--t-border)] rounded-[3px] focus-within:border-[var(--t-accent)]">
      {values.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 h-[18px] pl-1.5 pr-0.5 rounded-[2px] bg-[var(--t-active)] text-[11.5px] text-zinc-200 max-w-full">
          <span className="truncate">
            {prefix}
            {v}
          </span>
          <button type="button" onClick={() => onChange(values.filter((x) => x !== v))} className="text-zinc-500 hover:text-rose-400" aria-label={`Remove ${v}`}>
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        type="text"
        value={text}
        list={suggestions ? listId : undefined}
        placeholder={values.length === 0 ? placeholder : 'Add…'}
        onChange={(e) => setText(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          } else if (e.key === 'Backspace' && text === '' && values.length > 0) {
            onChange(values.slice(0, -1));
          }
        }}
        className="flex-1 min-w-[80px] h-[18px] px-1 bg-transparent text-[12px] text-[var(--t-text)] placeholder:text-[var(--t-dim)] outline-none"
      />
      {suggestions && (
        <datalist id={listId}>
          {suggestions.filter((s) => !values.includes(s)).map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  );
};

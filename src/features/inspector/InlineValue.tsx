import React, { useRef, useState } from 'react';

interface InlineValueProps {
  value: string;
  /** Called with the new text only when it changed. */
  onSave: (text: string) => void;
  /** Names the value for screen readers, e.g. "phone". */
  label: string;
  /** Shown while empty. */
  placeholder?: string;
  /** Returns a message when the text cannot be saved. */
  validate?: (text: string) => string | null;
  className?: string;
}

/** Text that turns into a field on click. Enter or leaving the field saves, Esc cancels. */
export const InlineValue: React.FC<InlineValueProps> = ({ value, onSave, label, placeholder = '—', validate, className = '' }) => {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Removing the focused field may also fire blur; an edit must end only once. */
  const openRef = useRef(false);

  const start = () => {
    openRef.current = true;
    setError(null);
    setText(value);
  };
  const stop = () => {
    openRef.current = false;
    setText(null);
    setError(null);
  };
  const finish = (leaving: boolean) => {
    if (!openRef.current || text === null) return;
    const next = text.trim();
    const problem = next === value.trim() ? null : (validate?.(next) ?? null);
    // Leaving with text that cannot be saved puts the old value back.
    if (problem && !leaving) {
      setError(problem);
      return;
    }
    stop();
    if (!problem && next !== value.trim()) onSave(next);
  };

  if (text === null) {
    return (
      <button
        type="button"
        onClick={start}
        title={value ? `${value}\nClick to edit` : 'Click to edit'}
        aria-label={`Edit ${label}: ${value || 'empty'}`}
        className={`block w-full min-w-0 truncate text-left rounded-[2px] -mx-1 px-1 cursor-text hover:bg-[var(--t-hover)] ${value ? '' : 'text-zinc-600'} ${className}`}
      >
        {value || placeholder}
      </button>
    );
  }
  return (
    <div className="-mx-1">
      <input
        autoFocus
        type="text"
        value={text}
        aria-label={label}
        aria-invalid={!!error}
        spellCheck={false}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') finish(false);
          else if (e.key === 'Escape') stop();
        }}
        className={`t-input !h-[20px] !px-1 !text-[11.5px] ${error ? '!border-rose-500/70' : ''} ${className}`}
      />
      {error && <div className="text-[10.5px] text-rose-400 whitespace-normal mt-0.5">{error}</div>}
    </div>
  );
};

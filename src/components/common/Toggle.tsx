import React from 'react';

/** On/off switch. */
export const Toggle: React.FC<{ on: boolean; onClick: () => void; label?: string }> = ({ on, onClick, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    onClick={onClick}
    className={`w-8 h-[18px] rounded-full p-[2px] flex transition-colors ${on ? 'bg-[var(--t-accent-fill)] justify-end' : 'bg-[var(--t-switch-off)] justify-start'}`}
  >
    <span className="w-[14px] h-[14px] rounded-full bg-[var(--t-on-accent)] shadow-xs" />
  </button>
);

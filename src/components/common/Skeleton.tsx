import React from 'react';

const ROW_WIDTHS = ['58%', '42%', '67%', '49%', '61%', '38%', '54%', '45%'];

/** Single placeholder bar using the shared reduced-motion-safe skeleton class. */
export const SkeletonBar: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className = '', style }) => (
  <div aria-hidden="true" className={`t-skeleton ${className}`} style={style} />
);

/** Placeholder list/table rows matching Trace's 28px row rhythm. */
export const SkeletonRows: React.FC<{ count?: number; label?: string; compact?: boolean }> = ({
  count = 5,
  label = 'Loading…',
  compact = false,
}) => (
  <div role="status" aria-live="polite" className={compact ? 'py-1 px-2.5 space-y-1.5' : 'py-2 px-4 space-y-2'}>
    <span className="sr-only">{label}</span>
    {Array.from({ length: count }, (_, i) => (
      <div
        key={i}
        aria-hidden="true"
        className={`flex items-center gap-2.5 ${compact ? 'h-[22px]' : 'h-[26px] border-b border-[var(--t-border-subtle)] last:border-b-0'}`}
      >
        <div className="t-skeleton w-3.5 h-3.5 shrink-0" />
        <div className="t-skeleton h-[10px]" style={{ width: ROW_WIDTHS[i % ROW_WIDTHS.length] }} />
        <div className="flex-1" />
        {!compact && <div className="t-skeleton h-[9px] w-12 shrink-0" />}
      </div>
    ))}
  </div>
);

/** Placeholder card grid matching Tools and Records card views. */
export const SkeletonCards: React.FC<{ count?: number; label?: string }> = ({ count = 4, label = 'Loading…' }) => (
  <div role="status" aria-live="polite">
    <span className="sr-only">{label}</span>
    <div className="grid gap-2.5 grid-cols-[repeat(auto-fill,minmax(210px,1fr))]" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-[4px] border border-[var(--t-border)] bg-[var(--t-panel)] p-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="t-skeleton w-6 h-6 rounded-[3px] shrink-0" />
            <div className="space-y-1.5 flex-1">
              <div className="t-skeleton h-[10px] w-2/3" />
              <div className="t-skeleton h-[8px] w-1/3" />
            </div>
          </div>
          <div className="t-skeleton h-[9px] w-full" />
          <div className="t-skeleton h-[9px] w-4/5" />
        </div>
      ))}
    </div>
  </div>
);

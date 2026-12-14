import React from 'react';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Compact layout for narrow sidebars. */
  compact?: boolean;
  /** Float above a canvas without blocking background drops around the card. */
  overlay?: boolean;
}

/** Unified empty state for views, filtered lists, and missing records. */
export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actions,
  compact = false,
  overlay = false,
}) => {
  if (compact) {
    return (
      <div className="px-3 py-4 space-y-2 text-[11.5px]">
        <div className="font-medium text-zinc-300">{title}</div>
        {description && <div className="text-zinc-500 leading-relaxed">{description}</div>}
        {actions && <div className="flex flex-wrap items-center gap-1.5 pt-0.5">{actions}</div>}
      </div>
    );
  }

  const card = (
    <div
      className={`flex flex-col items-center text-center max-w-[380px] px-5 py-6 ${
        overlay
          ? 'pointer-events-auto rounded-[4px] bg-[var(--t-panel)]/95 border border-[var(--t-border)] shadow-popover'
          : ''
      }`}
    >
      {icon && (
        <div className="w-8 h-8 rounded-[3px] bg-[var(--t-panel)] border border-[var(--t-border)] flex items-center justify-center text-zinc-400 mb-2.5 [&>svg]:w-4 [&>svg]:h-4">
          {icon}
        </div>
      )}
      <h3 className="text-[12.5px] font-semibold text-zinc-100">{title}</h3>
      {description && <p className="mt-1 text-[11.5px] text-zinc-500 leading-relaxed">{description}</p>}
      {actions && <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">{actions}</div>}
    </div>
  );

  if (overlay) {
    return <div className="absolute inset-0 z-[5] flex items-center justify-center p-4 pointer-events-none">{card}</div>;
  }

  return <div className="h-full min-h-[200px] w-full flex items-center justify-center p-6">{card}</div>;
};

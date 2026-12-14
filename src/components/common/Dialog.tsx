import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** Short context line shown after the title. */
  subtitle?: React.ReactNode;
  /** Optional controls placed in the title bar before the close button. */
  headerActions?: React.ReactNode;
  width?: number;
  /** Stacking level; raise above other dialogs (e.g. a confirmation opened from Settings). */
  zIndex?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Stack of open modal ids so Escape and Tab trapping apply only to the topmost dialog. */
const dialogStack: symbol[] = [];

function focusablesIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true' && el.tabIndex >= 0
  );
}

/**
 * Shared modal keyboard & focus management:
 * - closes only the topmost dialog on Escape
 * - traps Tab / Shift+Tab inside the dialog
 * - ensures focus enters the dialog on open and returns to the trigger on close
 */
export function useDialogA11y(isOpen: boolean, onClose: () => void, containerRef: React.RefObject<HTMLElement | null>) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const id = Symbol('dialog');
    dialogStack.push(id);
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const raf = requestAnimationFrame(() => {
      const el = containerRef.current;
      if (!el) return;
      if (!el.contains(document.activeElement)) {
        el.focus();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== id) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const el = containerRef.current;
        if (!el) return;
        const list = focusablesIn(el);
        if (list.length === 0) {
          e.preventDefault();
          el.focus();
          return;
        }
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || !el.contains(active) || active === first) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || !el.contains(active) || active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown, true);
      const idx = dialogStack.lastIndexOf(id);
      if (idx !== -1) dialogStack.splice(idx, 1);
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [isOpen, containerRef]);
}

/** Standard modal dialog: 32px title bar, scrolling body, optional footer. */
export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  headerActions,
  width = 520,
  zIndex = 70,
  footer,
  children,
}) => {
  const titleId = useId();
  const subtitleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogA11y(isOpen, onClose, dialogRef);

  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 flex items-start justify-center pt-[10vh] p-4 bg-[var(--t-overlay)]"
      style={{ zIndex }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        className="t-dialog-enter bg-[var(--t-panel)] border border-[var(--t-border-strong)] rounded-[4px] w-full flex flex-col max-h-[80vh] shadow-popover text-[12px] outline-none"
        style={{ maxWidth: width }}
      >
        <div className="h-[32px] shrink-0 flex items-center gap-2 pl-3 pr-1.5 border-b border-[var(--t-border)]">
          <h2 id={titleId} className="text-[12.5px] font-semibold text-zinc-100 truncate">
            {title}
          </h2>
          {subtitle && (
            <span id={subtitleId} className="text-[11.5px] text-zinc-500 truncate">
              {subtitle}
            </span>
          )}
          <div className="flex-1" />
          {headerActions}
          <button type="button" onClick={onClose} className="t-icon-btn" title="Close  (Esc)" aria-label="Close dialog">
            <X />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
        {footer && (
          <div className="h-[40px] shrink-0 flex items-center justify-end gap-1.5 px-3 border-t border-[var(--t-border)]">{footer}</div>
        )}
      </div>
    </div>
  );
};

/** A labelled settings/form row: label column + control column. */
export const FieldRow: React.FC<{ label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }> = ({
  label,
  hint,
  children,
}) => (
  <div className="grid grid-cols-[150px_1fr] gap-3 px-3 py-2 border-b border-[var(--t-border-subtle)] last:border-b-0 items-start">
    <div className="pt-[4px]">
      <div className="text-zinc-300">{label}</div>
      {hint && <div className="text-[11px] text-zinc-600 leading-snug mt-0.5">{hint}</div>}
    </div>
    <div className="min-w-0">{children}</div>
  </div>
);

export const DialogSection: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <div className="h-[26px] flex items-center px-3 bg-[var(--t-bg)] border-y border-[var(--t-border)] first:border-t-0">
      <span className="t-label">{title}</span>
    </div>
    {children}
  </section>
);

/** Close-on-Escape for components that manage their own non-modal popovers. */
export function useEscapeKey(isOpen: boolean, onClose: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);
}

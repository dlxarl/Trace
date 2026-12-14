import React, { useCallback, useRef, useState } from 'react';
import { Dialog } from '@/components/common/Dialog';

interface Notice {
  title: string;
  message: string;
  /** Set for a question: the button that goes ahead. */
  confirmLabel?: string;
}

/** A message or a yes/no question in the app's own window, in place of alert() and confirm(). */
export function useNotice() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const answer = useRef<((yes: boolean) => void) | null>(null);

  const ask = useCallback(
    (n: Notice) =>
      new Promise<boolean>((resolve) => {
        answer.current?.(false);
        answer.current = resolve;
        setNotice(n);
      }),
    [],
  );
  const close = (yes: boolean) => {
    setNotice(null);
    answer.current?.(yes);
    answer.current = null;
  };

  const noticeDialog = (
    <Dialog
      isOpen={notice !== null}
      onClose={() => close(false)}
      title={notice?.title}
      width={440}
      zIndex={90}
      footer={
        notice?.confirmLabel ? (
          <>
            <button type="button" className="t-btn" onClick={() => close(false)} autoFocus>
              Cancel
            </button>
            <button type="button" className="t-btn !bg-rose-500/80 !border-rose-500/80 !text-on-accent hover:!bg-rose-500" onClick={() => close(true)}>
              {notice.confirmLabel}
            </button>
          </>
        ) : (
          <button type="button" className="t-btn t-btn-primary" onClick={() => close(false)} autoFocus>
            OK
          </button>
        )
      }
    >
      <p className="p-3 text-zinc-300 leading-relaxed whitespace-pre-line break-words select-text">{notice?.message}</p>
    </Dialog>
  );
  return { ask, noticeDialog };
}

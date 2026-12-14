import { useEffect } from 'react';
import { drafts } from '@/services/drafts';

/** Saves pending edits when the window is hidden or closed, and warns when some cannot be saved. */
export function useSaveOnLeave(isDesktop: boolean) {
  useEffect(() => {
    const save = () => void drafts.flush();
    const onHidden = () => {
      if (document.visibilityState === 'hidden') save();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      save();
      if (drafts.needsAttention()) e.preventDefault();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', save);
    // The desktop app asks before closing by itself (electron/closeGuard.ts).
    const stopAsking = isDesktop ? window.electronAPI?.onSaveBeforeClose?.(() => drafts.flush()) : undefined;
    if (!isDesktop) window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', save);
      window.removeEventListener('beforeunload', onBeforeUnload);
      stopAsking?.();
    };
  }, [isDesktop]);
}

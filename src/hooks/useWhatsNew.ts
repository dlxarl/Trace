/** After the app was updated to a new version, offers its release notes once. */
import { useEffect, useState } from 'react';
import { LAST_SEEN_KEY, cacheNotes, fetchReleaseNotes, whatsNewDecision, type ReleaseInfo } from '@/services/updates/updateChecker';

/** @param ready false while the app is still loading; the check waits for it. */
export function useWhatsNew(ready: boolean) {
  const [whatsNew, setWhatsNew] = useState<ReleaseInfo | null>(null);
  useEffect(() => {
    if (!ready) return;
    let lastSeen: string | null = null;
    try {
      lastSeen = localStorage.getItem(LAST_SEEN_KEY);
    } catch {
      /* storage unavailable: never nag */
      return;
    }
    const remember = () => {
      try {
        localStorage.setItem(LAST_SEEN_KEY, __APP_VERSION__);
      } catch {
        /* ignore */
      }
    };
    const decision = whatsNewDecision(lastSeen, __APP_VERSION__);
    if (decision === 'none') return;
    if (decision === 'record') return remember();
    let alive = true;
    fetchReleaseNotes(__APP_VERSION__).then((r) => {
      if (!alive) return;
      if (r.status === 'ok') {
        cacheNotes(r.release);
        setWhatsNew(r.release);
        remember();
      } else if (r.status === 'not-found') {
        remember(); // nothing published for this version: don't ask again
      } // network / rate-limit errors: try again next launch
    });
    return () => {
      alive = false;
    };
  }, [ready]);

  return { whatsNew, dismissWhatsNew: () => setWhatsNew(null) };
}

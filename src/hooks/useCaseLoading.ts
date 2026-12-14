import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IStorageService } from '@/services/storage/IStorageService';
import { CaseReadError } from '@/services/storage/caseReadError';

export interface LoadProblem {
  /** The case that did not open; undefined when the working folder itself could not be read. */
  caseId?: string;
  reason: 'cancelled' | 'incomplete';
  files: string[];
}

/** One attempt to load something. Starting another attempt replaces it. */
export interface LoadRun {
  /** Waits for `work`, but gives up at once when the user cancels or another load starts. */
  guard: <T>(work: Promise<T>) => Promise<T>;
  isCurrent: () => boolean;
  end: () => void;
}

/** After this long the person sees what is being loaded and can cancel. */
const SLOW_MS = 600;

/** Progress, cancelling and errors of loading cases, which can take minutes in a cloud folder. */
export function useCaseLoading(storage: IStorageService) {
  const [cloudService, setCloudService] = useState<string | null>(null);
  const [files, setFiles] = useState<{ done: number; total: number } | null>(null);
  const [slow, setSlow] = useState(false);
  const [caseId, setCaseId] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<LoadProblem | null>(null);
  const active = useRef<{ stop: () => void; timer: ReturnType<typeof setTimeout> } | null>(null);

  const refreshCloud = useCallback(() => {
    storage.getCloudService?.().then(setCloudService, () => setCloudService(null));
  }, [storage]);

  const cancel = useCallback(() => {
    active.current?.stop();
    void storage.cancelRead?.();
  }, [storage]);

  const begin = useCallback(
    (id?: string): LoadRun => {
      if (active.current) {
        clearTimeout(active.current.timer);
        cancel();
      }
      let stop = () => {};
      const stopped = new Promise<never>((_, reject) => {
        stop = () => reject(new CaseReadError('cancelled'));
      });
      stopped.catch(() => {}); // cancelling between two steps is not an unhandled error
      const me = { stop, timer: setTimeout(() => setSlow(true), SLOW_MS) };
      active.current = me;
      setCaseId(id);
      setFiles(null);
      setSlow(false);
      setProblem(null);
      return {
        guard: (work) => Promise.race([work, stopped]),
        isCurrent: () => active.current === me,
        end: () => {
          if (active.current !== me) return;
          clearTimeout(me.timer);
          active.current = null;
          setSlow(false);
        },
      };
    },
    [cancel],
  );

  useEffect(
    () =>
      storage.onReadProgress?.((p) => {
        if (active.current) setFiles({ done: p.done, total: p.total });
      }),
    [storage],
  );

  const fail = useCallback((err: unknown, id?: string) => {
    if (err instanceof CaseReadError) setProblem({ caseId: id, reason: err.reason, files: err.files });
    else setProblem({ caseId: id, reason: 'incomplete', files: [] });
  }, []);
  const dismiss = useCallback(() => setProblem(null), []);

  return useMemo(
    () => ({ cloudService, refreshCloud, files, slow, caseId, setCaseId, problem, begin, cancel, fail, dismiss }),
    [cloudService, refreshCloud, files, slow, caseId, problem, begin, cancel, fail, dismiss],
  );
}

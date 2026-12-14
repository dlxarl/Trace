import React, { useEffect, useState } from 'react';
import type { ToolSpec } from '@/services/tools/catalog';
import { INSTALL_STEPS, installProgress, type LogLine } from '@/services/tools/toolLog';

/** Tool logo; falls back to the initial when the image cannot load (offline). */
export const ToolLogo: React.FC<{ spec: ToolSpec; className: string }> = ({ spec, className }) => {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`${className} rounded-[3px] overflow-hidden bg-[var(--t-raised)] border border-[var(--t-border)] flex items-center justify-center font-semibold text-zinc-300 shrink-0`}>
      {spec.image && !failed ? (
        <img src={spec.image} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        spec.name[0]
      )}
    </span>
  );
};

export const Notice: React.FC<{ tone?: 'warn' | 'error'; children: React.ReactNode }> = ({ tone = 'warn', children }) => (
  <div
    role={tone === 'error' ? 'alert' : undefined}
    className={`px-2.5 py-2 rounded-[3px] border text-[11.5px] ${
      tone === 'error' ? 'border-rose-500/30 bg-rose-950/20 text-rose-300' : 'border-amber-500/30 bg-amber-950/10 text-amber-300/90'
    }`}
  >
    {children}
  </div>
);

/** "12s" / "3m 05s" since `startedAt`, updated every second. */
export const Elapsed: React.FC<{ startedAt?: number }> = ({ startedAt }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!startedAt) return null;
  const s = Math.max(0, Math.round((now - startedAt) / 1000));
  return <span className="font-mono tabular-nums">{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`}</span>;
};

/** Steps of an installation. pip gives no percentage, so none is invented. */
export const InstallProgress: React.FC<{ log: LogLine[]; startedAt?: number }> = ({ log, startedAt }) => {
  const { step, label } = installProgress(log);
  return (
    <div className="flex flex-col gap-1.5" role="status">
      <div className="flex gap-1" aria-hidden>
        {Array.from({ length: INSTALL_STEPS }, (_, i) => (
          <span key={i} className={`h-[3px] flex-1 rounded-full ${i < step ? 'bg-[var(--t-accent)]' : 'bg-[var(--t-border)]'} ${i === step - 1 ? 'motion-safe:animate-pulse' : ''}`} />
        ))}
      </div>
      <div className="flex justify-between gap-2 text-[11px] text-zinc-400">
        <span className="truncate">{label}</span>
        <Elapsed startedAt={startedAt} />
      </div>
    </div>
  );
};

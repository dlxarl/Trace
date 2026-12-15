import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { describeSaveError } from '@/services/saveErrors';
import { savedCases } from '@/services/storage/savedCases';
import { WEBSITE_URL } from '@/services/updates/desktopDownload';

/** Shown on phones in place of the app, which is not even loaded there. */
export const MobileNotice: React.FC = () => {
  const [cases] = useState(savedCases);
  const [message, setMessage] = useState('');

  const download = async (id: string) => {
    setMessage('');
    try {
      const { getStorageService } = await import('@/services/storage');
      if (!(await getStorageService().openInExplorer(id))) throw new Error('The case could not be packed.');
    } catch (err) {
      setMessage(`Not downloaded. ${describeSaveError(err)}`);
    }
  };

  return (
    <main className="fixed inset-0 overflow-y-auto bg-[var(--t-bg)] text-zinc-300" style={{ padding: 'max(24px, env(safe-area-inset-top)) 24px max(24px, env(safe-area-inset-bottom))' }}>
      <div className="min-h-full max-w-[340px] mx-auto flex flex-col justify-center">
        <div className="text-[13px] font-semibold tracking-[0.08em] text-zinc-200">TRACE</div>
        <div className="mt-2 h-px w-full bg-[var(--t-border)]" />
        <h1 className="mt-6 text-[20px] leading-snug font-semibold text-zinc-100">Trace isn’t available on mobile yet</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-zinc-400">Open it on a computer, or learn more on the website.</p>
        <a href={WEBSITE_URL} className="mt-6 h-11 flex items-center justify-center rounded-[4px] bg-[var(--t-accent)] text-on-accent text-[15px] font-medium">
          Go to traceosint.com
        </a>
        {cases.length > 0 && (
          <section className="mt-8">
            <h2 className="text-[13px] font-medium text-zinc-300">Cases saved in this browser</h2>
            <p className="mt-1 text-[13px] leading-snug text-zinc-500">Download a case as a .zip to open it on a computer.</p>
            <ul className="mt-2 border-t border-[var(--t-border)]">
              {cases.map((c) => (
                <li key={c.id} className="border-b border-[var(--t-border)]">
                  <button type="button" onClick={() => void download(c.id)} className="w-full min-h-11 py-2 flex items-center gap-3 text-left text-[14px] text-zinc-200">
                    <span className="flex-1 min-w-0 break-words">{c.name}</span>
                    <Download className="w-4 h-4 shrink-0 opacity-70" aria-label="Download" />
                  </button>
                </li>
              ))}
            </ul>
            {message && (
              <p role="alert" className="mt-2 text-[13px] text-rose-400">
                {message}
              </p>
            )}
          </section>
        )}
      </div>
    </main>
  );
};

/** Web version only: ways to get the desktop app. */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, ExternalLink, Loader2, X } from 'lucide-react';
import { Dialog } from './Dialog';
import { detectSystem, deviceHints, deviceHintsWithArch } from '@/services/device';
import { DOWNLOAD_PAGE_URL, filesFor, resolveDownload, type DesktopFile } from '@/services/updates/desktopDownload';

const isDesktop = () => window.electronAPI?.isDesktop === true;

let dialogOpen = false;
const listeners = new Set<() => void>();
function setDialogOpen(open: boolean) {
  dialogOpen = open;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Small button for places where a feature exists only in the desktop app. */
export const GetDesktopApp: React.FC<{ className?: string }> = ({ className = '' }) =>
  isDesktop() ? null : (
    <button type="button" className={`t-btn shrink-0 ${className}`} onClick={() => setDialogOpen(true)}>
      <Download className="w-3.5 h-3.5 opacity-70" />
      Get the desktop app
    </button>
  );

const FEATURES = [
  'Cases are plain files in a folder you choose, with no browser storage limit',
  'Capture web pages as evidence, with hashes and a custody log',
  'Run OSINT tools and connect AI assistants through MCP',
  'Version history, backups and encrypted cases',
];

/** What the desktop app adds, and the files for this system. */
export const DesktopAppCard: React.FC = () => {
  const [system, setSystem] = useState(() => detectSystem(deviceHints()));
  const [busy, setBusy] = useState<DesktopFile | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void deviceHintsWithArch().then((h) => alive && setSystem(detectSystem(h)));
    return () => {
      alive = false;
    };
  }, []);
  const files = filesFor(system);

  const download = async (file: DesktopFile) => {
    setBusy(file);
    setFailed(false);
    const url = await resolveDownload(file);
    setBusy(null);
    if (!url) {
      setFailed(true);
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener noreferrer';
    a.click();
  };

  return (
    <div className="text-[12px]">
      <ul className="space-y-1 text-zinc-400 leading-snug list-disc pl-4">
        {FEATURES.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {files.map((f, i) => (
          <button key={f.suffix} type="button" className={`t-btn ${i === 0 ? 't-btn-primary' : ''}`} disabled={busy !== null} onClick={() => void download(f)}>
            {busy === f ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 opacity-80" />}
            {f.label}
          </button>
        ))}
        <a href={DOWNLOAD_PAGE_URL} target="_blank" rel="noopener noreferrer" className="t-btn">
          <ExternalLink className="w-3.5 h-3.5 opacity-70" />
          {files.length > 0 ? 'Other downloads' : 'All downloads'}
        </a>
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-amber-400 leading-snug">
          The file could not be found on GitHub right now. Use “Other downloads” instead.
        </p>
      )}
    </div>
  );
};

/** Mounted once: the dialog that every "Get the desktop app" button opens. */
export const DesktopAppDialog: React.FC = () => {
  const open = useSyncExternalStore(subscribe, () => dialogOpen);
  return (
    <Dialog isOpen={open} onClose={() => setDialogOpen(false)} title="Trace for desktop" width={460} zIndex={85}>
      <div className="p-4">
        <DesktopAppCard />
        <p className="mt-3 text-[11.5px] text-zinc-500 leading-snug">To move a case, export it here as a .zip and import it in the desktop app.</p>
      </div>
    </Dialog>
  );
};

const BANNER_KEY = 'trace_desktop_banner';

/** One line above the workspace; once closed it does not come back. */
export const DesktopAppBanner: React.FC = () => {
  const [closed, setClosed] = useState(() => {
    try {
      return localStorage.getItem(BANNER_KEY) === 'closed';
    } catch {
      return false;
    }
  });
  if (closed || isDesktop()) return null;
  return (
    <div className="h-[30px] shrink-0 flex items-center gap-2 px-3 border-b border-[var(--t-border)] bg-[var(--t-panel)] text-[11.5px] text-zinc-400">
      <span className="truncate">You are using Trace in the browser. The desktop app adds evidence capture, tools, history and encryption.</span>
      <span className="flex-1" />
      <GetDesktopApp className="!h-[22px]" />
      <button
        type="button"
        className="t-icon-btn !w-5 !h-5"
        title="Do not show again"
        aria-label="Do not show again"
        onClick={() => {
          setClosed(true);
          try {
            localStorage.setItem(BANNER_KEY, 'closed');
          } catch {
            /* storage unavailable: closed until the page reloads */
          }
        }}
      >
        <X />
      </button>
    </div>
  );
};

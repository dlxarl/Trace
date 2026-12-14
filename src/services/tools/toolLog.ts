/** Reading a tool's live log: which lines are findings, what to show, how far an installation is. */
import type { ToolId } from './catalog';

export interface LogLine {
  line: string;
  stream: string;
}

/** Lines the parsers turn into records (see parsers.ts). */
export function isFinding(tool: ToolId, { line, stream }: LogLine): boolean {
  if (stream !== 'stdout') return false;
  if (tool === 'dnsrecon') return /^\[\*\]\s+(A|AAAA|NS|MX|CNAME)\s+\S+\s+\S/.test(line);
  if (tool === 'waymore') return /^https?:\/\/\S+/i.test(line.trim());
  if (tool === 'social-analyzer') return /"link"\s*:\s*"https?:\/\//.test(line);
  if (tool === 'whoisit') return /"(name|handle|nameservers|email|emails|tel|phones|rir)"\s*:/.test(line);
  if (tool === 'exiftool') return /"(Author|Artist|Creator|GPSLatitude|GPSLongitude|Make|Model|Software|CreateDate|Producer)"\s*:/.test(line);
  if (tool === 'dnstwist') return /"domain"\s*:/.test(line) && !/"\*original"/.test(line);
  return /^\[\+\]\s+\S/.test(line);
}

export type LogFilter = 'all' | 'findings' | 'stderr';

export function filterLog(tool: ToolId, lines: LogLine[], filter: LogFilter): LogLine[] {
  if (filter === 'findings') return lines.filter((l) => isFinding(tool, l));
  if (filter === 'stderr') return lines.filter((l) => l.stream === 'stderr');
  return lines;
}

export const INSTALL_STEPS = 4;

/** Step 1–4 of an installation, read from what Python and pip print. pip reports no overall percentage. */
export function installProgress(lines: LogLine[]): { step: number; label: string } {
  let step = 1;
  let packages = 0;
  for (const { line } of lines) {
    if (/^Creating virtual environment/.test(line)) step = Math.max(step, 2);
    else if (/^\s*(Collecting|Downloading|Requirement already satisfied)\b/.test(line)) {
      step = Math.max(step, 3);
      if (/^\s*Collecting\b/.test(line)) packages++;
    } else if (/^Installing collected packages/.test(line)) step = 4;
  }
  const label = ['Preparing Python', 'Creating environment', packages > 0 ? `Downloading packages (${packages})` : 'Downloading packages', 'Installing packages'][step - 1];
  return { step, label };
}

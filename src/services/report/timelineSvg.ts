/** The timeline as a picture for reports: light, vector, and the same on every computer. */
import { buildTimeline, buildTimelineTicks, type PeriodItem } from '@/features/timeline/buildTimeline';
import type { ProjectData, RelationshipStatus } from '@/types';
import { escapeXml } from '@/utils/xml';

export const MAX_TIMELINE_ROWS = 40;
/** Readable on white paper; the app's own status colours are made for its themes. */
const COLOURS: Record<RelationshipStatus, string> = {
  confirmed: '#2f7a58',
  supported: '#3f6ea3',
  unverified: '#b0832a',
  candidate: '#8a8d94',
  rejected: '#b04f4f',
};

export interface TimelinePicture {
  svg: string;
  width: number;
  height: number;
  periods: { label: string; type: string; period: string }[];
  /** Periods that did not fit into the picture. */
  left: number;
}

const short = (s: string, max: number) => ([...s].length > max ? `${[...s].slice(0, max - 1).join('')}…` : s);

/** Undefined when no relationship has a date. */
export function timelinePicture(data: ProjectData, now: number): TimelinePicture | undefined {
  const tl = buildTimeline(data, { includeSources: false, now });
  const items = tl.items.filter((i): i is PeriodItem => i.kind === 'period');
  if (items.length === 0) return undefined;
  const shown = items.slice(0, MAX_TIMELINE_ROWS);
  const width = 900;
  const left = 300;
  const right = 24;
  const row = 22;
  const top = 26;
  const height = top + shown.length * row + 8;
  const span = Math.max(1, tl.max - tl.min);
  const x = (t: number) => Math.round((left + ((Math.min(tl.max, Math.max(tl.min, t)) - tl.min) / span) * (width - left - right)) * 10) / 10;
  const parts: string[] = [`<rect width="${width}" height="${height}" fill="#fff"/>`];
  for (const t of buildTimelineTicks(tl.min, tl.max, 7)) {
    parts.push(`<line x1="${x(t.ms)}" y1="${top - 4}" x2="${x(t.ms)}" y2="${height - 4}" stroke="#e1e2e5"/>`);
    parts.push(`<text x="${x(t.ms)}" y="14" font-size="10" fill="#666970" text-anchor="middle">${escapeXml(t.label)}</text>`);
  }
  shown.forEach((it, i) => {
    const y = top + i * row;
    const from = x(it.from);
    const to = x(it.toEnd ?? tl.max);
    parts.push(`<text x="4" y="${y + 14}" font-size="11" fill="#1b1c20">${escapeXml(short(`${it.label} (${it.type})`, 48))}</text>`);
    parts.push(
      `<rect x="${from}" y="${y + 6}" width="${Math.max(4, Math.round((to - from) * 10) / 10)}" height="9" rx="2" fill="${COLOURS[it.status] ?? '#8a8d94'}"${it.to === null ? ' fill-opacity="0.65"' : ''}/>`,
    );
    if (it.to === null) parts.push(`<text x="${width - right + 4}" y="${y + 14}" font-size="11" fill="#666970">→</text>`);
  });
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Helvetica, Arial, sans-serif">${parts.join('')}</svg>`,
    width,
    height,
    periods: items.map((i) => ({ label: i.label, type: i.type, period: `${i.fromText} – ${i.toText}` })),
    left: items.length - shown.length,
  };
}

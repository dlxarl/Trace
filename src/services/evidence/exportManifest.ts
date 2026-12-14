import saveAs from 'file-saver';
import type { ProjectData } from '@/types';
import { reportFileName } from '@/services/report/buildReport';
import { buildManifest, describeChain } from './custody';

/** Checks all evidence of a case and saves the result as JSON (desktop only). Returns what to tell the user. */
export async function exportEvidenceManifest(data: ProjectData): Promise<{ ok: boolean; message: string }> {
  const check = typeof window !== 'undefined' ? window.electronAPI?.evidence?.custody : undefined;
  if (!check) return { ok: false, message: 'The evidence manifest is available in the desktop app.' };
  const r = await check(data.project.id);
  if (!r.ok) return { ok: false, message: r.error };
  const { custody } = r;
  if (custody.files.length === 0 && custody.unlogged.length === 0) return { ok: false, message: 'This case has no preserved evidence yet.' };
  const manifest = buildManifest(data.project, custody, __APP_VERSION__);
  saveAs(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), `${reportFileName(data.project.name).replace('-report-', '-evidence-')}.json`);
  const bad = custody.files.filter((f) => f.status !== 'ok').length;
  return { ok: true, message: `Manifest saved. ${bad ? `${bad} of ${custody.files.length} files changed or missing.` : `All ${custody.files.length} files intact.`} ${custody.log.problem ? describeChain(custody.log) : ''}`.trim() };
}

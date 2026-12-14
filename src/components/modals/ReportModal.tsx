import React, { useMemo, useState } from 'react';
import saveAs from 'file-saver';
import { FileDown, FileJson, FileText, Loader2 } from 'lucide-react';
import { Dialog } from '@/components/common/Dialog';
import type { ProjectData } from '@/types';
import { buildReportModel, renderReportHtml, renderReportMarkdown, reportFileName } from '@/services/report/buildReport';
import { renderReportDocx } from '@/services/report/docx';
import { REPORT_SECTIONS, REPORT_TEMPLATES, normaliseSections, type ReportSection, type ReportTemplateId } from '@/services/report/sections';
import { svgToPng } from '@/services/report/svgToPng';
import { timelinePicture } from '@/services/report/timelineSvg';
import { exportEvidenceManifest } from '@/services/evidence/exportManifest';
import { takeGraphSnapshot } from '@/features/graph/graphSnapshot';

interface ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectData: ProjectData | null;
  onDone?: (message: string) => void;
}
type Format = 'md' | 'html' | 'docx' | 'pdf';
const FORMAT_NAME: Record<Format, string> = { md: 'Markdown', html: 'HTML', docx: 'Word', pdf: 'PDF' };

const Check: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }> = ({ checked, onChange, label, hint, disabled }) => (
  <label className={`flex items-start gap-2 py-1 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
    <input type="checkbox" className="mt-[3px] accent-[var(--t-accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span className="min-w-0">
      <span className="block text-zinc-200">{label}</span>
      {hint && <span className="block text-[11px] text-zinc-500">{hint}</span>}
    </span>
  </label>
);

/** Export the case as a report: Markdown, HTML, Word, or PDF (desktop). */
export const ReportModal: React.FC<ReportModalProps> = ({ isOpen, onClose, projectData, onDone }) => {
  const full = REPORT_TEMPLATES.find((t) => t.id === 'full')!;
  const [author, setAuthor] = useState('');
  /** Null once the selection differs from every template. */
  const [template, setTemplate] = useState<ReportTemplateId | null>('full');
  const [sections, setSections] = useState<ReportSection[]>(full.sections);
  const [includeAttributes, setIncludeAttributes] = useState(full.includeAttributes);
  const [includeReasoning, setIncludeReasoning] = useState(full.includeReasoning);
  const [includeHashes, setIncludeHashes] = useState(full.includeHashes);
  const [includeRejected, setIncludeRejected] = useState(false);
  const [busy, setBusy] = useState<Format | 'manifest' | null>(null);
  const [error, setError] = useState('');
  const pdfApi = typeof window !== 'undefined' ? window.electronAPI?.saveReportPdf : undefined;
  const custodyApi = typeof window !== 'undefined' ? window.electronAPI?.evidence?.custody : undefined;

  // Taken when the dialog opens: live if the graph tab is open, otherwise the last picture of this case.
  const projectId = projectData?.project.id;
  const graphImage = useMemo(() => (isOpen && projectId ? takeGraphSnapshot(projectId) : undefined), [isOpen, projectId]);
  const hasDates = useMemo(
    () => !!(isOpen && projectData) && !!timelinePicture({ ...projectData, relationships: projectData.relationships.filter((r) => includeRejected || r.status !== 'rejected') }, Date.now()),
    [isOpen, projectData, includeRejected],
  );

  if (!projectData) return null;

  /** Why a section cannot be included right now. */
  const unavailable: Partial<Record<ReportSection, string>> = {
    ...(graphImage ? {} : { graph: 'Open the graph once to include its picture' }),
    ...(hasDates ? {} : { timeline: 'No relationship has dates yet' }),
    ...(custodyApi ? {} : { custody: 'Desktop app only' }),
    ...(projectData.notes.length ? {} : { notes: 'The case has no notes' }),
  };
  const chosen = normaliseSections(sections).filter((s) => !unavailable[s]);
  const has = (s: ReportSection) => chosen.includes(s);

  const applyTemplate = (id: ReportTemplateId) => {
    const t = REPORT_TEMPLATES.find((x) => x.id === id)!;
    setTemplate(id);
    setSections(t.sections);
    setIncludeAttributes(t.includeAttributes);
    setIncludeReasoning(t.includeReasoning);
    setIncludeHashes(t.includeHashes);
  };
  const toggleSection = (id: ReportSection, on: boolean) => {
    setTemplate(null);
    setSections((cur) => normaliseSections(on ? [...cur, id] : cur.filter((s) => s !== id)));
  };
  const option = (set: (v: boolean) => void) => (v: boolean) => {
    setTemplate(null);
    set(v);
  };

  const name = reportFileName(projectData.project.name);
  const save = async (format: Format) => {
    if (busy) return;
    setBusy(format);
    setError('');
    try {
      let custody;
      if (has('custody') && custodyApi) {
        const r = await custodyApi(projectData.project.id);
        if (!r.ok) throw new Error(r.error);
        custody = r.custody;
      }
      const model = buildReportModel(projectData, { sections: chosen, custody, author, includeAttributes, includeReasoning, includeHashes, includeRejected, graphImage, appVersion: __APP_VERSION__ });
      if (format === 'md') saveAs(new Blob([renderReportMarkdown(model)], { type: 'text/markdown;charset=utf-8' }), `${name}.md`);
      else if (format === 'html') saveAs(new Blob([renderReportHtml(model)], { type: 'text/html;charset=utf-8' }), `${name}.html`);
      else if (format === 'docx') {
        const t = model.timeline;
        const bytes = await renderReportDocx(model, { timeline: t && (await svgToPng(t.svg, t.width, t.height)) });
        saveAs(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `${name}.docx`);
      } else {
        const r = await pdfApi!(renderReportHtml(model), name);
        if (!r.ok) {
          if (!r.cancelled) setError(r.error || 'Could not create the PDF');
          return;
        }
      }
      onDone?.(`Report saved as ${FORMAT_NAME[format]}`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The report could not be created');
    } finally {
      setBusy(null);
    }
  };
  const saveManifest = async () => {
    if (busy) return;
    setBusy('manifest');
    setError('');
    const r = await exportEvidenceManifest(projectData).catch((e: unknown) => ({ ok: false, message: e instanceof Error ? e.message : 'The manifest could not be created' }));
    setBusy(null);
    if (r.ok) onDone?.(r.message);
    else setError(r.message);
  };

  const unsourced = projectData.relationships.filter((r) => r.status !== 'rejected' && (!r.evidence || r.evidence.length === 0)).length;
  const button = (format: Format, Icon: typeof FileDown, primary = false) => (
    <button type="button" className={`t-btn ${primary ? 't-btn-primary' : ''}`} onClick={() => void save(format)} disabled={busy !== null || chosen.length === 0}>
      {busy === format ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Icon className="w-3.5 h-3.5 opacity-70" />}
      {FORMAT_NAME[format]}
    </button>
  );

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Export report"
      subtitle={projectData.project.name}
      width={600}
      footer={
        <>
          <button type="button" className="t-btn mr-auto" onClick={onClose}>
            Cancel
          </button>
          {button('md', FileText)}
          {button('html', FileDown, !pdfApi)}
          {button('docx', FileText)}
          {pdfApi && button('pdf', FileDown, true)}
        </>
      }
    >
      <div role="radiogroup" aria-label="Report template" className="grid grid-cols-3 gap-2 px-3 py-3 border-b border-[var(--t-border-subtle)]">
        {REPORT_TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={template === t.id}
            onClick={() => applyTemplate(t.id)}
            className={`flex flex-col items-start text-left rounded-[4px] border px-2.5 py-2 ${template === t.id ? 'border-[var(--t-accent)] bg-[var(--t-active)]' : 'border-[var(--t-border)] hover:border-[var(--t-border-hover)]'}`}
          >
            <span className="block text-zinc-100 font-medium">{t.label}</span>
            <span className="block text-[11px] text-zinc-400 mt-0.5">{t.hint}</span>
          </button>
        ))}
      </div>
      <div className="px-3 py-2.5 border-b border-[var(--t-border-subtle)]">
        <label htmlFor="report-author" className="block text-[11px] text-zinc-400 mb-1">
          Author / organisation (optional)
        </label>
        <input id="report-author" className="t-input" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Shown under the title" />
      </div>
      <div className="grid grid-cols-2 gap-x-6 px-3 py-2.5 border-b border-[var(--t-border-subtle)]">
        <fieldset>
          <legend className="t-label mb-1">Sections</legend>
          {REPORT_SECTIONS.map((s) => {
            const needed = s.id === 'sources' && sections.includes('findings');
            return (
              <Check
                key={s.id}
                checked={has(s.id)}
                disabled={!!unavailable[s.id] || needed}
                onChange={(v) => toggleSection(s.id, v)}
                label={s.label}
                hint={unavailable[s.id] ?? (needed ? 'Findings refer to this list' : undefined)}
              />
            );
          })}
        </fieldset>
        <fieldset>
          <legend className="t-label mb-1">Details</legend>
          <Check checked={includeReasoning} onChange={option(setIncludeReasoning)} disabled={!has('findings')} label="Reasoning" hint="The explanation written on each relationship" />
          <Check checked={includeRejected} onChange={setIncludeRejected} label="Disproven relationships" hint="Links marked Rejected, shown as Disproven" />
          <Check checked={includeAttributes} onChange={option(setIncludeAttributes)} disabled={!has('entities')} label="Entity attributes" hint="Phone numbers, emails and other details" />
          <Check checked={includeHashes} onChange={option(setIncludeHashes)} disabled={!has('sources')} label="Preserved copies" hint="Capture times and SHA-256 under each source" />
        </fieldset>
      </div>
      {custodyApi && (
        <div className="flex items-center gap-3 px-3 py-2.5 text-[11.5px] text-zinc-400">
          <span className="flex-1">The evidence manifest lists every preserved file with its hash and the whole evidence log, for checking without Trace.</span>
          <button type="button" className="t-btn shrink-0" onClick={() => void saveManifest()} disabled={busy !== null}>
            {busy === 'manifest' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileJson className="w-3.5 h-3.5 opacity-70" />}
            Save manifest
          </button>
        </div>
      )}
      {has('findings') && unsourced > 0 && <div className="px-3 pb-2.5 pt-1 text-[11.5px] text-amber-400">{unsourced} relationship(s) have no source and will be flagged.</div>}
      {error && (
        <div role="alert" className="mx-3 my-2 px-2.5 py-2 rounded-[3px] border border-rose-500/30 text-rose-300 text-[11.5px]">
          {error}
        </div>
      )}
    </Dialog>
  );
};

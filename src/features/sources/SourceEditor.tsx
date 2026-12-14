import { GetDesktopApp } from '@/components/common/DesktopApp';
import React, { useState } from 'react';
import { showInFileManager } from '@/utils/fileManager';
import { EditorLayout, Field, FieldGrid, FormSection } from '@/components/common/EditorForm';
import { useEditorDraft } from '@/hooks/useEditorDraft';
import { draftKey } from '@/services/drafts';
import {
  ProjectData,
  Source,
  SOURCE_TYPES,
  SourceType,
  SOURCE_RELIABILITY,
  INFO_CREDIBILITY,
  admiraltyCode,
  type EvidenceCapture,
  type InfoCredibility,
  type SourceReliability,
} from '@/types';
import { formatBytes } from '@/utils/format';
import { findWaybackSnapshot, waybackSaveUrl } from '@/services/evidence/wayback';
import { MarkdownEditor } from '@/components/common/MarkdownEditor';
import { StatusBadge } from '@/components/common/StatusBadge';
import { isSafeUrl } from '@/utils/url';
import { sqliteIndexService } from '@/services/sqliteIndex';
import {
  ExternalLink,
  ShieldCheck,
  Bookmark,
  Camera,
  Loader2,
  FolderOpen,
  Archive,
  Check,
  AlertTriangle,
  ScanText,
} from 'lucide-react';
import { Select } from '@/components/common/Select';

interface SourceEditorProps {
  source: Source;
  projectId?: string;
  projectData: ProjectData;
  /** Rejects when the record was not written. */
  onSave: (source: Source, opts: { auto: boolean }) => Promise<void>;
  /** The record as stored now; null when it was deleted. */
  onLoad: () => Promise<Source | null>;
  onDelete: (sourceId: string) => void;
  onOpenRelationship: (relId: string) => void;
  onOpenEntity: (entityId: string) => void;
  isQuickPinned?: boolean;
  onToggleQuickPin?: () => void;
}

export const SourceEditor: React.FC<SourceEditorProps> = ({
  source,
  projectId,
  projectData,
  onSave,
  onLoad,
  onDelete,
  onOpenRelationship,
  onOpenEntity,
  isQuickPinned,
  onToggleQuickPin,
}) => {
  const { draft, isDirty, canSave, update, save, commit } = useEditorDraft(source, { draftKey: draftKey(projectData.project.id, 'source', source.id), onSave, load: onLoad });

  // ── Evidence: preserved copies, verification, archive lookup ──────────────
  const evidenceApi = typeof window !== 'undefined' ? window.electronAPI?.evidence : undefined;
  const [capturing, setCapturing] = useState(false);
  const [evidenceMsg, setEvidenceMsg] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const [checks, setChecks] = useState<Record<string, { name: string; status: 'ok' | 'modified' | 'missing' }[]>>({});
  const [waybackBusy, setWaybackBusy] = useState(false);
  const [ocrBusyId, setOcrBusyId] = useState<string | null>(null);
  const captures = draft.captures ?? [];
  const canCapture = !!evidenceApi && !!projectId && !!draft.url && /^https?:\/\//i.test(draft.url.trim());

  const handleCapture = async () => {
    if (!evidenceApi || !projectId || !draft.url || capturing) return;
    setCapturing(true);
    setEvidenceMsg(null);
    const r = await evidenceApi.capture(projectId, draft.id, draft.url.trim());
    setCapturing(false);
    if (!r.ok) {
      setEvidenceMsg({ tone: 'error', text: r.error });
      return;
    }
    // Saving right away keeps the record of a capture even if the tab is closed.
    commit({ captures: [r.capture, ...captures], accessed_at: r.capture.captured_at });
    void evidenceApi.captureTexts?.(projectId).then((texts) => sqliteIndexService.setSourceCaptureTexts(projectId, texts)).catch(() => {});
    setEvidenceMsg(
      r.warnings.length
        ? { tone: 'warn', text: `Captured with warnings: ${r.warnings.join(' ')}` }
        : { tone: 'ok', text: `Captured ${r.capture.files.length} files and recorded their SHA-256 hashes.` },
    );
  };

  const handleVerify = async (c: EvidenceCapture) => {
    if (!evidenceApi || !projectId) return;
    const r = await evidenceApi.verify(projectId, draft.id, c);
    if (r.ok) {
      setChecks((p) => ({ ...p, [c.id]: r.files }));
      if (r.warning) setEvidenceMsg({ tone: 'warn', text: r.warning });
    } else setEvidenceMsg({ tone: 'error', text: r.error });
  };

  const handleOcr = async (c: EvidenceCapture) => {
    if (!evidenceApi?.ocr || !projectId || ocrBusyId) return;
    setOcrBusyId(c.id);
    setEvidenceMsg(null);
    const r = await evidenceApi.ocr(projectId, draft.id, c.id);
    setOcrBusyId(null);
    if (!r.ok) {
      setEvidenceMsg({ tone: 'error', text: r.error });
      return;
    }
    const texts = await evidenceApi.captureTexts?.(projectId).catch(() => null);
    if (texts) sqliteIndexService.setSourceCaptureTexts(projectId, texts);
    setEvidenceMsg({
      tone: r.text.length > 0 ? 'ok' : 'warn',
      text:
        r.text.length > 0
          ? `Extracted ${r.text.length.toLocaleString()} characters of OCR text (${r.engine}) — now searchable in Full-Text Search.`
          : 'OCR completed, but no readable text was detected in this screenshot.',
    });
  };

  const handleWayback = async () => {
    if (!draft.url || waybackBusy) return;
    setWaybackBusy(true);
    setEvidenceMsg(null);
    try {
      const snap = await findWaybackSnapshot(draft.url.trim());
      if (snap) {
        update({ archive_url: snap.url });
        setEvidenceMsg({ tone: 'ok', text: `Found a Wayback Machine snapshot${snap.timestamp ? ` from ${snap.timestamp.slice(0, 10)}` : ''}. Save the source to keep the link.` });
      } else {
        setEvidenceMsg({ tone: 'warn', text: 'The Wayback Machine has no snapshot of this URL yet. Use “Save page now” to request one.' });
      }
    } catch (err) {
      setEvidenceMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Wayback lookup failed' });
    } finally {
      setWaybackBusy(false);
    }
  };

  const entityName = (id: string) => projectData.entities.find((e) => e.id === id)?.name ?? id;

  // Find relationships that cite this source
  const citingRelationships = projectData.relationships.filter((r) =>
    r.evidence.includes(source.id)
  );

  return (
    <EditorLayout
      id={draft.id}
      title={draft.title}
      dirty={isDirty}
      canSave={canSave}
      onSave={save}
      onDelete={() => onDelete(draft.id)}
      deleteLabel="Delete source"
      meta={
        admiraltyCode(draft) && (
          <span className="t-kbd !text-[10px]" title="Admiralty rating: source reliability + information credibility">
            {admiraltyCode(draft)}
          </span>
        )
      }
      actions={
        onToggleQuickPin && (
          <button type="button" onClick={onToggleQuickPin} className="t-btn" aria-pressed={!!isQuickPinned} title={isQuickPinned ? 'Remove from Quick Access' : 'Pin to Quick Access'}>
            <Bookmark className={`w-3.5 h-3.5 ${isQuickPinned ? 'fill-current' : 'opacity-70'}`} />
            <span>{isQuickPinned ? 'In Quick Access' : 'Quick Access'}</span>
          </button>
        )
      }
    >
      <FormSection title="Details">
        <FieldGrid>
          <Field label="Title" required>
            <input type="text" value={draft.title} onChange={(e) => update({ title: e.target.value })} className="t-input" />
          </Field>
          <Field label="Type" required>
            <Select value={draft.source_type} onChange={(e) => update({ source_type: e.target.value as SourceType })} className="t-input">
              {SOURCE_TYPES.map((st) => (
                <option key={st.type} value={st.type}>
                  {st.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="URL">
            {(id) => (
              <div className="flex items-center gap-1.5">
                <input id={id} type="text" value={draft.url || ''} onChange={(e) => update({ url: e.target.value })} placeholder="https://…" className="t-input flex-1" />
                {draft.url && isSafeUrl(draft.url) && (
                  <a href={draft.url} target="_blank" rel="noopener noreferrer" className="t-btn !px-1.5 shrink-0" title="Open URL in browser" aria-label="Open URL in browser">
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}
          </Field>
          <Field label="Accessed at">
            <input type="text" value={draft.accessed_at} onChange={(e) => update({ accessed_at: e.target.value })} className="t-input font-mono" />
          </Field>
          <Field label="Source reliability">
            <Select value={draft.reliability ?? ''} onChange={(e) => update({ reliability: (e.target.value || undefined) as SourceReliability | undefined })} className="t-input">
              <option value="">Not rated</option>
              {SOURCE_RELIABILITY.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.code} — {r.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Information credibility">
            <Select value={draft.credibility ?? ''} onChange={(e) => update({ credibility: (e.target.value || undefined) as InfoCredibility | undefined })} className="t-input">
              <option value="">Not rated</option>
              {INFO_CREDIBILITY.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.label}
                </option>
              ))}
            </Select>
          </Field>
        </FieldGrid>
        <Field label="Archived copy (Wayback Machine or other archive)">
          {(id) => (
            <div className="flex items-center gap-1.5">
              <input
                id={id}
                type="text"
                value={draft.archive_url || ''}
                onChange={(e) => update({ archive_url: e.target.value || undefined })}
                placeholder="https://web.archive.org/web/…"
                className="t-input flex-1"
              />
              {draft.archive_url && isSafeUrl(draft.archive_url) && (
                <a href={draft.archive_url} target="_blank" rel="noopener noreferrer" className="t-btn !px-1.5 shrink-0" title="Open archived copy">
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                className="t-btn shrink-0"
                disabled={!draft.url || !isSafeUrl(draft.url) || waybackBusy}
                onClick={handleWayback}
                title="Look up the closest snapshot on archive.org (sends this URL to archive.org)"
              >
                {waybackBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5 opacity-70" />}
                Find in Wayback
              </button>
              {draft.url && isSafeUrl(draft.url) && (
                <a href={waybackSaveUrl(draft.url.trim())} target="_blank" rel="noopener noreferrer" className="t-btn shrink-0" title="Ask the Wayback Machine to archive this page (opens archive.org)">
                  Save page now
                </a>
              )}
            </div>
          )}
        </Field>
      </FormSection>

      <FormSection
        title="Preserved copies"
        count={captures.length}
        actions={
          evidenceApi ? (
            <button
              type="button"
              className="t-btn"
              disabled={!canCapture || capturing}
              onClick={handleCapture}
              title={canCapture ? 'Save a screenshot, PDF and MHTML of this page with SHA-256 hashes. Also saves the source.' : 'Enter an http(s) URL first'}
            >
              {capturing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5 opacity-70" />}
              {capturing ? 'Capturing…' : 'Capture page'}
            </button>
          ) : (
            <>
              <span className="text-[11px] text-zinc-500">Capturing pages is available in the desktop app</span>
              <GetDesktopApp />
            </>
          )
        }
      >
          {evidenceMsg && (
            <div
              className={`px-2.5 py-1.5 rounded-[3px] border text-[11.5px] ${
                evidenceMsg.tone === 'error'
                  ? 'border-rose-500/30 text-rose-300'
                  : evidenceMsg.tone === 'warn'
                    ? 'border-amber-500/30 text-amber-300'
                    : 'border-emerald-500/30 text-emerald-300'
              }`}
            >
              {evidenceMsg.text}
            </div>
          )}
          {captures.length === 0 && (
            <p className="text-[11.5px] text-zinc-500">
              No preserved copy yet. Pages change and disappear — a capture keeps a screenshot, a PDF and a full MHTML archive with hashes that prove
              they were not altered.
            </p>
          )}
          {captures.map((c) => {
            const check = checks[c.id];
            const bad = check?.filter((f) => f.status !== 'ok') ?? [];
            return (
              <div key={c.id} className="rounded-[3px] border border-[var(--t-border)] bg-[var(--t-panel)]">
                <div className="flex items-center gap-2 px-2.5 h-[30px]">
                  <span className="font-mono text-[11px] text-zinc-300">{c.captured_at.replace('T', ' ').slice(0, 19)} UTC</span>
                  {c.title && <span className="text-[11.5px] text-zinc-500 truncate">{c.title}</span>}
                  <div className="flex-1" />
                  {check &&
                    (bad.length === 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                        <Check className="w-3 h-3" /> Intact
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-rose-400">
                        <AlertTriangle className="w-3 h-3" /> {bad.map((f) => `${f.name} ${f.status}`).join(', ')}
                      </span>
                    ))}
                  {evidenceApi && projectId && (
                    <>
                      {evidenceApi.ocr && c.files.some((f) => f.kind === 'screenshot' || f.name === 'screenshot.png') && (
                        <button
                          type="button"
                          className="t-btn !h-[22px]"
                          disabled={ocrBusyId !== null}
                          onClick={() => handleOcr(c)}
                          title="Run offline OCR on screenshot.png so its text can be searched"
                        >
                          {ocrBusyId === c.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <ScanText className="w-3 h-3 opacity-70" />}
                          {ocrBusyId === c.id ? 'OCR…' : 'OCR'}
                        </button>
                      )}
                      <button type="button" className="t-btn !h-[22px]" onClick={() => handleVerify(c)} title="Re-hash the files and compare with the recorded SHA-256">
                        <ShieldCheck className="w-3 h-3 opacity-70" />
                        Verify
                      </button>
                      <button type="button" className="t-icon-btn !w-6 !h-6" onClick={() => evidenceApi.open(projectId, draft.id, c.id)} title={showInFileManager()} aria-label={showInFileManager()}>
                        <FolderOpen />
                      </button>
                    </>
                  )}
                </div>
                {c.final_url && c.final_url !== c.url && (
                  <div className="px-2.5 pb-1 text-[11px] text-zinc-500 truncate">Redirected to {c.final_url}</div>
                )}
                {c.files.map((f) => (
                  <div key={f.name} className="flex items-center gap-2 px-2.5 h-[24px] border-t border-[var(--t-border-subtle)] text-[11px]">
                    {evidenceApi && projectId ? (
                      <button type="button" className="text-[var(--t-accent)] hover:underline w-[108px] text-left shrink-0" onClick={() => evidenceApi.open(projectId, draft.id, c.id, f.name)}>
                        {f.name}
                      </button>
                    ) : (
                      <span className="text-zinc-300 w-[108px] shrink-0">{f.name}</span>
                    )}
                    <span className="font-mono text-zinc-500 w-[64px] shrink-0 tabular-nums">{formatBytes(f.bytes)}</span>
                    <span className="font-mono text-[10.5px] text-zinc-500 truncate select-text" title={`SHA-256 ${f.sha256}`}>
                      sha256 {f.sha256}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
      </FormSection>

      <FormSection title="Content and extract">
        <MarkdownEditor
          value={draft.markdownBody}
          onChange={(val) => update({ markdownBody: val })}
          onWikilinkClick={(target) => {
            const ent = projectData.entities.find((e) => e.id === target || e.name === target);
            if (ent) onOpenEntity(ent.id);
          }}
        />
      </FormSection>

      <FormSection title="Cited by relationships" count={citingRelationships.length}>
        {citingRelationships.length > 0 ? (
          <div className="rounded-[3px] border border-[var(--t-border)] divide-y divide-[var(--t-border-subtle)]">
            {citingRelationships.map((rel) => (
              <button key={rel.id} type="button" onClick={() => onOpenRelationship(rel.id)} className="t-row w-full !h-[28px] text-left">
                <span className="truncate flex-1">
                  {entityName(rel.source_entity)} <span className="font-mono text-[11px] text-zinc-500">{rel.type}</span> {entityName(rel.target_entity)}
                </span>
                <StatusBadge status={rel.status} size="sm" />
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[11.5px] text-zinc-500">No relationship cites this source yet.</p>
        )}
      </FormSection>
    </EditorLayout>
  );
};

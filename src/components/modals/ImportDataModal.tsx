import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Dialog } from '@/components/common/Dialog';
import type { ProjectData } from '@/types';
import { IMPORT_ADAPTERS, detectAdapter } from '@/services/import/adapters';
import type { ImportBatch } from '@/services/import/types';
import { buildImportRecords, planImport, type ImportPlan, type ImportRecords } from '@/services/import/plan';
import { importChanges } from '@/services/import/review';
import { ImportReview } from './ImportReview';
import { Select } from '@/components/common/Select';

interface ImportDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectData: ProjectData | null;
  /** Persists the approved records. Must only create, never overwrite. */
  onCommit: (records: ImportRecords) => Promise<void>;
  /** Pre-parsed batch (e.g. output of a tool run) — skips the file step. */
  initialBatch?: ImportBatch | null;
}

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Import external tool output (SpiderFoot, CSV, indicator lists, TRACE import
 * JSON) into the open case — with a review step before anything is written.
 */
export const ImportDataModal: React.FC<ImportDataModalProps> = ({ isOpen, onClose, projectData, onCommit, initialBatch }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [adapterId, setAdapterId] = useState<string>('');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen && initialBatch && projectData) {
      setPlan(planImport(initialBatch, projectData));
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialBatch]);

  const reset = () => {
    setFile(null);
    setPlan(null);
    setError(null);
    setAdapterId('');
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
  };
  const close = () => {
    reset();
    onClose();
  };

  const runAdapter = (name: string, text: string, id: string) => {
    if (!projectData) return;
    const adapter = IMPORT_ADAPTERS.find((a) => a.id === id) ?? detectAdapter(name, text);
    try {
      const batch = adapter.parse(text, name);
      setPlan(planImport(batch, projectData));
      setError(null);
    } catch (err) {
      setPlan(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > MAX_BYTES) {
      setError('File is larger than 20 MB.');
      return;
    }
    const text = await f.text();
    const adapter = detectAdapter(f.name, text);
    setFile({ name: f.name, text });
    setAdapterId(adapter.id);
    runAdapter(f.name, text, adapter.id);
  };

  const changes = useMemo(() => (plan ? importChanges(plan) : null), [plan]);

  const commit = async () => {
    if (!plan || !projectData || busy) return;
    setBusy(true);
    try {
      const existingIds = new Set<string>([
        ...projectData.entities.map((e) => e.id),
        ...projectData.relationships.map((r) => r.id),
        ...projectData.sources.map((s) => s.id),
        ...projectData.notes.map((n) => n.id),
      ]);
      await onCommit(buildImportRecords(plan, { existingIds, project: projectData }));
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const hasChanges = Boolean(
    changes && (changes.created > 0 || changes.links.length > 0 || changes.notes > 0 || changes.sources > 0),
  );

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      title={initialBatch ? `Review ${initialBatch.tool} results` : 'Import tool output'}
      subtitle={initialBatch ? initialBatch.fileName : file ? file.name : 'Review before adding to the case'}
      width={980}
      footer={
        <>
          {changes && (
            <span className="mr-auto text-[11.5px] text-zinc-400 tabular-nums">
              {changes.created} new · {changes.linked} already in the case · {changes.skipped} skipped · {changes.links.length} new links
              {changes.notes > 0 ? ` · ${changes.notes} notes` : ''}
              {changes.sources > 0 ? ` · ${changes.sources} sources` : ''}
            </span>
          )}
          <button type="button" className="t-btn" onClick={close}>
            Cancel
          </button>
          <button type="button" className="t-btn t-btn-primary" disabled={!hasChanges || busy} onClick={commit}>
            {busy ? 'Importing…' : 'Import into case'}
          </button>
        </>
      }
    >
      {!initialBatch && <div className="px-3 py-2.5 border-b border-[var(--t-border-subtle)] flex items-center gap-2">
        <input ref={fileRef} type="file" accept=".json,.csv,.txt,.lst,.list" className="hidden" onChange={onFile} />
        <button type="button" className="t-btn" onClick={() => fileRef.current?.click()}>
          <FileUp className="w-3.5 h-3.5 opacity-70" />
          {file ? 'Choose another file' : 'Choose file'}
        </button>
        {file && (
          <>
            <span className="text-zinc-500 text-[11px]">Format</span>
            <Select
              value={adapterId}
              onChange={(e) => {
                setAdapterId(e.target.value);
                runAdapter(file.name, file.text, e.target.value);
              }}
              className="t-input !h-[24px] !py-0 !w-auto"
            >
              {IMPORT_ADAPTERS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          </>
        )}
        {!file && <span className="text-[11px] text-zinc-500">SpiderFoot CSV, CSV with type/value columns, indicator list (.txt) or TRACE import JSON</span>}
      </div>}

      {error && (
        <div className="mx-3 my-2 px-2.5 py-2 rounded-[3px] border border-rose-500/30 bg-rose-950/20 text-rose-300 text-[11.5px]">{error}</div>
      )}

      {plan && changes && projectData && <ImportReview plan={plan} changes={changes} projectData={projectData} onChange={setPlan} />}
    </Dialog>
  );
};

/**
 * Importing a case from a .zip, a folder or a project.md: the desktop app's
 * native dialog, or hidden file inputs in the browser build.
 */
import React, { useRef } from 'react';
import { describeSaveError } from '@/services/saveErrors';
import type { IStorageService } from '@/services/storage/IStorageService';
import {
  fileListToBundleFiles,
  readCaseBundle,
  textFilesToBundleFiles,
  zipToBundleFiles,
  type BundleFile,
  type ImportedCase,
} from '@/services/import/caseBundle';

export function useCaseImport(opts: {
  storage: IStorageService;
  isElectron: boolean;
  onImported: (result: ImportedCase) => Promise<void> | void;
  showToast: (message: string) => void;
  onError: (message: string) => void;
}) {
  const { storage, isElectron, onImported, showToast, onError } = opts;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const importCaseFiles = async (files: BundleFile[], origin: string) => {
    showToast('Importing investigation…');
    const bundle = await readCaseBundle(files, origin);
    await onImported(await storage.importProjectBundle(bundle));
  };

  const reportImportError = (err: unknown) => {
    console.error('Import failed:', err);
    onError(describeSaveError(err));
  };

  /** mode: 'any' = one native dialog for .zip / folder / project.md (macOS), else a specific kind. */
  const handleImportInvestigation = async (mode: 'any' | 'zip' | 'folder') => {
    const api = window.electronAPI;
    if (isElectron && api?.pickImport) {
      try {
        const sel = await api.pickImport(mode);
        if (!sel) return;
        if (!sel.ok) {
          onError(sel.error);
          return;
        }
        if (sel.kind === 'zip') await importCaseFiles(await zipToBundleFiles(sel.data.buffer.slice(sel.data.byteOffset, sel.data.byteOffset + sel.data.byteLength) as ArrayBuffer), sel.name);
        else await importCaseFiles(textFilesToBundleFiles(sel.files), sel.name);
      } catch (err) {
        reportImportError(err);
      }
      return;
    }
    (mode === 'folder' ? folderInputRef : fileInputRef).current?.click();
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await importCaseFiles(await zipToBundleFiles(await file.arrayBuffer()), file.name.replace(/\.zip$/i, ''));
    } catch (err) {
      reportImportError(err);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImportFolderChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    try {
      await importCaseFiles(fileListToBundleFiles(list), '');
    } catch (err) {
      reportImportError(err);
    } finally {
      if (folderInputRef.current) folderInputRef.current.value = '';
    }
  };

  /** Hidden inputs used by the browser build; render them once. */
  const hiddenInputs = (
    <>
      <input ref={fileInputRef} type="file" accept=".zip" onChange={handleImportFileChange} className="hidden" />
      <input
        ref={folderInputRef}
        type="file"
        // @ts-expect-error non-standard but widely supported folder picker
        webkitdirectory=""
        multiple
        onChange={handleImportFolderChange}
        className="hidden"
      />
    </>
  );

  return { importInvestigation: handleImportInvestigation, hiddenInputs };
}

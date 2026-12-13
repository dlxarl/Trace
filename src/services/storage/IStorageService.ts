import {
  Entity,
  GraphLayout,
  Note,
  Project,
  ProjectData,
  ProjectRemoveMode,
  ProjectSummary,
  Relationship,
  SearchResult,
  Source,
  StorageChangeEvent,
  StorageUsage,
  Workspace,
} from '@/types';
import type { CaseBundle, ImportedCase } from '../import/caseBundle';

export interface IStorageService {
  isDesktop(): boolean;
  getWorkspace(): Promise<Workspace>;
  saveWorkspace(workspace: Workspace): Promise<void>;
  
  // Projects
  listProjects(): Promise<ProjectSummary[]>;
  createProject(name: string, description?: string, id?: string): Promise<Project>;
  /** Rejects with a CaseReadError when some files cannot be read; never returns part of a case. */
  getProject(id: string): Promise<ProjectData | null>;
  saveProject(project: Project): Promise<void>;
  /**
   * Removes a project. mode (desktop only): 'delete' permanent (default),
   * 'keep' moves the folder out of TRACE but keeps the files, 'trash' sends it to the system Trash.
   */
  deleteProject(id: string, mode?: ProjectRemoveMode): Promise<void>;
  getStorageUsage(): Promise<StorageUsage>;
  /** Encrypts a case with a passphrase and removes the plain files (desktop only). */
  lockProject?(id: string, passphrase: string): Promise<void>;
  /** Decrypts a locked case; `wrong: true` when the passphrase did not match. */
  unlockProject?(id: string, passphrase: string): Promise<{ wrong?: boolean }>;

  // Entities
  saveEntity(projectId: string, entity: Entity): Promise<void>;
  deleteEntity(projectId: string, entityId: string): Promise<void>;

  // Relationships
  saveRelationship(projectId: string, rel: Relationship): Promise<void>;
  deleteRelationship(projectId: string, relId: string): Promise<void>;

  // Sources
  saveSource(projectId: string, source: Source): Promise<void>;
  deleteSource(projectId: string, sourceId: string): Promise<void>;

  // Notes
  saveNote(projectId: string, note: Note): Promise<void>;
  deleteNote(projectId: string, noteId: string): Promise<void>;

  // Graph Layout
  getGraphLayout(projectId: string): Promise<GraphLayout>;
  saveGraphLayout(projectId: string, layout: GraphLayout): Promise<void>;

  // Search & Indexing
  search(projectId: string, query: string): Promise<SearchResult[]>;
  rebuildIndex(projectId: string): Promise<void>;

  // Import / Export & File System
  exportProjectZip(projectId: string): Promise<Blob>;
  importProjectZip(file: File | ArrayBuffer): Promise<string>;
  /** Imports a case read from a zip or folder as a NEW project (never overwrites). */
  importProjectBundle(bundle: CaseBundle): Promise<ImportedCase>;
  openInExplorer(projectId?: string): Promise<boolean>;
  selectDirectory?(): Promise<string | null>;
  /** Name of the cloud service that syncs the working folder, or null (desktop only). */
  getCloudService?(): Promise<string | null>;
  /** Stops reading cases; getProject then rejects with a CaseReadError. */
  cancelRead?(): Promise<void>;
  onReadProgress?(listener: (p: { projectId: string; done: number; total: number }) => void): () => void;

  // Events & File Watching
  onStorageChange(listener: (event: StorageChangeEvent) => void): () => void;
}

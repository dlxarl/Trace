/** A case that was not read completely. It must never be shown, or saved, as if it were the whole case. */
export class CaseReadError extends Error {
  readonly reason: 'cancelled' | 'incomplete';
  /** Files that are still online or cannot be read, relative to the case folder. */
  readonly files: string[];
  constructor(reason: 'cancelled' | 'incomplete', files: string[] = []) {
    super(reason === 'cancelled' ? 'Loading was cancelled' : `${files.length} file(s) could not be read`);
    this.name = 'CaseReadError';
    this.reason = reason;
    this.files = files;
  }
}

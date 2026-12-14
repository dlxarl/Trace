/** Why a save failed, in words that help. */
export function describeSaveError(err: unknown): string {
  const name = err instanceof Error || err instanceof DOMException ? err.name : '';
  // Electron wraps errors of the main process: "Error invoking remote method 'entities:save': Error: …"
  const message = (err instanceof Error || err instanceof DOMException ? err.message : String(err ?? '')).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '');
  if (name === 'QuotaExceededError' || /quota/i.test(message)) return 'Browser storage is full. Export a case you no longer need here and delete it, then retry.';
  if (/ENOSPC/.test(message)) return 'The disk is full.';
  if (/EACCES|EPERM|EROFS/.test(message)) return 'Trace is not allowed to write to the case folder.';
  return message || 'Unknown error';
}

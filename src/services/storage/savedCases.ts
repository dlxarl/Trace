/** The prefix of case records in the web version's storage. */
export const KEY_PROJECT_PREFIX = 'trace_osint_project_';
export const SAMPLE_CASE_ID = 'project-getting-started';

/** The user's own cases in this browser, read without loading the app. The tutorial case does not count. */
export function savedCases(): { id: string; name: string }[] {
  const cases: { id: string; name: string }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(KEY_PROJECT_PREFIX)) continue;
      const id = key.slice(KEY_PROJECT_PREFIX.length);
      if (id === SAMPLE_CASE_ID) continue;
      const name = /^name:\s*(.+)$/m.exec(String(JSON.parse(localStorage.getItem(key) ?? '{}').project ?? ''))?.[1].trim();
      cases.push({ id, name: name?.replace(/^(['"])(.*)\1$/, '$2') || id });
    }
  } catch {
    /* storage blocked or unreadable: nothing to offer */
  }
  return cases.sort((a, b) => a.name.localeCompare(b.name));
}

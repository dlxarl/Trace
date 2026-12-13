/**
 * Combine an unsaved draft with a newer saved version of the same record, so
 * that editing in one place never undoes a change made in another.
 */

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Three-way merge by field. `base` is what the draft started from: fields the
 * draft changed win, everything else follows `incoming`. Objects such as
 * `attributes` are merged key by key; lists and text are taken whole.
 */
export function mergeDraft<T extends object>(base: T, draft: T, incoming: T): T {
  const b = base as Record<string, unknown>;
  const d = draft as Record<string, unknown>;
  const i = incoming as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(d), ...Object.keys(i)])) {
    if (isPlainObject(b[key]) && isPlainObject(d[key]) && isPlainObject(i[key])) {
      out[key] = mergeDraft(b[key], d[key], i[key]);
      continue;
    }
    const from = same(b[key], d[key]) ? i : d;
    if (key in from) out[key] = from[key];
  }
  return out as T;
}

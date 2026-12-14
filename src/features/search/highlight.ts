/**
 * Pure, XSS-safe text highlighting helper for search results.
 * Splits plain text into alternating matched / unmatched spans for React rendering.
 */

export interface HighlightSegment {
  text: string;
  match: boolean;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function splitHighlights(text: string, terms: string[]): HighlightSegment[] {
  if (!text) return [];
  const cleanTerms = [...new Set(terms.map((t) => t.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (cleanTerms.length === 0) return [{ text, match: false }];

  const pattern = new RegExp(`(${cleanTerms.map(escapeRegExp).join('|')})`, 'gi');
  const out: HighlightSegment[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(text)) !== null) {
    const idx = m.index;
    const matched = m[0];
    if (!matched) {
      pattern.lastIndex++;
      continue;
    }
    if (idx > lastIdx) {
      out.push({ text: text.slice(lastIdx, idx), match: false });
    }
    out.push({ text: matched, match: true });
    lastIdx = idx + matched.length;
  }

  if (lastIdx < text.length) {
    out.push({ text: text.slice(lastIdx), match: false });
  }

  return out.length > 0 ? out : [{ text, match: false }];
}

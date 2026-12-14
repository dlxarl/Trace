/**
 * Pure text extraction from preserved web page archives (MHTML / HTML).
 *
 * Browser & Node safe, dependency-free, unit-testable. Used to make existing
 * and newly captured `page.mhtml` archives searchable in Full-Text Search.
 */

export const MAX_EXTRACTED_CHARS = 120_000;

export function decodeQuotedPrintable(input: string): string {
  // Remove soft line breaks `=\r\n` or `=\n`
  const unwrapped = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unwrapped.length; i++) {
    if (unwrapped[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unwrapped.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unwrapped.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = unwrapped.charCodeAt(i);
      if (code < 128) {
        bytes.push(code);
      } else {
        const encoded = new TextEncoder().encode(unwrapped[i]);
        for (const b of encoded) bytes.push(b);
      }
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
}

function decodeBase64Utf8(input: string): string {
  const cleaned = input.replace(/\s+/g, '');
  try {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(cleaned, 'base64').toString('utf-8');
    }
    const bin = atob(cleaned);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: false }).decode(arr);
  } catch {
    return '';
  }
}

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  let text = html
    // Remove comments, scripts, styles, SVGs and noscript blocks
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|svg|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    // Turn block tags and <br> into line breaks
    .replace(/<(?:br|hr|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/header|\/footer|\/blockquote)\b[^>]*>/gi, '\n')
    // Strip remaining tags
    .replace(/<[^>]+>/g, ' ');

  // Decode common HTML entities
  const entities: Record<string, string> = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&mdash;': '—',
    '&ndash;': '–',
  };
  text = text.replace(/&(nbsp|amp|lt|gt|quot|#39|apos|mdash|ndash);/gi, (m) => entities[m.toLowerCase()] ?? m);
  text = text.replace(/&#(\d+);/g, (_m, dec) => {
    const n = Number(dec);
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
  });
  text = text.replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
    const n = parseInt(hex, 16);
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
  });

  return text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_EXTRACTED_CHARS);
}

/** Extracts readable plain text from an MHTML web archive (or raw HTML document). */
export function extractTextFromMhtml(raw: string): string {
  if (!raw || !raw.trim()) return '';

  const boundaryMatch = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(raw.slice(0, 4096));
  if (!boundaryMatch) {
    // Plain HTML or single-part document
    return stripHtmlToText(raw);
  }

  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const parts = raw.split(`--${boundary}`);
  const extractedParts: string[] = [];

  for (const part of parts.slice(1)) {
    if (part.startsWith('--')) break;
    const splitMatch = /\r?\n\r?\n/.exec(part);
    if (!splitMatch) continue;
    const headers = part.slice(0, splitMatch.index);
    const body = part.slice(splitMatch.index + splitMatch[0].length);

    const ctMatch = /Content-Type:\s*([^\r\n;]+)/i.exec(headers);
    const contentType = (ctMatch?.[1] ?? '').trim().toLowerCase();
    if (contentType !== 'text/html' && contentType !== 'text/plain') continue;

    const cteMatch = /Content-Transfer-Encoding:\s*([^\r\n]+)/i.exec(headers);
    const encoding = (cteMatch?.[1] ?? '').trim().toLowerCase();

    let decoded = body;
    if (encoding === 'quoted-printable') {
      decoded = decodeQuotedPrintable(body);
    } else if (encoding === 'base64') {
      decoded = decodeBase64Utf8(body);
    }

    const text = contentType === 'text/html' ? stripHtmlToText(decoded) : decoded.replace(/\s+/g, ' ').trim();
    if (text) extractedParts.push(text);
  }

  return extractedParts.join('\n\n').slice(0, MAX_EXTRACTED_CHARS);
}

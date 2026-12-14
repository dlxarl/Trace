/**
 * Pure CSV and OpenXML (.xlsx) exporters for the Records view.
 *
 * Respects the currently visible built-in and custom attribute columns,
 * uses JSZip (already bundled) so no extra spreadsheet dependency is required.
 */
import JSZip from 'jszip';
import { ENTITY_TYPES } from '@/types';
import type { BuiltinColumnKey, RecordColumnsConfig, RecordRow } from './buildRecords';

export interface ExportColumn {
  key: string;
  label: string;
  numeric?: boolean;
  valueOf: (row: RecordRow) => string | number;
}

const TYPE_LABEL = new Map<string, string>(ENTITY_TYPES.map((t) => [t.type, t.label]));

const BUILTIN_EXPORT_COLS: Record<BuiltinColumnKey, ExportColumn> = {
  type: { key: 'type', label: 'Type', valueOf: (r) => TYPE_LABEL.get(r.type) ?? r.type },
  links: { key: 'links', label: 'Links', numeric: true, valueOf: (r) => r.links },
  unsourced: { key: 'unsourced', label: 'Unsourced Links', numeric: true, valueOf: (r) => r.unsourced },
  rating: { key: 'rating', label: 'Best Rating', valueOf: (r) => r.rating },
  updated_at: { key: 'updated_at', label: 'Updated At', valueOf: (r) => r.updated_at },
  tags: { key: 'tags', label: 'Tags', valueOf: (r) => r.tags.join(', ') },
};

export function buildExportColumns(columns: RecordColumnsConfig): ExportColumn[] {
  const out: ExportColumn[] = [
    { key: 'id', label: 'ID', valueOf: (r) => r.id },
    { key: 'name', label: 'Name', valueOf: (r) => r.name },
    { key: 'aliases', label: 'Aliases', valueOf: (r) => r.aliases.join(', ') },
  ];

  for (const key of ['type', 'links', 'unsourced', 'rating', 'updated_at'] as BuiltinColumnKey[]) {
    if (columns.builtin.includes(key)) out.push(BUILTIN_EXPORT_COLS[key]);
  }

  for (const attr of columns.attributes) {
    out.push({
      key: `attr:${attr}`,
      label: attr,
      valueOf: (r) => r.attributes[attr] ?? '',
    });
  }

  if (columns.builtin.includes('tags')) {
    out.push(BUILTIN_EXPORT_COLS.tags);
  }

  return out;
}

/** Neutralizes spreadsheet formula injection (`=CMD(...)`, `+SUM(...)`, `@SUM(...)`) while preserving `+44...` phones and `@handles`. */
function safeSpreadsheetText(value: string): string {
  if (/^=/.test(value) || /^[+\-@]\s*[A-Za-z_][A-Za-z0-9_.]*\s*\(/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function csvCell(val: string | number): string {
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  const safe = safeSpreadsheetText(val);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/** RFC 4180 CSV with UTF-8 BOM so Excel opens Unicode/Cyrillic text cleanly. */
export function recordsToCsv(rows: RecordRow[], columns: RecordColumnsConfig): string {
  const cols = buildExportColumns(columns);
  const header = cols.map((c) => csvCell(c.label)).join(',');
  const lines = rows.map((row) => cols.map((c) => csvCell(c.valueOf(row))).join(','));
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`;
}

/** 0 -> A, 25 -> Z, 26 -> AA */
export function excelColumnName(index: number): string {
  let n = index;
  let name = '';
  while (n >= 0) {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  }
  return name;
}

function escapeXml(str: string): string {
  // Strip XML 1.0 disallowed control chars (except \t, \n, \r)
  let clean = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd)) {
      clean += str[i];
    }
  }
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(raw: string): string {
  const cleaned = raw.replace(/[:\\/?*[\]]+/g, ' ').trim();
  return (cleaned || 'Records').slice(0, 31);
}

/** Generates a standards-compliant OpenXML `.xlsx` workbook buffer. */
export async function recordsToXlsx(
  rows: RecordRow[],
  columns: RecordColumnsConfig,
  sheetTitle = 'Records',
): Promise<Uint8Array> {
  const cols = buildExportColumns(columns);
  const sheetName = escapeXml(sanitizeSheetName(sheetTitle));

  const xmlRows: string[] = [];

  // Row 1: bold header cells (style s="1")
  const headerCells = cols
    .map((c, idx) => `<c r="${excelColumnName(idx)}1" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(c.label)}</t></is></c>`)
    .join('');
  xmlRows.push(`<row r="1">${headerCells}</row>`);

  // Data rows (2..N+1)
  rows.forEach((row, rIdx) => {
    const rowNum = rIdx + 2;
    const cells = cols
      .map((c, cIdx) => {
        const ref = `${excelColumnName(cIdx)}${rowNum}`;
        const val = c.valueOf(row);
        if (c.numeric && typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}" t="n"><v>${val}</v></c>`;
        }
        const text = safeSpreadsheetText(String(val ?? ''));
        if (!text) return '';
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
      })
      .filter(Boolean)
      .join('');
    xmlRows.push(`<row r="${rowNum}">${cells}</row>`);
  });

  const colWidths = cols
    .map((c, idx) => {
      const width = c.numeric ? 14 : c.key === 'name' ? 28 : 20;
      return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
    })
    .join('');

  const lastCol = excelColumnName(Math.max(0, cols.length - 1));
  const lastRow = rows.length + 1;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${sheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:${lastCol}${lastRow}"/>
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <cols>${colWidths}</cols>
  <sheetData>${xmlRows.join('')}</sheetData>
</worksheet>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', rootRels);
  zip.file('xl/workbook.xml', workbook);
  zip.file('xl/_rels/workbook.xml.rels', workbookRels);
  zip.file('xl/styles.xml', styles);
  zip.file('xl/worksheets/sheet1.xml', worksheet);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

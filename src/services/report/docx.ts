/**
 * The report as a Word document (.docx), written directly as OpenXML with the
 * JSZip that is already bundled. Same model and same sections as the HTML report;
 * headings are real Word headings, so a table of contents can be added in Word.
 */
import JSZip from 'jszip';
import { escapeXml } from '@/utils/xml';
import { LAST_HASH_NOTE, type ReportModel } from './buildReport';
import type { ReportSection } from './sections';

/** A4 with 2 cm margins, in twentieths of a point. */
const TEXT_WIDTH = 9638;
const EMU_PER_TWIP = 635;

export interface DocxImages {
  /** PNG of the timeline, as a data URL. Word cannot be relied on to show SVG. */
  timeline?: string;
}

interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  colour?: string;
  size?: number;
}

function run(text: string, s: RunStyle = {}): string {
  const props = [
    s.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '',
    s.bold ? '<w:b/>' : '',
    s.italic ? '<w:i/>' : '',
    s.colour ? `<w:color w:val="${s.colour}"/>` : '',
    s.size ? `<w:sz w:val="${s.size}"/>` : '',
  ].join('');
  const body = escapeXml(text)
    .split('\n')
    .map((line) => `<w:t xml:space="preserve">${line}</w:t>`)
    .join('<w:br/>');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${body}</w:r>`;
}

const para = (content: string, style?: string, extra = '') =>
  `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>` : ''}${content}</w:p>`;

/** **bold**, *italic* and `code`; everything else is plain text. */
export function inlineRuns(text: string): string {
  const out: string[] = [];
  const re = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|(?<![\w*])\*(\S(?:[^*\n]*\S)?)\*(?![\w*])/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push(run(text.slice(at, m.index)));
    if (m[1] !== undefined) out.push(run(m[1], { code: true }));
    else if (m[2] !== undefined) out.push(run(m[2], { bold: true }));
    else out.push(run(m[3], { italic: true }));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(run(text.slice(at)));
  return out.join('');
}

function prose(text: string): string {
  const out: string[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (lines.length === 0) continue;
    if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) lines.forEach((l) => out.push(para(inlineRuns(l.replace(/^\s*[-*•]\s+/, '')), 'ListBullet')));
    else out.push(para(inlineRuns(lines.join('\n'))));
  }
  return out.join('');
}

interface Cell {
  xml: string;
  right?: boolean;
}
const cell = (text: string, style?: RunStyle): Cell => ({ xml: run(text, style) });

function table(heads: string[], widths: number[], rows: Cell[][]): string {
  const total = widths.reduce((a, b) => a + b, 0);
  const w = widths.map((x) => Math.round((x / total) * TEXT_WIDTH));
  const tc = (c: Cell, i: number) =>
    `<w:tc><w:tcPr><w:tcW w:w="${w[i]}" w:type="dxa"/></w:tcPr>${para(c.xml, 'TableText', c.right ? '<w:jc w:val="right"/>' : '')}</w:tc>`;
  const line = (cells: Cell[], head = false) => `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>${cells.map(tc).join('')}</w:tr>`;
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders><w:bottom w:val="single" w:sz="4" w:space="0" w:color="C3C4C9"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E1E2E5"/></w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${w.map((x) => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>` +
    line(heads.map((h) => cell(h, { bold: true, colour: '666970' })), true) +
    rows.map((r) => line(r)).join('') +
    `</w:tbl>${para('', undefined, '<w:spacing w:after="60"/>')}`
  );
}

/** Pixel size from the header of a PNG data URL, or null when it is not a PNG. */
export function pngOf(dataUrl: string): { base64: string; width: number; height: number } | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  try {
    const head = Uint8Array.from(atob(m[1].slice(0, 32)), (c) => c.charCodeAt(0));
    if (head[0] !== 0x89 || head[1] !== 0x50) return null;
    const view = new DataView(head.buffer);
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    return width > 0 && height > 0 ? { base64: m[1], width, height } : null;
  } catch {
    return null;
  }
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const heading = (id: string, name: string, level: number, size: number, before: number) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${level}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;

const STYLES = `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/></w:rPr></w:style>
${heading('Heading1', 'heading 1', 0, 30, 320)}${heading('Heading2', 'heading 2', 1, 24, 200)}
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:spacing w:after="40"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="30" w:after="30" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Meta"><w:name w:val="Meta"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:color w:val="666970"/><w:sz w:val="18"/></w:rPr></w:style>
</w:styles>`;

const NUMBERING = `${XML}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${[0, 1]
  .map((l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${l ? '–' : '•'}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (l + 1)}" w:hanging="260"/></w:pPr></w:lvl>`)
  .join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

export async function renderReportDocx(m: ReportModel, images: DocxImages = {}): Promise<Uint8Array> {
  const zip = new JSZip();
  const rels: string[] = [
    `<Relationship Id="rStyles" Type="${REL}/styles" Target="styles.xml"/>`,
    `<Relationship Id="rNumbering" Type="${REL}/numbering" Target="numbering.xml"/>`,
    `<Relationship Id="rFooter" Type="${REL}/footer" Target="footer1.xml"/>`,
  ];
  let count = 0;

  /** Only http(s) addresses become links. */
  const link = (url: string): string => {
    if (!/^https?:\/\//i.test(url)) return run(url);
    const id = `rLink${++count}`;
    rels.push(`<Relationship Id="${id}" Type="${REL}/hyperlink" Target="${escapeXml(url)}" TargetMode="External"/>`);
    return `<w:hyperlink r:id="${id}">${run(url, { colour: '2F7D77' })}</w:hyperlink>`;
  };
  const picture = (dataUrl: string | undefined, name: string): string => {
    const png = dataUrl ? pngOf(dataUrl) : null;
    if (!png) return '';
    const id = ++count;
    zip.file(`word/media/image${id}.png`, png.base64, { base64: true });
    rels.push(`<Relationship Id="rImage${id}" Type="${REL}/image" Target="media/image${id}.png"/>`);
    // At most as wide as the text and two thirds of a page tall; small pictures are not blown up (15 twips = 1 px).
    const scale = Math.min(15, TEXT_WIDTH / png.width, 9000 / png.height);
    const cx = Math.round(png.width * scale * EMU_PER_TWIP);
    const cy = Math.round(png.height * scale * EMU_PER_TWIP);
    const label = escapeXml(name);
    return para(
      `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${label}" descr="${label}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${label}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImage${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
    );
  };
  const refs = (ns: number[]): Cell => ({
    xml: ns.length
      ? ns.map((n) => `<w:hyperlink w:anchor="source${n}">${run(`[S${n}]`, { colour: '2F7D77' })}</w:hyperlink>`).join(run(' '))
      : run('—'),
  });

  const has = (s: ReportSection) => m.sections.includes(s);
  const h1 = (t: string) => para(run(t), 'Heading1');
  const h2 = (t: string) => para(run(t), 'Heading2');
  const b: string[] = [];

  b.push(para(run(m.title), 'Title'));
  b.push(para(run(`Investigation report · generated ${m.generatedAt.slice(0, 16).replace('T', ' ')} UTC${m.author ? ` · ${m.author}` : ''}`), 'Meta'));
  if (has('summary') && m.brief) b.push(h1('Summary'), prose(m.brief));
  if (has('stats')) b.push(h1('At a glance'), table(['Measure', 'Value'], [3, 1], m.stats.map((s) => [cell(s.label), { ...cell(s.value), right: true }])));
  const graph = has('graph') ? picture(m.graphImage, 'Investigation graph') : '';
  if (graph) b.push(h1('Graph'), graph);
  if (m.timeline) {
    const drawn = picture(images.timeline, 'Timeline of dated relationships');
    b.push(h1('Timeline'));
    if (drawn) b.push(drawn);
    if (drawn && m.timeline.left > 0) b.push(para(run(`${m.timeline.left} later period(s) are not drawn.`), 'Meta'));
    if (!drawn) b.push(table(['Period', 'Relationship', 'Type'], [3, 5, 2], m.timeline.periods.map((p) => [cell(p.period), cell(p.label), cell(p.type)])));
  }
  if (has('keyEntities') && m.keyEntities.length) {
    b.push(h1('Key entities'), table(['Entity', 'Type', 'Links'], [5, 3, 1], m.keyEntities.map((k) => [cell(k.name), cell(k.type), { ...cell(String(k.links)), right: true }])));
  }
  if (has('findings')) {
    b.push(h1('Findings'));
    if (m.claims.length === 0) b.push(para(run('No relationships recorded.')));
    else {
      b.push(
        table(
          ['From', 'Relationship', 'To', 'Period', 'Status', 'Conf.', 'Sources'],
          [20, 16, 20, 14, 15, 8, 11],
          m.claims.map((c) => [cell(c.from), cell(`${c.type} ${c.directed ? '→' : '—'}`), cell(c.to), cell(c.period || '—'), cell(`${c.status} · ${c.evidenceClass}`), cell(c.confidence || '—'), refs(c.refs)]),
        ),
      );
      const explained = m.claims.filter((c) => c.explanation);
      if (explained.length) {
        b.push(h2('Reasoning'));
        explained.forEach((c) => b.push(para(run(`${c.from} ${c.directed ? '→' : '—'} ${c.to} (${c.type}). `, { bold: true }) + inlineRuns(c.explanation.replace(/\n+/g, ' ')))));
      }
      if (m.unsourcedCount > 0) b.push(para(run(`${m.unsourcedCount} relationship(s) cite no source and should be read as unverified.`, { italic: true })));
    }
  }
  if (has('entities')) {
    b.push(h1('Entities'));
    m.entityGroups.forEach((g) => {
      b.push(h2(`${g.type} (${g.entities.length})`));
      g.entities.forEach((en) => {
        b.push(para(run(en.name, { bold: true }) + (en.aliases.length ? run(` aka ${en.aliases.join(', ')}`, { colour: '666970' }) : ''), 'ListBullet'));
        en.attributes.forEach(([k, v]) => b.push(para(run(`${k}: `) + link(v), 'ListBullet', '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>')));
      });
    });
  }
  if (has('sources')) {
    b.push(h1('Sources'));
    if (m.sources.length === 0) b.push(para(run('No sources recorded.')));
    m.sources.forEach((s) => {
      b.push(
        para(
          `<w:bookmarkStart w:id="${s.n}" w:name="source${s.n}"/>${run(`[S${s.n}] `, { colour: '2F7D77' })}${run(s.title, { bold: true })}${s.rating ? run(`  ${s.rating}`) : ''}<w:bookmarkEnd w:id="${s.n}"/>`,
          undefined,
          '<w:keepNext/><w:spacing w:before="120" w:after="20"/>',
        ),
      );
      b.push(para(run([s.type, s.accessed ? `accessed ${s.accessed}` : '', s.ratingText, `cited by ${s.cited}`].filter(Boolean).join(' · ')), 'Meta'));
      if (s.url) b.push(para(link(s.url), 'Meta'));
      if (s.archiveUrl) b.push(para(run('Archived: ') + link(s.archiveUrl), 'Meta'));
      s.captures.forEach((c) => {
        b.push(para(run(`Preserved copy ${c.at.slice(0, 19).replace('T', ' ')} UTC`), 'Meta'));
        c.files.forEach((f) => b.push(para(run(`${f.name} — SHA-256 ${f.sha256}`, { code: true, size: 15 }), 'Meta')));
      });
    });
  }
  if (m.custody) {
    const c = m.custody;
    b.push(h1('Chain of custody'), para(run(`${c.chain} Checked ${c.checkedAt} UTC.`, { bold: !c.intact })));
    b.push(para(run('Last log hash: ') + run(c.lastHash, { code: true, size: 17 })), para(run(LAST_HASH_NOTE), 'Meta'));
    if (c.files.length) {
      b.push(
        h2('Files'),
        table(['File and SHA-256', 'State'], [8, 1.4], c.files.map((f) => [{ xml: run(`${f.path}\n`) + run(f.sha256, { code: true, size: 15 }) }, cell(f.status, f.status === 'intact' ? {} : { bold: true, colour: 'B04F4F' })])),
      );
    }
    if (c.unlogged.length) b.push(para(run(`Not in the log: ${c.unlogged.join(', ')}`, { italic: true })));
    if (c.events.length) {
      b.push(h2('Evidence log'), table(['#', 'Time (UTC)', 'Event', 'Program'], [0.6, 2.4, 6, 2.2], c.events.map((e) => [cell(String(e.n)), cell(e.at), cell(e.what), cell(e.tool)])));
    }
  }
  if (m.notes.length) {
    b.push(h1('Notes'));
    m.notes.forEach((n) => b.push(h2(n.title), prose(n.body)));
  }
  b.push(para(run(`Generated with TRACE${m.appVersion ? ` ${m.appVersion}` : ''}. Statuses reflect the investigator's assessment at the time of export.`), 'Meta', '<w:spacing w:before="360"/>'));

  const field = (name: string) => `<w:fldSimple w:instr="${name}">${run('1')}</w:fldSimple>`;
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${[
      ['/word/document.xml', 'wordprocessingml.document.main'],
      ['/word/styles.xml', 'wordprocessingml.styles'],
      ['/word/numbering.xml', 'wordprocessingml.numbering'],
      ['/word/footer1.xml', 'wordprocessingml.footer'],
    ]
      .map(([part, type]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`)
      .join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
  );
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rDoc" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rCore" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  zip.file(
    'docProps/core.xml',
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(m.title)}</dc:title><dc:creator>${escapeXml(m.author ?? 'TRACE')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${m.generatedAt.slice(0, 19)}Z</dcterms:created></cp:coreProperties>`,
  );
  zip.file('word/styles.xml', STYLES);
  zip.file('word/numbering.xml', NUMBERING);
  zip.file('word/footer1.xml', `${XML}<w:ftr ${W}>${para(`${run(`${m.title} · `)}${field('PAGE')}${run(' / ')}${field('NUMPAGES')}`, 'Meta', '<w:jc w:val="right"/>')}</w:ftr>`);
  zip.file(
    'word/document.xml',
    `${XML}<w:document ${W}><w:body>${b.join('')}<w:sectPr><w:footerReference w:type="default" r:id="rFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="600" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  );
  zip.file('word/_rels/document.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

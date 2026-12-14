/** What a report contains, and the ready-made selections offered in the export dialog. */
export type ReportSection = 'summary' | 'stats' | 'graph' | 'timeline' | 'keyEntities' | 'findings' | 'entities' | 'sources' | 'custody' | 'notes';

/** In the order they are printed. */
export const REPORT_SECTIONS: { id: ReportSection; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'stats', label: 'At a glance' },
  { id: 'graph', label: 'Graph' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'keyEntities', label: 'Key entities' },
  { id: 'findings', label: 'Findings' },
  { id: 'entities', label: 'Entities' },
  { id: 'sources', label: 'Sources' },
  { id: 'custody', label: 'Chain of custody' },
  { id: 'notes', label: 'Investigator notes' },
];

export type ReportTemplateId = 'brief' | 'full' | 'custody';
export interface ReportTemplate {
  id: ReportTemplateId;
  label: string;
  hint: string;
  sections: ReportSection[];
  includeAttributes: boolean;
  includeReasoning: boolean;
  includeHashes: boolean;
}

export const REPORT_TEMPLATES: ReportTemplate[] = [
  {
    id: 'brief',
    label: 'Short brief',
    hint: 'One or two pages: the summary, the graph and what was found',
    sections: ['summary', 'stats', 'graph', 'keyEntities', 'findings', 'sources'],
    includeAttributes: false,
    includeReasoning: false,
    includeHashes: false,
  },
  {
    id: 'full',
    label: 'Full report',
    hint: 'Everything except working notes and the evidence log',
    sections: ['summary', 'stats', 'graph', 'timeline', 'keyEntities', 'findings', 'entities', 'sources'],
    includeAttributes: true,
    includeReasoning: true,
    includeHashes: true,
  },
  {
    id: 'custody',
    label: 'Chain of custody',
    hint: 'Sources, preserved copies with their hashes, and the evidence log',
    sections: ['sources', 'custody'],
    includeAttributes: false,
    includeReasoning: false,
    includeHashes: true,
  },
];

/** Findings refer to numbered sources, so a report with findings always lists them. */
export function normaliseSections(chosen: Iterable<ReportSection>): ReportSection[] {
  const set = new Set(chosen);
  if (set.has('findings')) set.add('sources');
  return REPORT_SECTIONS.map((s) => s.id).filter((id) => set.has(id));
}

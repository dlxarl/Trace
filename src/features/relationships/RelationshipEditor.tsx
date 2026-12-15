import React from 'react';
import { EditorLayout, Field, FieldGrid, FormSection } from '@/components/common/EditorForm';
import { useEditorDraft } from '@/hooks/useEditorDraft';
import { draftKey } from '@/services/drafts';
import {
  ProjectData,
  Relationship,
  RelationshipStatus,
  RELATIONSHIP_STATUSES,
  parsePartialDate,
  EVIDENCE_CLASSES,
  evidenceClassOf,
} from '@/types';
import { StatusBadge } from '@/components/common/StatusBadge';
import { MarkdownEditor } from '@/components/common/MarkdownEditor';
import { EntityIcon } from '@/components/common/EntityIcon';
import { ExternalLink, AlertCircle, Layers } from 'lucide-react';
import { Select } from '@/components/common/Select';

interface RelationshipEditorProps {
  relationship: Relationship;
  projectData: ProjectData;
  /** Rejects when the record was not written. */
  onSave: (rel: Relationship, opts: { auto: boolean }) => Promise<void>;
  /** The record as stored now; null when it was deleted. */
  onLoad: () => Promise<Relationship | null>;
  onDelete: (relId: string) => void;
  onOpenEntity: (entityId: string) => void;
  onOpenSource: (sourceId: string) => void;
  onShowInGraph: (relId: string) => void;
}

const COMMON_RELATIONSHIP_TYPES = [
  'operates',
  'owns',
  'works_for',
  'resolves_to',
  'registered',
  'associated_with',
  'finances',
  'controls',
  'promotes',
  'director_of',
  'located_at',
  'communicates_with',
  'member_of',
  'mentioned_in',
];

const badDate = (value?: string) => !!value && !parsePartialDate(value);

export const RelationshipEditor: React.FC<RelationshipEditorProps> = ({
  relationship,
  projectData,
  onSave,
  onLoad,
  onDelete,
  onOpenEntity,
  onOpenSource,
  onShowInGraph,
}) => {
  const { draft, isDirty, canSave, update, save } = useEditorDraft(relationship, {
    draftKey: draftKey(projectData.project.id, 'relationship', relationship.id),
    onSave,
    load: onLoad,
    prepare: (d) => {
      if (!d.source_entity || !d.target_entity || !d.type.trim()) return null;
      // An invalid date would be dropped on the next load, so it must be fixed first.
      return badDate(d.valid_from) || badDate(d.valid_to) ? null : d;
    },
  });
  // Only a relationship that already points at itself may keep doing so.
  const allowSelfRef = relationship.source_entity === relationship.target_entity;

  const toggleEvidence = (sourceId: string) =>
    update({ evidence: draft.evidence.includes(sourceId) ? draft.evidence.filter((id) => id !== sourceId) : [...draft.evidence, sourceId] });

  const endpoint = (key: 'source_entity' | 'target_entity', label: string, exclude?: string) => {
    const id = draft[key];
    const entity = projectData.entities.find((e) => e.id === id);
    return (
      <Field label={label} required error={!entity && !!id && `Entity “${id}” not found`}>
        {(fieldId) => (
          <div className="flex items-center gap-1.5">
            <Select id={fieldId} value={id} onChange={(e) => update({ [key]: e.target.value })} className="t-input">
              <option value="" disabled>
                Select entity…
              </option>
              {projectData.entities
                .filter((e) => allowSelfRef || e.id !== exclude)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.type})
                  </option>
                ))}
            </Select>
            {entity && (
              <button type="button" onClick={() => onOpenEntity(entity.id)} className="t-btn !px-1.5 shrink-0" title={`Open ${entity.name}`} aria-label={`Open ${entity.name}`}>
                <EntityIcon type={entity.type} className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </Field>
    );
  };

  const missingSources = draft.evidence.filter((id) => !projectData.sources.some((s) => s.id === id));

  return (
    <EditorLayout
      id={draft.id}
      title={draft.type || 'Relationship'}
      dirty={isDirty}
      canSave={canSave}
      onSave={save}
      onDelete={() => onDelete(draft.id)}
      deleteLabel="Delete relationship"
      meta={<StatusBadge status={draft.status} size="sm" />}
      actions={
        <button type="button" onClick={() => onShowInGraph(draft.id)} className="t-btn">
          <Layers className="w-3.5 h-3.5 opacity-70" />
          <span>Show in graph</span>
        </button>
      }
    >
      <FormSection title="Connection">
        <FieldGrid>
          {endpoint('source_entity', 'From')}
          {endpoint('target_entity', 'To', draft.source_entity)}
          <Field label="Type" required error={!draft.type.trim() && 'Type is required.'}>
            {(id) => (
              <>
                <input id={id} type="text" list="rel-types" value={draft.type} onChange={(e) => update({ type: e.target.value })} placeholder="e.g. operates, owns…" className="t-input font-mono" />
                <datalist id="rel-types">
                  {COMMON_RELATIONSHIP_TYPES.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Direction">
            <Select value={draft.directed ? 'directed' : 'undirected'} onChange={(e) => update({ directed: e.target.value === 'directed' })} className="t-input">
              <option value="directed">Directed (→)</option>
              <option value="undirected">Undirected (↔)</option>
            </Select>
          </Field>
          {(['valid_from', 'valid_to'] as const).map((k) => (
            <Field key={k} label={k === 'valid_from' ? 'Held from' : 'Held until (empty if ongoing)'} error={badDate(draft[k]) && 'Use YYYY, YYYY-MM or YYYY-MM-DD.'}>
              <input
                type="text"
                value={draft[k] || ''}
                onChange={(e) => update({ [k]: e.target.value.trim() || undefined })}
                placeholder="YYYY, YYYY-MM or YYYY-MM-DD"
                className="t-input font-mono"
                spellCheck={false}
              />
            </Field>
          ))}
        </FieldGrid>
      </FormSection>

      <FormSection title="Verification">
        <FieldGrid>
          <Field label="Status" required hint={`Evidence class: ${EVIDENCE_CLASSES.find((c) => c.cls === evidenceClassOf(draft.status))?.label ?? '—'}`}>
            <Select value={draft.status} onChange={(e) => update({ status: e.target.value as RelationshipStatus })} className="t-input">
              {RELATIONSHIP_STATUSES.map((st) => (
                <option key={st.status} value={st.status}>
                  {st.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Confidence" hint="A working estimate, never proof in itself.">
            {(id) => (
              <div className="flex items-center gap-2 h-[24px]">
                <input
                  id={id}
                  type="range"
                  min="0"
                  max="100"
                  value={draft.confidence ?? 50}
                  onChange={(e) => update({ confidence: parseInt(e.target.value, 10) })}
                  className={`flex-1 min-w-0 accent-[var(--t-accent)] cursor-pointer ${draft.confidence == null ? 'opacity-40' : ''}`}
                />
                <span className="w-[52px] text-right font-mono text-[11.5px] text-zinc-300 tabular-nums">{draft.confidence != null ? `${draft.confidence}%` : 'Not set'}</span>
                <button type="button" className="t-btn" disabled={draft.confidence == null} onClick={() => update({ confidence: null })}>
                  Clear
                </button>
              </div>
            )}
          </Field>
        </FieldGrid>
      </FormSection>

      <FormSection title="Evidence" count={draft.evidence.length}>
        {projectData.sources.length === 0 && missingSources.length === 0 ? (
          <p className="text-[11.5px] text-zinc-500">This case has no sources yet.</p>
        ) : (
          <div className="rounded-[3px] border border-[var(--t-border)] divide-y divide-[var(--t-border-subtle)]">
            {missingSources.map((id) => (
              <div key={id} className="flex items-center gap-2 px-2.5 py-1.5 text-[12px] text-rose-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="flex-1 min-w-0 truncate">
                  Missing source <span className="font-mono text-[11px]">{id}</span>
                </span>
                <button type="button" onClick={() => toggleEvidence(id)} className="t-btn">
                  Remove
                </button>
              </div>
            ))}
            {projectData.sources.map((src) => (
              <div key={src.id} className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-[var(--t-hover)]">
                <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer">
                  <input type="checkbox" checked={draft.evidence.includes(src.id)} onChange={() => toggleEvidence(src.id)} className="accent-[var(--t-accent)] shrink-0" />
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] text-zinc-200">{src.title}</span>
                    <span className="block truncate font-mono text-[10.5px] text-zinc-500">
                      {[src.source_type, src.accessed_at && `captured ${String(src.accessed_at).slice(0, 10)}`, src.url].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </label>
                <button type="button" onClick={() => onOpenSource(src.id)} className="t-icon-btn" title="Open source" aria-label={`Open ${src.title}`}>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </FormSection>

      <FormSection title="Explanation">
        <MarkdownEditor
          value={draft.markdownBody}
          onChange={(val) => update({ markdownBody: val })}
          onWikilinkClick={(target) => {
            const ent = projectData.entities.find((e) => e.id === target || e.name === target);
            if (ent) onOpenEntity(ent.id);
          }}
        />
      </FormSection>
    </EditorLayout>
  );
};

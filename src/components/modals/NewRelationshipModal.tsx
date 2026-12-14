import React, { useEffect, useState } from 'react';
import { Dialog } from '@/components/common/Dialog';
import { ProjectData, Relationship, RelationshipStatus, RELATIONSHIP_STATUSES } from '@/types';
import { Select } from '@/components/common/Select';

interface NewRelationshipModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (rel: Relationship) => void;
  projectData: ProjectData;
  defaultSourceId?: string;
  defaultTargetId?: string;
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

export const NewRelationshipModal: React.FC<NewRelationshipModalProps> = ({
  isOpen,
  onClose,
  onCreate,
  projectData,
  defaultSourceId,
  defaultTargetId,
}) => {
  const [sourceId, setSourceId] = useState<string>('');
  const [targetId, setTargetId] = useState<string>('');
  const [type, setType] = useState<string>('associated_with');
  const [status, setStatus] = useState<RelationshipStatus>('candidate');
  const [confidence, setConfidence] = useState<number | null>(null);
  const [directed, setDirected] = useState<boolean>(true);

  useEffect(() => {
    if (isOpen && projectData.entities.length > 0) {
      const src =
        defaultSourceId && projectData.entities.some((e) => e.id === defaultSourceId)
          ? defaultSourceId
          : projectData.entities[0].id;
      let tgt =
        defaultTargetId && projectData.entities.some((e) => e.id === defaultTargetId)
          ? defaultTargetId
          : undefined;
      if (!tgt || tgt === src) {
        const other = projectData.entities.find((e) => e.id !== src);
        tgt = other ? other.id : src;
      }
      setSourceId(src);
      setTargetId(tgt);
      setType('associated_with');
      setStatus('candidate');
      setConfidence(null);
      setDirected(true);
    }
  }, [isOpen, defaultSourceId, defaultTargetId, projectData]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceId || !targetId || !type.trim()) return;

    const now = new Date().toISOString();
    const id = `rel-${Date.now().toString(36)}`;

    const newRel: Relationship = {
      id,
      type: type.trim(),
      source_entity: sourceId,
      target_entity: targetId,
      directed,
      status,
      confidence,
      evidence: [],
      created_at: now,
      markdownBody: `# Relationship: ${type.trim()}\n\n## Explanation\n\nDocument reason for relationship hypothesis.\n\n## Evidence\n\nAdd supporting observations.`,
    };

    onCreate(newRel);
    onClose();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="New relationship"
      width={500}
      footer={
        <>
          <button type="button" onClick={onClose} className="t-btn">
            Cancel
          </button>
          <button
            type="submit"
            form="new-rel-form"
            disabled={!sourceId || !targetId || !type.trim()}
            className="t-btn t-btn-primary"
          >
            Create relationship
          </button>
        </>
      }
    >
      <form id="new-rel-form" onSubmit={handleSubmit} className="p-3.5 space-y-3.5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Source entity *</label>
            <Select
              aria-label="Source entity"
              value={sourceId}
              onChange={(e) => {
                const newSrc = e.target.value;
                setSourceId(newSrc);
                if (targetId === newSrc) {
                  const other = projectData.entities.find((ent) => ent.id !== newSrc);
                  if (other) setTargetId(other.id);
                }
              }}
              className="t-input"
              required
            >
              {projectData.entities.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.type})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Target entity *</label>
            <Select
              aria-label="Target entity"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="t-input"
              required
            >
              {projectData.entities.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.type})
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div>
          <label htmlFor="new-rel-type" className="block text-[11px] text-zinc-500 mb-1">
            Predicate / relationship type *
          </label>
          <input
            id="new-rel-type"
            type="text"
            list="modal-rel-types"
            value={type}
            onChange={(e) => setType(e.target.value)}
            placeholder="e.g. operates, owns, registered…"
            className="t-input font-mono"
            required
          />
          <datalist id="modal-rel-types">
            {COMMON_RELATIONSHIP_TYPES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Verification status *</label>
            <Select
              aria-label="Verification status"
              value={status}
              onChange={(e) => setStatus(e.target.value as RelationshipStatus)}
              className="t-input"
            >
              {RELATIONSHIP_STATUSES.map((s) => (
                <option key={s.status} value={s.status}>
                  {s.label} ({s.borderStyle})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <div className="block text-[11px] text-zinc-500 mb-1">Direction</div>
            <label className="flex items-center gap-2 h-[24px] cursor-pointer text-zinc-200">
              <input
                type="checkbox"
                checked={directed}
                onChange={(e) => setDirected(e.target.checked)}
                className="accent-[var(--t-accent)]"
              />
              <span>Directed (Source → Target)</span>
            </label>
          </div>
        </div>
      </form>
    </Dialog>
  );
};

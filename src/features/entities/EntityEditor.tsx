import React, { useMemo, useRef, useState } from 'react';
import { ChipInput, EditorLayout, Field, FieldGrid, FormSection } from '@/components/common/EditorForm';
import { useEditorDraft } from '@/hooks/useEditorDraft';
import { draftKey } from '@/services/drafts';
import { ATTRIBUTE_PRESETS, isEditableValue, isLocationKey, isPhotoKey, keepValueTypes } from './attributes';
import {
  Entity,
  EntityType,
  ENTITY_TYPES,
  ProjectData,
} from '@/types';
import { EntityIcon, getEntityTypeColor } from '@/components/common/EntityIcon';
import { MarkdownEditor } from '@/components/common/MarkdownEditor';
import { StatusBadge } from '@/components/common/StatusBadge';
import { MapModal } from '@/components/modals/MapModal';
import { GitMerge, Image as ImageIcon, Layers, MapPin, Plus, Upload, X } from 'lucide-react';
import { Select } from '@/components/common/Select';

interface EntityEditorProps {
  entity: Entity;
  projectData: ProjectData;
  /** Rejects when the record was not written. */
  onSave: (entity: Entity, opts: { auto: boolean }) => Promise<void>;
  /** The record as stored now; null when it was deleted. */
  onLoad: () => Promise<Entity | null>;
  onDelete: (entityId: string) => void;
  onOpenEntity: (entityId: string) => void;
  onOpenRelationship: (relationshipId: string) => void;
  onCreateRelationship: (sourceId: string) => void;
  onShowInGraph: (entityId: string) => void;
  onMerge?: (entityId: string) => void;
}

export const EntityEditor: React.FC<EntityEditorProps> = ({
  entity,
  projectData,
  onSave,
  onLoad,
  onDelete,
  onOpenEntity,
  onOpenRelationship,
  onCreateRelationship,
  onShowInGraph,
  onMerge,
}) => {
  const { draft, isDirty, canSave, update, save } = useEditorDraft(entity, {
    draftKey: draftKey(projectData.project.id, 'entity', entity.id),
    onSave,
    load: onLoad,
    prepare: (d) => (d.name.trim() ? { ...d, name: d.name.trim(), attributes: keepValueTypes(d.attributes, entity.attributes) } : null),
  });
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  /** Photo URL being typed; null while the field is closed. */
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [mapQuery, setMapQuery] = useState<string | null>(null);
  const newKeyRef = useRef<HTMLInputElement>(null);
  const photoFileRef = useRef<HTMLInputElement>(null);

  const setAttribute = (key: string, value: unknown) => update({ attributes: { ...draft.attributes, [key]: value } });
  const removeAttributes = (matches: (key: string) => boolean) =>
    update({ attributes: Object.fromEntries(Object.entries(draft.attributes).filter(([k]) => !matches(k))) });

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setAttribute('photo', reader.result as string);
    reader.readAsDataURL(file);
  };
  const applyPhotoUrl = () => {
    if (!photoUrl?.trim()) return;
    setAttribute('photo', photoUrl.trim());
    setPhotoUrl(null);
  };

  const key = newKey.trim();
  const keyTaken = key in draft.attributes;
  const addAttribute = () => {
    if (!key || keyTaken) return;
    setAttribute(key, newValue.trim());
    setNewKey('');
    setNewValue('');
    newKeyRef.current?.focus();
  };

  const photo = draft.attributes.photo || draft.attributes.image || draft.attributes.avatar;
  const attributes = Object.entries(draft.attributes).filter(([k]) => !isPhotoKey(k));
  const relationships = projectData.relationships.filter((r) => r.source_entity === entity.id || r.target_entity === entity.id);
  const knownTags = useMemo(() => [...new Set(projectData.entities.flatMap((e) => e.tags))].sort(), [projectData.entities]);
  const entityName = (id: string) => projectData.entities.find((e) => e.id === id)?.name ?? id;
  const color = getEntityTypeColor(draft.type);

  return (
    <>
      <EditorLayout
        id={draft.id}
        title={draft.name}
        dirty={isDirty}
        canSave={canSave}
        onSave={save}
        onDelete={() => onDelete(draft.id)}
        deleteLabel="Delete entity"
        leading={
          <div className="w-7 h-7 rounded-[3px] overflow-hidden flex items-center justify-center border shrink-0" style={{ backgroundColor: `${color}18`, borderColor: `${color}40`, color }}>
            {photo ? <img src={photo} alt="" className="w-full h-full object-cover" /> : <EntityIcon type={draft.type} size={22} />}
          </div>
        }
        actions={
          <>
            <button type="button" onClick={() => onShowInGraph(draft.id)} className="t-btn">
              <Layers className="w-3.5 h-3.5 opacity-70" />
              <span>Show in graph</span>
            </button>
            {onMerge && (
              <button type="button" onClick={() => onMerge(draft.id)} className="t-btn" title="Merge duplicate entities into one">
                <GitMerge className="w-3.5 h-3.5 opacity-70" />
                <span>Merge…</span>
              </button>
            )}
          </>
        }
      >
        <FormSection
          title="Details"
          actions={
            <>
              <input ref={photoFileRef} type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
              <button type="button" onClick={() => photoFileRef.current?.click()} className="t-btn">
                <Upload className="w-3.5 h-3.5 opacity-70" />
                <span>Upload photo</span>
              </button>
              <button type="button" onClick={() => setPhotoUrl(photoUrl === null ? '' : null)} className="t-btn" aria-expanded={photoUrl !== null}>
                <ImageIcon className="w-3.5 h-3.5 opacity-70" />
                <span>Photo URL</span>
              </button>
              {photo && (
                <button type="button" onClick={() => removeAttributes(isPhotoKey)} className="t-btn t-btn-danger">
                  Remove photo
                </button>
              )}
            </>
          }
        >
          {photoUrl !== null && (
            <Field label="Photo URL">
              {(id) => (
                <div className="flex items-center gap-1.5">
                  <input
                    id={id}
                    autoFocus
                    type="text"
                    value={photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyPhotoUrl();
                      else if (e.key === 'Escape') setPhotoUrl(null);
                    }}
                    placeholder="https://…"
                    className="t-input flex-1"
                  />
                  <button type="button" onClick={applyPhotoUrl} disabled={!photoUrl.trim()} className="t-btn t-btn-primary">
                    Apply
                  </button>
                </div>
              )}
            </Field>
          )}
          <FieldGrid>
            <Field label="Name" required error={!draft.name.trim() && 'Name is required.'}>
              <input type="text" value={draft.name} onChange={(e) => update({ name: e.target.value })} className={`t-input ${draft.name.trim() ? '' : '!border-rose-500/70'}`} />
            </Field>
            <Field label="Type" required>
              {(id) => (
                <div className="flex items-center gap-1.5">
                  <Select id={id} value={draft.type} onChange={(e) => update({ type: e.target.value as EntityType })} className="t-input">
                    {ENTITY_TYPES.map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                  {draft.type === 'location' && (
                    <button type="button" onClick={() => setMapQuery(draft.name)} className="t-btn shrink-0" title="Show this location on the map">
                      <MapPin className="w-3.5 h-3.5 opacity-70" />
                      <span>Map</span>
                    </button>
                  )}
                </div>
              )}
            </Field>
          </FieldGrid>
          {draft.type === 'custom' && (
            <Field label="Custom type label">
              <input type="text" value={draft.custom_type || ''} onChange={(e) => update({ custom_type: e.target.value })} placeholder="e.g. Crypto wallet, Vehicle…" className="t-input" />
            </Field>
          )}
          <Field label="Aliases and handles">
            <ChipInput values={draft.aliases} onChange={(aliases) => update({ aliases })} placeholder="Handle, username, former name…" />
          </Field>
          <Field label="Tags">
            <ChipInput values={draft.tags} onChange={(tags) => update({ tags })} placeholder="priority, suspect…" prefix="#" suggestions={knownTags} />
          </Field>
        </FormSection>

        <FormSection title="Attributes" count={attributes.length}>
          <div className="space-y-1.5">
            {attributes.map(([k, v]) => {
              const editable = isEditableValue(v);
              const text = v === null || v === undefined ? '' : editable ? String(v) : JSON.stringify(v);
              return (
                <div key={k} className="flex items-center gap-1.5">
                  <span className="w-1/3 shrink-0 truncate font-mono text-[11.5px] text-zinc-400" title={k}>
                    {k}
                  </span>
                  <input
                    type="text"
                    value={text}
                    readOnly={!editable}
                    title={editable ? undefined : 'Kept by TRACE; not editable as text'}
                    onChange={(e) => setAttribute(k, e.target.value)}
                    aria-label={k}
                    className={`t-input flex-1 ${editable ? '' : 'opacity-60'}`}
                  />
                  {isLocationKey(k) && text.trim() && (
                    <button type="button" onClick={() => setMapQuery(text)} className="t-btn !px-1.5 shrink-0" title="Show on map" aria-label={`Show ${k} on map`}>
                      <MapPin className="w-3.5 h-3.5 opacity-70" />
                    </button>
                  )}
                  <button type="button" onClick={() => removeAttributes((x) => x === k)} className="t-icon-btn hover:!text-rose-400" title={`Remove ${k}`} aria-label={`Remove ${k}`}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
            <div className="flex items-center gap-1.5" onKeyDown={(e) => e.key === 'Enter' && e.target instanceof HTMLInputElement && addAttribute()}>
              <input
                ref={newKeyRef}
                type="text"
                list="attribute-presets"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="Name, e.g. phone"
                aria-label="New attribute name"
                aria-invalid={keyTaken}
                className={`t-input !w-1/3 shrink-0 font-mono ${keyTaken ? '!border-rose-500/70' : ''}`}
              />
              <datalist id="attribute-presets">
                {ATTRIBUTE_PRESETS.filter((p) => !(p.key in draft.attributes)).map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </datalist>
              <input
                type="text"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder={ATTRIBUTE_PRESETS.find((p) => p.key === key)?.placeholder ?? 'Value'}
                aria-label="New attribute value"
                className="t-input flex-1"
              />
              <button type="button" onClick={addAttribute} disabled={!key || keyTaken} className="t-btn shrink-0">
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            {keyTaken && <p className="text-[11px] text-rose-400">This entity already has “{key}”.</p>}
          </div>
        </FormSection>

        <FormSection title="Findings and analysis">
          <MarkdownEditor
            value={draft.markdownBody}
            onChange={(val) => update({ markdownBody: val })}
            onWikilinkClick={(target) => {
              const match = projectData.entities.find((e) => e.id === target || e.name === target);
              if (match) onOpenEntity(match.id);
            }}
          />
        </FormSection>

        <FormSection
          title="Relationships"
          count={relationships.length}
          actions={
            <button type="button" onClick={() => onCreateRelationship(draft.id)} className="t-btn">
              <Plus className="w-3.5 h-3.5" />
              <span>Add relationship</span>
            </button>
          }
        >
          {relationships.length > 0 ? (
            <div className="rounded-[3px] border border-[var(--t-border)] divide-y divide-[var(--t-border-subtle)]">
              {relationships.map((rel) => {
                const outgoing = rel.source_entity === entity.id;
                return (
                  <button key={rel.id} type="button" onClick={() => onOpenRelationship(rel.id)} className="t-row w-full !h-[28px] text-left" title={outgoing ? 'Outgoing' : 'Incoming'}>
                    <span className="font-mono text-zinc-600 w-3 shrink-0">{outgoing ? '→' : '←'}</span>
                    <span className="truncate flex-1">
                      <span className="font-mono text-[11px] text-zinc-500">{rel.type}</span> {entityName(outgoing ? rel.target_entity : rel.source_entity)}
                    </span>
                    <StatusBadge status={rel.status} size="sm" />
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[11.5px] text-zinc-500">No relationships yet.</p>
          )}
        </FormSection>
      </EditorLayout>

      <MapModal isOpen={mapQuery !== null} onClose={() => setMapQuery(null)} locationQuery={mapQuery ?? ''} title={draft.name} />
    </>
  );
};

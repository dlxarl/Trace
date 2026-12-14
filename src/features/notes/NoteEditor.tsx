import React, { useMemo } from 'react';
import { Note, ProjectData } from '@/types';
import { MarkdownEditor } from '@/components/common/MarkdownEditor';
import { ChipInput, EditorLayout, Field, FormSection } from '@/components/common/EditorForm';
import { useEditorDraft } from '@/hooks/useEditorDraft';
import { draftKey } from '@/services/drafts';

interface NoteEditorProps {
  note: Note;
  projectData: ProjectData;
  /** Rejects when the record was not written. */
  onSave: (note: Note, opts: { auto: boolean }) => Promise<void>;
  /** The record as stored now; null when it was deleted. */
  onLoad: () => Promise<Note | null>;
  onDelete: (noteId: string) => void;
  onOpenEntity: (entityId: string) => void;
}

export const NoteEditor: React.FC<NoteEditorProps> = ({ note, projectData, onSave, onLoad, onDelete, onOpenEntity }) => {
  const { draft, isDirty, canSave, update, save } = useEditorDraft(note, { draftKey: draftKey(projectData.project.id, 'note', note.id), onSave, load: onLoad });
  const knownTags = useMemo(() => [...new Set(projectData.notes.flatMap((n) => n.tags))].sort(), [projectData.notes]);

  return (
    <EditorLayout id={draft.id} title={draft.title} dirty={isDirty} canSave={canSave} onSave={save} onDelete={() => onDelete(draft.id)} deleteLabel="Delete note">
      <FormSection title="Details">
        <Field label="Title" required>
          <input type="text" value={draft.title} onChange={(e) => update({ title: e.target.value })} className="t-input" />
        </Field>
        <Field label="Tags">
          <ChipInput values={draft.tags} onChange={(tags) => update({ tags })} placeholder="Add tag…" prefix="#" suggestions={knownTags} />
        </Field>
      </FormSection>
      <FormSection title="Text">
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

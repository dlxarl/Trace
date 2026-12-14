import React, { useState } from 'react';
import { Dialog } from '@/components/common/Dialog';
import { CASE_TEMPLATES, getTemplate } from '@/services/templates/caseTemplates';

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (name: string, description: string, template?: { id: string; subject: string }) => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [templateId, setTemplateId] = useState('blank');
  const [subject, setSubject] = useState('');
  const template = getTemplate(templateId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreate(name.trim(), description.trim() || template.objective, { id: templateId, subject: subject.trim() });
    setName('');
    setDescription('');
    setTemplateId('blank');
    setSubject('');
    onClose();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="New investigation"
      width={460}
      footer={
        <>
          <button type="button" onClick={onClose} className="t-btn">
            Cancel
          </button>
          <button type="submit" form="new-project-form" disabled={!name.trim()} className="t-btn t-btn-primary">
            Create investigation
          </button>
        </>
      }
    >
      <form id="new-project-form" onSubmit={handleSubmit} className="p-3.5 space-y-3.5">
        <div>
          <div className="block text-[11px] text-zinc-500 mb-1">Start from</div>
          <div className="grid grid-cols-1 gap-1" role="radiogroup" aria-label="Template">
            {CASE_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={templateId === t.id}
                onClick={() => setTemplateId(t.id)}
                className={`text-left px-2.5 py-1.5 rounded-[3px] border ${
                  templateId === t.id ? 'border-[var(--t-accent)] bg-[var(--t-active)]' : 'border-[var(--t-border)] hover:bg-[var(--t-hover)]'
                }`}
              >
                <span className="text-zinc-100 font-medium">{t.name}</span>
                <span className="block text-[11px] text-zinc-500">{t.summary}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="new-project-name" className="block text-[11px] text-zinc-500 mb-1">
            Investigation name *
          </label>
          <input
            id="new-project-name"
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Operation Nightfall, Domain Cluster Research…"
            className="t-input"
            required
          />
        </div>

        {template.subject && (
          <div>
            <label htmlFor="new-project-subject" className="block text-[11px] text-zinc-500 mb-1">
              {template.subject.label} (optional)
            </label>
            <input
              id="new-project-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={template.subject.placeholder}
              className="t-input"
            />
          </div>
        )}

        <div>
          <label htmlFor="new-project-scope" className="block text-[11px] text-zinc-500 mb-1">
            Objective &amp; scope
          </label>
          <textarea
            id="new-project-scope"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={template.objective || 'Document the primary focus, target leads, and research bounds…'}
            className="t-input !h-auto py-1.5 resize-none leading-relaxed"
          />
        </div>
      </form>
    </Dialog>
  );
};

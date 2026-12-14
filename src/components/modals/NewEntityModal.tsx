import React, { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/common/Dialog';
import { Entity, EntityType, ENTITY_TYPES } from '@/types';
import { EntityIcon } from '@/components/common/EntityIcon';
import { Image as ImageIcon, Upload, X } from 'lucide-react';

interface NewEntityModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (entity: Entity) => void;
  defaultType?: EntityType;
}

export const NewEntityModal: React.FC<NewEntityModalProps> = ({
  isOpen,
  onClose,
  onCreate,
  defaultType = 'person',
}) => {
  const [name, setName] = useState('');
  const [type, setType] = useState<EntityType>(defaultType);
  const [customType, setCustomType] = useState('');
  const [aliasesStr, setAliasesStr] = useState('');
  const [tagsStr, setTagsStr] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [showPhotoUrlInput, setShowPhotoUrlInput] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) setType(defaultType);
  }, [isOpen, defaultType]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhotoDataUrl(reader.result as string);
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (type === 'custom' && !customType.trim()) return;

    const now = new Date().toISOString();
    const id = `ent-${Date.now().toString(36)}`;
    const aliases = aliasesStr
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    const tags = tagsStr
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    const finalPhoto = photoDataUrl || photoUrl.trim() || undefined;

    const newEntity: Entity = {
      id,
      type,
      name: name.trim(),
      aliases,
      tags,
      custom_type: type === 'custom' ? customType.trim() : undefined,
      attributes: finalPhoto ? { photo: finalPhoto } : {},
      created_at: now,
      updated_at: now,
      markdownBody: `# ${name.trim()}\n\n## Summary\n\nAdd investigative summary for ${name.trim()}.\n\n## Findings\n\nDocument observations.\n\n## Sources\n\nAdd reference links.`,
    };

    onCreate(newEntity);
    setName('');
    setCustomType('');
    setAliasesStr('');
    setTagsStr('');
    setPhotoDataUrl('');
    setPhotoUrl('');
    setShowPhotoUrlInput(false);
    onClose();
  };

  const activePhoto = photoDataUrl || photoUrl.trim();

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="New entity"
      width={460}
      footer={
        <>
          <button type="button" onClick={onClose} className="t-btn">
            Cancel
          </button>
          <button
            type="submit"
            form="new-entity-form"
            disabled={!name.trim() || (type === 'custom' && !customType.trim())}
            className="t-btn t-btn-primary"
          >
            Create entity
          </button>
        </>
      }
    >
      <form id="new-entity-form" onSubmit={handleSubmit} className="p-3.5 space-y-3.5">
        <div>
          <div className="block text-[11px] text-zinc-500 mb-1.5">Entity type *</div>
          <div
            role="radiogroup"
            aria-label="Entity type"
            className="grid grid-cols-3 gap-1 max-h-36 overflow-y-auto p-1 bg-[var(--t-bg)] border border-[var(--t-border)] rounded-[3px]"
          >
            {ENTITY_TYPES.map((t) => (
              <button
                key={t.type}
                type="button"
                role="radio"
                aria-checked={type === t.type}
                onClick={() => setType(t.type)}
                className={`flex items-center gap-1.5 px-2 h-[24px] rounded-[2px] text-left transition-colors ${
                  type === t.type
                    ? 'bg-[var(--t-accent-fill)] text-[var(--t-on-accent)] font-medium'
                    : 'hover:bg-[var(--t-hover)] text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <EntityIcon type={t.type} className="w-3 h-3 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {type === 'custom' && (
          <div>
            <label htmlFor="new-entity-custom-type" className="block text-[11px] text-zinc-500 mb-1">
              Custom type label *
            </label>
            <input
              id="new-entity-custom-type"
              type="text"
              value={customType}
              onChange={(e) => setCustomType(e.target.value)}
              placeholder="e.g. Cryptocurrency Wallet, Vehicle…"
              className="t-input"
              required
            />
          </div>
        )}

        <div>
          <label htmlFor="new-entity-name" className="block text-[11px] text-zinc-500 mb-1">
            Display name *
          </label>
          <input
            id="new-entity-name"
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. John Doe, nightmarket-vault.cc, 185.220.101.45…"
            className="t-input"
            required
          />
        </div>

        <div>
          <div className="block text-[11px] text-zinc-500 mb-1">Photo or avatar (optional)</div>
          <div className="flex items-center gap-1.5">
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
            {activePhoto && (
              <div className="relative w-8 h-8 rounded-[3px] overflow-hidden border border-[var(--t-border)] shrink-0">
                <img src={activePhoto} alt="Preview" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => {
                    setPhotoDataUrl('');
                    setPhotoUrl('');
                  }}
                  className="absolute inset-0 bg-[var(--t-overlay)] flex items-center justify-center text-[var(--t-on-accent)] opacity-0 hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                  title="Remove photo"
                  aria-label="Remove photo"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
            <button type="button" onClick={() => fileInputRef.current?.click()} className="t-btn">
              <Upload className="w-3 h-3 opacity-75" />
              <span>Upload</span>
            </button>
            <button type="button" onClick={() => setShowPhotoUrlInput(!showPhotoUrlInput)} className="t-btn">
              <ImageIcon className="w-3 h-3 opacity-75" />
              <span>URL</span>
            </button>
          </div>
          {showPhotoUrlInput && (
            <input
              type="text"
              placeholder="Paste image link (https://…)…"
              aria-label="Photo URL"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              className="t-input mt-1.5"
            />
          )}
        </div>

        <div>
          <label htmlFor="new-entity-aliases" className="block text-[11px] text-zinc-500 mb-1">
            Aliases (comma separated)
          </label>
          <input
            id="new-entity-aliases"
            type="text"
            value={aliasesStr}
            onChange={(e) => setAliasesStr(e.target.value)}
            placeholder="e.g. handle_99, moroz_dev, alternative_name"
            className="t-input"
          />
        </div>

        <div>
          <label htmlFor="new-entity-tags" className="block text-[11px] text-zinc-500 mb-1">
            Tags (comma separated)
          </label>
          <input
            id="new-entity-tags"
            type="text"
            value={tagsStr}
            onChange={(e) => setTagsStr(e.target.value)}
            placeholder="e.g. priority, suspect, lead"
            className="t-input"
          />
        </div>
      </form>
    </Dialog>
  );
};

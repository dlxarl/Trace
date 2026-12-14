import React, { useState, useMemo } from 'react';
import { Dialog } from '@/components/common/Dialog';
import { Entity, Relationship, EntityType, RelationshipStatus } from '@/types';
import { EntityIcon, getEntityTypeColor } from '@/components/common/EntityIcon';
import {
  SuggestedRelationship,
  discoverRelationships,
} from '@/services/discovery/relationshipDiscovery';
import {
  ScanSearch,
  X,
  Check,
  CheckCheck,
  ArrowRight,
  ShieldAlert,
  Search,
  Filter,
  Users,
  Phone,
  Building,
  Server,
  AtSign,
  FileText,
  BadgeAlert,
  SlidersHorizontal,
} from 'lucide-react';

interface RelationshipDiscoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  entities: Entity[];
  relationships: Relationship[];
  onAddRelationships: (
    newRels: Array<{
      source_entity: string;
      target_entity: string;
      type: string;
      status: RelationshipStatus;
      confidence?: number;
      evidence: string[];
    }>
  ) => void;
}

export const RelationshipDiscoveryModal: React.FC<RelationshipDiscoveryModalProps> = ({
  isOpen,
  onClose,
  entities,
  relationships,
  onAddRelationships,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [minConfidence, setMinConfidence] = useState<number>(50);

  // Run discovery algorithm
  const allSuggestions = useMemo(() => {
    if (!isOpen) return [];
    return discoverRelationships(entities, relationships);
  }, [isOpen, entities, relationships]);

  // Initialize all selected by default when opened
  React.useEffect(() => {
    if (isOpen && allSuggestions.length > 0) {
      setSelectedIds(new Set(allSuggestions.map((s) => s.id)));
    }
  }, [isOpen, allSuggestions]);

  // Filtered suggestions
  const filteredSuggestions = useMemo(() => {
    return allSuggestions.filter((s) => {
      if (s.confidence < minConfidence) return false;
      if (activeCategory !== 'all' && s.category !== activeCategory) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName =
          s.sourceEntityName.toLowerCase().includes(q) ||
          s.targetEntityName.toLowerCase().includes(q) ||
          s.evidence.toLowerCase().includes(q) ||
          s.suggestedType.toLowerCase().includes(q);
        if (!matchesName) return false;
      }
      return true;
    });
  }, [allSuggestions, minConfidence, activeCategory, searchQuery]);

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(filteredSuggestions.map((s) => s.id)));
  };

  const deselectAll = () => {
    setSelectedIds(new Set());
  };

  const handleApply = (status: RelationshipStatus = 'unverified') => {
    const toAdd = allSuggestions.filter((s) => selectedIds.has(s.id));
    if (toAdd.length === 0) return;

    const payload = toAdd.map((s) => ({
      source_entity: s.sourceEntityId,
      target_entity: s.targetEntityId,
      type: s.suggestedType,
      status: status, // User requested: 'unverified'
      confidence: s.confidence,
      evidence: [s.evidence],
    }));

    onAddRelationships(payload);
    onClose();
  };

  const categories = [
    { id: 'all', label: 'All', icon: ScanSearch, count: allSuggestions.length },
    {
      id: 'surname',
      label: 'Surnames',
      icon: Users,
      count: allSuggestions.filter((s) => s.category === 'surname').length,
    },
    {
      id: 'contact',
      label: 'Contacts',
      icon: Phone,
      count: allSuggestions.filter((s) => s.category === 'contact').length,
    },
    {
      id: 'corporate',
      label: 'Corporate',
      icon: Building,
      count: allSuggestions.filter((s) => s.category === 'corporate').length,
    },
    {
      id: 'infrastructure',
      label: 'Infra/IP',
      icon: Server,
      count: allSuggestions.filter((s) => s.category === 'infrastructure').length,
    },
    {
      id: 'attribute',
      label: 'Identifiers',
      icon: AtSign,
      count: allSuggestions.filter((s) => s.category === 'attribute').length,
    },
    {
      id: 'mention',
      label: 'Mentions',
      icon: FileText,
      count: allSuggestions.filter((s) => s.category === 'mention').length,
    },
  ];

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Relationship discovery"
      subtitle={`${allSuggestions.length} candidate${allSuggestions.length === 1 ? '' : 's'}`}
      width={680}
      footer={
        <>
          <div className="flex items-center gap-2 mr-auto text-[11px] text-zinc-500">
            <span>
              <strong className="text-zinc-100 font-mono tabular-nums">{selectedIds.size}</strong> of {filteredSuggestions.length} selected
            </span>
            {filteredSuggestions.length > 0 && (
              <>
                <button type="button" onClick={selectAll} className="text-[var(--t-accent-strong)] hover:underline">
                  Select all
                </button>
                <span>·</span>
                <button type="button" onClick={deselectAll} className="hover:text-zinc-200">
                  Clear
                </button>
              </>
            )}
          </div>
          <button type="button" onClick={onClose} className="t-btn">
            Cancel
          </button>
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={() => handleApply('confirmed')}
            className="t-btn"
            title="Add selected links directly as Confirmed"
          >
            <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Add confirmed</span>
          </button>
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={() => handleApply('unverified')}
            className="t-btn t-btn-primary"
            title="Add selected links as Unverified so you can verify them later"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Add as unverified ({selectedIds.size})</span>
          </button>
        </>
      }
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--t-border)] bg-[var(--t-panel)] space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by entity name, attribute or evidence…"
              aria-label="Filter discovered relationships"
              className="t-input !pl-7"
            />
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-400 shrink-0 px-2 h-[24px] rounded-[3px] border border-[var(--t-border)] bg-[var(--t-bg)]">
            <span>Min confidence</span>
            <input
              type="range"
              min="30"
              max="90"
              step="5"
              value={minConfidence}
              onChange={(e) => setMinConfidence(Number(e.target.value))}
              className="w-16 accent-[var(--t-accent)]"
            />
            <span className="font-mono text-zinc-200 tabular-nums w-8 text-right">{minConfidence}%</span>
          </label>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto [&::-webkit-scrollbar]:hidden">
          {categories.map((cat) => {
            const Icon = cat.icon;
            const active = activeCategory === cat.id;
            if (cat.id !== 'all' && cat.count === 0) return null;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveCategory(cat.id)}
                className={`px-2 h-[22px] rounded-[3px] border text-[11px] flex items-center gap-1.5 shrink-0 ${
                  active
                    ? 'bg-[var(--t-active)] text-zinc-100 border-[var(--t-accent)] font-medium'
                    : 'text-zinc-500 hover:text-zinc-200 border-[var(--t-border)] hover:bg-[var(--t-hover)]'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{cat.label}</span>
                <span className="font-mono text-[10px] text-zinc-500 tabular-nums">{cat.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3.5 space-y-2">
        {filteredSuggestions.length > 0 ? (
          filteredSuggestions.map((sug) => {
            const isChecked = selectedIds.has(sug.id);
            const colorA = getEntityTypeColor(sug.sourceEntityType);
            const colorB = getEntityTypeColor(sug.targetEntityType);

            return (
              <div
                key={sug.id}
                role="checkbox"
                aria-checked={isChecked}
                tabIndex={0}
                onClick={() => toggleSelect(sug.id)}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    toggleSelect(sug.id);
                  }
                }}
                className={`p-2.5 rounded-[3px] border cursor-pointer select-none ${
                  isChecked
                    ? 'bg-[var(--t-active)] border-[var(--t-accent)]'
                    : 'bg-[var(--t-bg)] border-[var(--t-border)] hover:border-[var(--t-border-hover)] hover:bg-[var(--t-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className={`w-3.5 h-3.5 rounded-[2px] flex items-center justify-center shrink-0 ${
                        isChecked ? 'bg-[var(--t-accent-fill)] text-[var(--t-on-accent)]' : 'border border-[var(--t-border-strong)] bg-[var(--t-panel)]'
                      }`}
                    >
                      {isChecked && <Check className="w-2.5 h-2.5" />}
                    </div>

                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="t-swatch" style={{ backgroundColor: colorA }} />
                      <span className="font-medium text-zinc-100 truncate max-w-[140px]">{sug.sourceEntityName}</span>
                      <span className="text-[10px] text-zinc-500 uppercase font-mono">{sug.sourceEntityType}</span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 px-1.5 h-[18px] rounded-[2px] bg-[var(--t-panel)] border border-[var(--t-border)] text-[10.5px] text-zinc-300 font-mono">
                      <span>{sug.suggestedType}</span>
                      <ArrowRight className="w-2.5 h-2.5 text-zinc-500" />
                    </div>

                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="t-swatch" style={{ backgroundColor: colorB }} />
                      <span className="font-medium text-zinc-100 truncate max-w-[140px]">{sug.targetEntityName}</span>
                      <span className="text-[10px] text-zinc-500 uppercase font-mono">{sug.targetEntityType}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] px-1.5 h-[18px] rounded-[2px] bg-[var(--t-panel)] text-amber-400 border border-[var(--t-border)] inline-flex items-center gap-1">
                      <ShieldAlert className="w-2.5 h-2.5" />
                      <span>Unverified</span>
                    </span>
                    <span className="text-[10.5px] font-mono tabular-nums px-1.5 h-[18px] inline-flex items-center rounded-[2px] bg-[var(--t-panel)] border border-[var(--t-border)] text-zinc-300">
                      {sug.confidence}%
                    </span>
                  </div>
                </div>

                <div className="mt-2 pt-1.5 border-t border-[var(--t-border-subtle)] flex items-center justify-between text-[11px] text-zinc-400">
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="text-zinc-500">Shared value:</span>
                    <span className="truncate text-zinc-200 font-mono">{sug.evidence}</span>
                  </div>
                  <span className="text-[10.5px] text-zinc-500 font-mono">rule: {sug.category}</span>
                </div>
              </div>
            );
          })
        ) : (
          <div className="py-10 text-center space-y-1.5">
            <ScanSearch className="w-6 h-6 text-zinc-500 mx-auto" />
            <div className="text-[12.5px] font-medium text-zinc-200">
              {allSuggestions.length === 0 ? 'No candidate relationships discovered yet' : 'No suggestions match these filters'}
            </div>
            <p className="text-[11.5px] text-zinc-500 max-w-sm mx-auto leading-relaxed">
              {allSuggestions.length === 0
                ? 'Add entities with shared attributes (phones, emails, domains, organizations, or surnames) to scan for links.'
                : 'Lower the minimum confidence threshold or clear the filter query.'}
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
};

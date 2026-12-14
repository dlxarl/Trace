import React, { useEffect, useState } from 'react';
import { Dialog } from '@/components/common/Dialog';
import { Check, Copy, ExternalLink, MapPin, Search } from 'lucide-react';

interface MapModalProps {
  isOpen: boolean;
  onClose: () => void;
  locationQuery: string;
  title?: string;
}

export const MapModal: React.FC<MapModalProps> = ({
  isOpen,
  onClose,
  locationQuery,
  title,
}) => {
  const [search, setSearch] = useState<string>(locationQuery);
  const [activeQuery, setActiveQuery] = useState<string>(locationQuery);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    setSearch(locationQuery);
    setActiveQuery(locationQuery);
  }, [locationQuery]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (search.trim()) setActiveQuery(search.trim());
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(activeQuery);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const encodedQuery = encodeURIComponent(activeQuery);
  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?layer=mapnik&query=${encodedQuery}`;
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodedQuery}`;
  const osmUrl = `https://www.openstreetmap.org/search?query=${encodedQuery}`;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      width={760}
      title={
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[var(--t-accent-strong)] shrink-0" />
          <span>{title ? `Location: ${title}` : 'Location map'}</span>
        </span>
      }
      subtitle={activeQuery}
      headerActions={
        <div className="flex items-center gap-1 mr-1">
          <button type="button" onClick={handleCopy} className="t-btn !h-[22px]" title="Copy location query">
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 opacity-75" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <a href={googleMapsUrl} target="_blank" rel="noreferrer" className="t-btn !h-[22px]">
            <span>Google Maps</span>
            <ExternalLink className="w-3 h-3 opacity-75" />
          </a>
          <a href={osmUrl} target="_blank" rel="noreferrer" className="t-btn !h-[22px]">
            <span>OSM</span>
            <ExternalLink className="w-3 h-3 opacity-75" />
          </a>
        </div>
      }
      footer={
        <>
          <span className="text-[11px] text-zinc-500 mr-auto truncate">OpenStreetMap · {activeQuery}</span>
          <button type="button" onClick={onClose} className="t-btn">
            Close
          </button>
        </>
      }
    >
      <form onSubmit={handleSearch} className="px-3 py-2 bg-[var(--t-panel)] border-b border-[var(--t-border)] flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search or refine address, coordinates, city, or postal code…"
            aria-label="Location query"
            className="t-input !pl-7"
          />
        </div>
        <button type="submit" className="t-btn t-btn-primary">
          Locate
        </button>
      </form>
      <div className="bg-[var(--t-bg)] relative h-[400px] overflow-hidden">
        <iframe
          title="OpenStreetMap Location"
          src={osmEmbedUrl}
          className="w-full h-full border-0 absolute inset-0"
          loading="lazy"
          sandbox="allow-scripts allow-same-origin"
        />
      </div>
    </Dialog>
  );
};

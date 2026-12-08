/** Dialog to bookmark a site, tool or JSON API in Quick Access. */
import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Select } from '@/components/common/Select';
import type { QuickSource } from '@/types';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface NewQuickSourceModalProps {
  onAdd: (qs: Omit<QuickSource, 'id' | 'created_at'>) => void;
  onClose: () => void;
}

export const NewQuickSourceModal: React.FC<NewQuickSourceModalProps> = ({ onAdd, onClose }) => {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [type, setType] = useState('webpage');
  const [desc] = useState('');
  const [method, setMethod] = useState<Method>('GET');
  const [headers, setHeaders] = useState('');
  const [body, setBody] = useState('');

  return (
    <div className="fixed inset-0 z-[70] bg-[var(--t-overlay)] flex items-center justify-center p-4">
      <div className="bg-[var(--t-panel)] border border-[var(--t-border)] rounded max-w-sm w-full shadow-popover text-xs">
        <div className="t-panel-head justify-between">
          <div className="text-[12px] font-semibold text-zinc-100">
            <span>Add tool or API</span>
          </div>
          <button
            type="button"
            onClick={() => onClose()}
            className="text-obsidian-dim hover:text-white p-0.5 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            onAdd({
              title: title.trim(),
              url: url.trim() || undefined,
              source_type: type,
              description: desc.trim() || undefined,
              method: type === 'api' ? method : undefined,
              headers: type === 'api' && headers.trim() ? headers.trim() : undefined,
              body: type === 'api' && body.trim() ? body.trim() : undefined,
            });
            onClose();
          }}
          className="space-y-3 p-3"
        >
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Source Title *</label>
            <input
              type="text"
              required
              placeholder="e.g. VirusTotal, Censys, WHOIS..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="t-input"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">
              {type === 'api' ? 'API Endpoint URL *' : 'URL (optional)'}
            </label>
            <input
              type="url"
              required={type === 'api'}
              placeholder={type === 'api' ? 'https://api.example.com/v1/...' : 'https://...'}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="t-input font-mono text-[11px]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Type</label>
            <Select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="t-input cursor-pointer"
            >
              <option value="webpage">Webpage</option>
              <option value="tool">OSINT Tool</option>
              <option value="database">Database / Registry</option>
              <option value="archive">Archive</option>
              <option value="social">Social Media</option>
              <option value="api">API Endpoint</option>
            </Select>
          </div>

          {/* API Specific Fields */}
          {type === 'api' && (
            <div className="pl-2.5 border-l border-[var(--t-border)] space-y-2 text-xs">
              <div className="flex items-center space-x-2">
                <div className="w-1/3">
                  <label className="block text-[10px] text-zinc-500 mb-1 font-medium">Method</label>
                  <Select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as any)}
                    className="w-full px-2 py-1 bg-[var(--t-panel)] border border-obsidian-border rounded-lg text-xs font-mono font-bold text-white focus:outline-none focus:border-[var(--t-accent)]"
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                  </Select>
                </div>

                <div className="w-2/3">
                  <label className="block text-[10px] text-zinc-500 mb-1 font-medium">Headers (optional JSON)</label>
                  <input
                    type="text"
                    value={headers}
                    onChange={(e) => setHeaders(e.target.value)}
                    placeholder='{"Accept": "application/json"}'
                    className="w-full px-2 py-1 bg-[var(--t-panel)] border border-obsidian-border rounded-lg text-xs font-mono text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-[var(--t-accent)]"
                  />
                </div>
              </div>

              {['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && (
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1 font-medium">Request Body</label>
                  <textarea
                    rows={2}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder='{"query": "example"}'
                    className="w-full p-2 bg-[var(--t-panel)] border border-obsidian-border rounded-lg text-xs font-mono text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-[var(--t-accent)] resize-none"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end space-x-2 pt-2 border-t border-obsidian-border">
            <button
              type="button"
              onClick={() => onClose()}
              className="t-btn"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || (type === 'api' && !url.trim())}
              className="t-btn t-btn-primary"
            >
              Add
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/** Dialog to bookmark a site, tool or JSON API in Quick Access. */
import React, { useState } from 'react';
import { Dialog } from '@/components/common/Dialog';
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
    <Dialog
      isOpen
      onClose={onClose}
      title="Add bookmark or API"
      width={420}
      footer={
        <>
          <button type="button" onClick={onClose} className="t-btn">
            Cancel
          </button>
          <button
            type="submit"
            form="new-quick-source-form"
            disabled={!title.trim() || (type === 'api' && !url.trim())}
            className="t-btn t-btn-primary"
          >
            Add
          </button>
        </>
      }
    >
      <form
        id="new-quick-source-form"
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
        className="space-y-3 p-3.5"
      >
        <div>
          <label htmlFor="qs-title" className="block text-[11px] text-zinc-500 mb-1">
            Title *
          </label>
          <input
            id="qs-title"
            type="text"
            autoFocus
            required
            placeholder="e.g. VirusTotal, Censys, WHOIS…"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="t-input"
          />
        </div>

        <div>
          <label htmlFor="qs-url" className="block text-[11px] text-zinc-500 mb-1">
            {type === 'api' ? 'API endpoint URL *' : 'URL (optional)'}
          </label>
          <input
            id="qs-url"
            type="url"
            required={type === 'api'}
            placeholder={type === 'api' ? 'https://api.example.com/v1/…' : 'https://…'}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="t-input font-mono text-[11px]"
          />
        </div>

        <div>
          <label className="block text-[11px] text-zinc-500 mb-1">Type</label>
          <Select aria-label="Bookmark type" value={type} onChange={(e) => setType(e.target.value)} className="t-input">
            <option value="webpage">Webpage</option>
            <option value="tool">OSINT Tool</option>
            <option value="database">Database / Registry</option>
            <option value="archive">Archive</option>
            <option value="social">Social Media</option>
            <option value="api">API Endpoint</option>
          </Select>
        </div>

        {type === 'api' && (
          <div className="pl-2.5 border-l border-[var(--t-border)] space-y-2.5">
            <div className="grid grid-cols-[110px_1fr] gap-2">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Method</label>
                <Select aria-label="HTTP method" value={method} onChange={(e) => setMethod(e.target.value as Method)} className="t-input font-mono">
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                  <option value="DELETE">DELETE</option>
                </Select>
              </div>
              <div>
                <label htmlFor="qs-headers" className="block text-[11px] text-zinc-500 mb-1">
                  Headers (JSON)
                </label>
                <input
                  id="qs-headers"
                  type="text"
                  value={headers}
                  onChange={(e) => setHeaders(e.target.value)}
                  placeholder='{"Accept": "application/json"}'
                  className="t-input font-mono text-[11px]"
                />
              </div>
            </div>

            {['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && (
              <div>
                <label htmlFor="qs-body" className="block text-[11px] text-zinc-500 mb-1">
                  Request body
                </label>
                <textarea
                  id="qs-body"
                  rows={2}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder='{"query": "example"}'
                  className="t-input !h-auto py-1.5 font-mono text-[11px] resize-none"
                />
              </div>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
};

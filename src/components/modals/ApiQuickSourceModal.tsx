import React, { useEffect, useState } from 'react';
import { describeSaveError } from '@/services/saveErrors';
import { Dialog } from '@/components/common/Dialog';
import { Entity, QuickSource } from '@/types';
import { safeUrlPathname } from '@/utils/url';
import {
  AlertCircle,
  Check,
  Clock,
  Code,
  Copy,
  Globe,
  Link2,
  Send,
} from 'lucide-react';
import { Select } from '@/components/common/Select';

interface ApiQuickSourceModalProps {
  isOpen: boolean;
  onClose: () => void;
  quickSource: QuickSource | null;
  onUpdateQuickSource?: (qs: QuickSource) => void;
  entities: Entity[];
  onAttachSourceToEntity?: (entityId: string, sourceTitle: string, url: string, content: string) => Promise<void> | void;
  onAddEntityAttribute?: (entityId: string, key: string, value: any) => Promise<void> | void;
  onCreateNoteOnEntity?: (entityId: string, title: string, content: string) => Promise<void> | void;
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

export const ApiQuickSourceModal: React.FC<ApiQuickSourceModalProps> = ({
  isOpen,
  onClose,
  quickSource,
  onUpdateQuickSource,
  entities,
  onAttachSourceToEntity,
  onAddEntityAttribute,
  onCreateNoteOnEntity,
}) => {
  const [method, setMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [url, setUrl] = useState<string>('');
  const [headers, setHeaders] = useState<string>('{\n  "Accept": "application/json"\n}');
  const [body, setBody] = useState<string>('{\n  \n}');
  const [activeRequestTab, setActiveRequestTab] = useState<'body' | 'headers'>('body');

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [response, setResponse] = useState<{
    status?: number;
    statusText?: string;
    headers?: Record<string, string>;
    data?: any;
    error?: string;
    durationMs?: number;
  } | null>(null);

  const [selectedEntityId, setSelectedEntityId] = useState<string>('');
  const [linkMode, setLinkMode] = useState<'source' | 'note' | 'attribute'>('source');
  const [attributeKey, setAttributeKey] = useState<string>('api_data');
  const [linkSuccess, setLinkSuccess] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (quickSource) {
      setMethod((quickSource.method as any) || 'GET');
      setUrl(quickSource.url || '');
      if (quickSource.headers) {
        if (typeof quickSource.headers === 'string') {
          setHeaders(quickSource.headers);
        } else {
          setHeaders(JSON.stringify(quickSource.headers, null, 2));
        }
      } else {
        setHeaders('{\n  "Accept": "application/json"\n}');
      }
      setBody(quickSource.body || '{\n  \n}');
      setResponse(quickSource.lastResponse ?? null);
      setLinkSuccess(null);
      setLinkError(null);
      if (entities.length > 0 && !selectedEntityId) {
        setSelectedEntityId(entities[0].id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickSource, isOpen, entities]);

  if (!isOpen || !quickSource) return null;

  const handleSendRequest = async () => {
    if (!url.trim()) return;
    setIsLoading(true);
    setResponse(null);
    setLinkSuccess(null);

    let parsedHeaders: Record<string, string> = {};
    try {
      if (headers.trim()) {
        parsedHeaders = JSON.parse(headers);
      }
    } catch {
      headers.split('\n').forEach((line) => {
        const idx = line.indexOf(':');
        if (idx > 0) {
          const k = line.slice(0, idx).trim();
          const v = line.slice(idx + 1).trim();
          if (k) parsedHeaders[k] = v;
        }
      });
    }

    try {
      const electronAPI = (window as any).electronAPI;
      let resData: any = null;

      if (electronAPI?.sendApiRequest) {
        resData = await electronAPI.sendApiRequest({
          url: url.trim(),
          method,
          headers: parsedHeaders,
          body: ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? body : undefined,
        });
      } else {
        const startTime = Date.now();
        const res = await fetch(url.trim(), {
          method,
          headers: parsedHeaders,
          body: ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? body : undefined,
        });

        let data: any;
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          try {
            data = await res.json();
          } catch {
            data = await res.text();
          }
        } else {
          data = await res.text();
        }

        const headObj: Record<string, string> = {};
        res.headers.forEach((val, k) => {
          headObj[k] = val;
        });

        resData = {
          success: res.ok,
          status: res.status,
          statusText: res.statusText,
          headers: headObj,
          data,
          durationMs: Date.now() - startTime,
        };
      }

      setResponse(resData);

      if (onUpdateQuickSource) {
        onUpdateQuickSource({
          ...quickSource,
          url: url.trim(),
          method,
          headers: parsedHeaders,
          body: ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? body : undefined,
          lastResponse: {
            status: resData.status,
            statusText: resData.statusText,
            data: resData.data,
            durationMs: resData.durationMs,
            timestamp: new Date().toISOString(),
          },
        });
      }
    } catch (err: any) {
      setResponse({
        error: err.message || 'Request execution failed',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleLinkToEntity = async () => {
    if (!selectedEntityId || !response?.data) return;
    const targetEntity = entities.find((e) => e.id === selectedEntityId);
    if (!targetEntity) return;

    const dataString =
      typeof response.data === 'string'
        ? response.data
        : JSON.stringify(response.data, null, 2);

    try {
      if (linkMode === 'source' && onAttachSourceToEntity) {
        const sourceTitle = `${quickSource.title}: ${method} ${safeUrlPathname(url)}`;
        await onAttachSourceToEntity(
          targetEntity.id,
          sourceTitle,
          url,
          `### API Request: ${method} ${url}\n\n**Status:** ${response.status} ${response.statusText || ''}\n\n\`\`\`json\n${dataString}\n\`\`\``
        );
        setLinkSuccess(`Linked as source to "${targetEntity.name}"`);
      } else if (linkMode === 'note' && onCreateNoteOnEntity) {
        await onCreateNoteOnEntity(
          targetEntity.id,
          `API: ${quickSource.title} Result`,
          `# ${quickSource.title} API Response\n\n- **Endpoint:** \`${method} ${url}\`\n- **Status:** \`${response.status} ${response.statusText || ''}\`\n- **Date:** ${new Date().toLocaleString()}\n\n\`\`\`json\n${dataString}\n\`\`\``
        );
        setLinkSuccess(`Created note on "${targetEntity.name}"`);
      } else if (linkMode === 'attribute' && onAddEntityAttribute) {
        await onAddEntityAttribute(targetEntity.id, attributeKey.trim() || 'api_data', response.data);
        setLinkSuccess(`Saved attribute "${attributeKey}" on "${targetEntity.name}"`);
      }
      setTimeout(() => setLinkSuccess(null), 3500);
    } catch (err) {
      setLinkSuccess(null);
      setLinkError(`Not linked. ${describeSaveError(err)}`);
    }
  };

  const handleCopy = () => {
    if (!response?.data) return;
    const text =
      typeof response.data === 'string'
        ? response.data
        : JSON.stringify(response.data, null, 2);
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formatJsonBody = () => {
    try {
      const parsed = JSON.parse(body);
      setBody(JSON.stringify(parsed, null, 2));
    } catch {}
  };

  const isMethodWithBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={quickSource.title}
      subtitle="API request console"
      width={740}
      footer={
        <>
          <span className="text-[11px] text-zinc-500 mr-auto truncate">
            Endpoint: <span className="font-mono text-zinc-300">{quickSource.title}</span>
          </span>
          <button type="button" onClick={onClose} className="t-btn">
            Close
          </button>
        </>
      }
    >
      <div className="p-3.5 border-b border-[var(--t-border)] bg-[var(--t-panel)] space-y-2.5">
        <div className="flex items-center gap-1.5">
          <div className="w-[92px] shrink-0">
            <Select
              aria-label="HTTP method"
              value={method}
              onChange={(e) => setMethod(e.target.value as any)}
              className="t-input font-mono font-semibold"
            >
              {HTTP_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </div>

          <input
            type="text"
            aria-label="Request URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://api.example.com/v1/lookup?ip=…"
            className="t-input flex-1 font-mono"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                handleSendRequest();
              }
            }}
          />

          <button
            type="button"
            disabled={isLoading || !url.trim()}
            onClick={handleSendRequest}
            className="t-btn t-btn-primary shrink-0"
          >
            <Send className="w-3 h-3" />
            <span>{isLoading ? 'Sending…' : 'Send'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            {isMethodWithBody && (
              <button
                type="button"
                aria-pressed={activeRequestTab === 'body'}
                onClick={() => setActiveRequestTab('body')}
                className={`px-2 h-[22px] rounded-[3px] border text-[11px] ${
                  activeRequestTab === 'body'
                    ? 'bg-[var(--t-active)] border-[var(--t-accent)] text-zinc-100'
                    : 'border-[var(--t-border)] text-zinc-500 hover:text-zinc-200'
                }`}
              >
                Request body
              </button>
            )}
            <button
              type="button"
              aria-pressed={activeRequestTab === 'headers'}
              onClick={() => setActiveRequestTab('headers')}
              className={`px-2 h-[22px] rounded-[3px] border text-[11px] ${
                activeRequestTab === 'headers'
                  ? 'bg-[var(--t-active)] border-[var(--t-accent)] text-zinc-100'
                  : 'border-[var(--t-border)] text-zinc-500 hover:text-zinc-200'
              }`}
            >
              Headers
            </button>
          </div>

          {isMethodWithBody && activeRequestTab === 'body' && (
            <button
              type="button"
              onClick={formatJsonBody}
              className="text-[11px] text-[var(--t-accent-strong)] hover:underline inline-flex items-center gap-1"
              title="Format JSON"
            >
              <Code className="w-3 h-3" />
              <span>Format JSON</span>
            </button>
          )}
        </div>

        {isMethodWithBody && activeRequestTab === 'body' && (
          <textarea
            rows={4}
            aria-label="Request body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Request body (JSON or raw text)…"
            className="t-input !h-auto py-1.5 font-mono text-[11.5px] leading-relaxed resize-y"
          />
        )}

        {activeRequestTab === 'headers' && (
          <textarea
            rows={4}
            aria-label="Request headers"
            value={headers}
            onChange={(e) => setHeaders(e.target.value)}
            placeholder={`{\n  "Authorization": "Bearer token…",\n  "Content-Type": "application/json"\n}`}
            className="t-input !h-auto py-1.5 font-mono text-[11.5px] leading-relaxed resize-y"
          />
        )}
        {typeof window !== 'undefined' && window.electronAPI?.keys && (
          <div className="text-[11px] text-zinc-500">
            Keep secrets out of the request: save a key in Settings → API keys, then write{' '}
            <span className="font-mono text-zinc-300">{'{{key:NAME}}'}</span> in the address, a header or the body.
          </div>
        )}
      </div>

      <div className="p-3.5 space-y-3">
        {response ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between bg-[var(--t-panel)] px-3 py-1.5 rounded-[3px] border border-[var(--t-border)]">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-500">Status</span>
                {response.status ? (
                  <span
                    className={`text-[11px] font-semibold font-mono px-1.5 py-0.5 rounded-[2px] border ${
                      response.status >= 200 && response.status < 300
                        ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                        : response.status >= 400 && response.status < 500
                          ? 'text-amber-400 border-amber-500/30 bg-amber-500/10'
                          : 'text-rose-400 border-rose-500/30 bg-rose-500/10'
                    }`}
                  >
                    {response.status} {response.statusText}
                  </span>
                ) : (
                  <span className="text-[11.5px] font-semibold text-rose-400">Request error</span>
                )}

                {response.durationMs !== undefined && (
                  <span className="text-[11px] text-zinc-500 inline-flex items-center gap-1 font-mono tabular-nums">
                    <Clock className="w-3 h-3" />
                    <span>{response.durationMs}ms</span>
                  </span>
                )}
              </div>

              <button type="button" onClick={handleCopy} className="t-btn !h-[22px]">
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 opacity-75" />}
                <span>{copied ? 'Copied' : 'Copy response'}</span>
              </button>
            </div>

            {response.error && (
              <div className="p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-[3px] text-[11.5px] text-rose-400 flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{response.error}</span>
              </div>
            )}

            {response.data !== undefined && (
              <div className="bg-[var(--t-code-bg)] border border-[var(--t-border)] rounded-[3px] p-2.5 font-mono text-[11.5px] overflow-x-auto max-h-64 text-zinc-200 select-text">
                <pre className="whitespace-pre-wrap break-all">
                  {typeof response.data === 'string' ? response.data : JSON.stringify(response.data, null, 2)}
                </pre>
              </div>
            )}

            {response.data && (
              <div className="p-3 rounded-[3px] bg-[var(--t-panel)] border border-[var(--t-border)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-zinc-100">
                    <Link2 className="w-3.5 h-3.5 text-[var(--t-accent-strong)]" />
                    <span>Link result to entity</span>
                  </div>
                  {linkError && (
                    <span role="alert" className="text-[11px] text-rose-400 font-medium">
                      {linkError}
                    </span>
                  )}
                  {linkSuccess && (
                    <span className="text-[11px] text-emerald-400 font-medium inline-flex items-center gap-1">
                      <Check className="w-3 h-3" />
                      <span>{linkSuccess}</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">Target entity</label>
                    <Select
                      aria-label="Target entity"
                      value={selectedEntityId}
                      onChange={(e) => setSelectedEntityId(e.target.value)}
                      className="t-input"
                    >
                      {entities.map((ent) => (
                        <option key={ent.id} value={ent.id}>
                          {ent.name} ({ent.type})
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">Action</label>
                    <Select
                      aria-label="Link action"
                      value={linkMode}
                      onChange={(e) => setLinkMode(e.target.value as any)}
                      className="t-input"
                    >
                      <option value="source">Attach as source</option>
                      <option value="note">Save as note</option>
                      <option value="attribute">Set entity attribute</option>
                    </Select>
                  </div>

                  <div className="flex items-end">
                    {linkMode === 'attribute' ? (
                      <div className="flex gap-1.5 w-full">
                        <input
                          type="text"
                          aria-label="Attribute key"
                          value={attributeKey}
                          onChange={(e) => setAttributeKey(e.target.value)}
                          placeholder="attribute_key"
                          className="t-input font-mono flex-1"
                        />
                        <button
                          type="button"
                          onClick={handleLinkToEntity}
                          disabled={!selectedEntityId}
                          className="t-btn t-btn-primary shrink-0"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleLinkToEntity}
                        disabled={!selectedEntityId}
                        className="t-btn t-btn-primary w-full justify-center"
                      >
                        <Link2 className="w-3 h-3" />
                        <span>Link to entity</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-10 text-center space-y-1.5">
            <Globe className="w-6 h-6 text-zinc-500 mx-auto" />
            <div className="text-[12.5px] font-medium text-zinc-200">Ready to send API request</div>
            <p className="text-[11.5px] text-zinc-500 max-w-sm mx-auto leading-relaxed">
              Press <kbd className="t-kbd">Send</kbd> or <kbd className="t-kbd">⌘Enter</kbd> to dispatch the request. Response data can be attached to any entity in the case.
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
};

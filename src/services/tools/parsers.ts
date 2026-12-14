/**
 * Turns the console output of a catalog tool into an ImportBatch, which then
 * goes through the normal import review (duplicate detection, provenance,
 * nothing written without confirmation).
 *
 * Formats verified against real runs:
 *   sherlock 0.16:     "[+] GitHub: https://www.github.com/user"
 *   maigret:           "[+] GitHubGist [GitHub]: https://gist.github.com/user"
 *                      followed by " ├─key: value" / " └─key: value" detail lines
 *   social-analyzer:   JSON {"detected": [{"link": "https://...", "status": "good", "rate": "%100.0", "metadata": [...]}]}
 *   holehe / ignorant: "[+] twitter.com"   (only-used mode)
 *   whoisit:           JSON (-p) RDAP summary for domains and IP networks
 *   dnsrecon:          "[*] \t A example.com 93.184.216.34"
 *   dnstwist:          JSON array [{"domain": "...", "fuzzer": "...", "dns_a": [...]}]
 *   waymore:           streamed http(s):// URLs, one per line (-mode U --stream)
 *   exiftool:          JSON array (-j -n) [{"SourceFile": "...", "Make": "...", "GPSLatitude": ...}]
 */
import type { EntityType } from '@/types';
import type { ImportBatch, ImportEntity } from '@/services/import/types';
import { toolBinName, type ToolId, type ToolSpec } from './catalog';

export interface ToolTarget {
  value: string;
  /** Existing case entity the tool ran on, if any. */
  entity?: { type: EntityType; name: string };
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*[A-Za-z]|\x1b\]8;;[^\x07\x1b]*(?:\x07|\x1b\\)/g;

export function cleanLines(stdout: string): string[] {
  return stdout
    .replace(ANSI, '')
    .split(/\r?\n|\r/)
    .map((l) => l.replace(/\s+$/, ''));
}

function httpUrl(v: string): string | undefined {
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

function parseJsonObjectOrArray(stdout: string, openChar: '{' | '['): unknown {
  const cleaned = stdout.replace(ANSI, '');
  const start = cleaned.indexOf(openChar);
  if (start < 0) throw new Error('No JSON payload found');
  const closeChar = openChar === '{' ? '}' : ']';
  const end = cleaned.lastIndexOf(closeChar);
  return JSON.parse(cleaned.slice(start, end >= start ? end + 1 : undefined));
}

interface Hit {
  site: string;
  url?: string;
  details: Record<string, string>;
  line: string;
}

export function parseSiteUrlHits(stdout: string): Hit[] {
  const hits: Hit[] = [];
  let last: Hit | null = null;
  for (const line of cleanLines(stdout)) {
    const m = /^\[\+\]\s+(.+?)(?:\s+\[[^\]]*\])?:\s+(https?:\/\/\S+)\s*$/.exec(line);
    if (m) {
      const url = httpUrl(m[2]);
      if (!url) continue;
      last = { site: m[1].trim(), url, details: {}, line };
      hits.push(last);
      continue;
    }
    const d = /^\s*[├└]─\s*([^:]+):\s*(.*)$/.exec(line);
    if (d && last) {
      const key = d[1].trim().replace(/\s+/g, '_').slice(0, 48);
      if (key && d[2].trim()) last.details[key] = d[2].trim().slice(0, 500);
      continue;
    }
    if (line.trim()) last = null;
  }
  const seen = new Set<string>();
  return hits.filter((h) => (seen.has(h.site.toLowerCase()) ? false : (seen.add(h.site.toLowerCase()), true)));
}

export function parseHoleheHits(stdout: string): Hit[] {
  const hits: Hit[] = [];
  for (const line of cleanLines(stdout)) {
    const m = /^\[\+\]\s+([a-z0-9][a-z0-9.-]*\.[a-z]{2,})(?:\s*\/\s*(.+))?\s*$/i.exec(line);
    if (!m) continue;
    hits.push({ site: m[1].toLowerCase(), details: m[2] ? { recovery_hint: m[2].trim() } : {}, line });
  }
  const seen = new Set<string>();
  return hits.filter((h) => (seen.has(h.site) ? false : (seen.add(h.site), true)));
}

// ── Social Analyzer ───────────────────────────────────────────────────────

function socialAnalyzerBatch(spec: ToolSpec, target: ToolTarget, stdout: string, observed: string): ImportBatch {
  const input: ImportEntity = {
    key: 'input',
    type: target.entity?.type ?? 'account',
    name: target.entity?.name ?? target.value,
    raw: { tool_input: target.value },
  };
  const batch: ImportBatch = {
    format: `tool:${spec.id}`,
    tool: spec.name,
    fileName: `${toolBinName(spec)} --username ${target.value}`,
    entities: [input],
    relationships: [],
    unmapped: [],
    warnings: [],
  };

  let payload: Record<string, unknown>;
  try {
    const parsed = parseJsonObjectOrArray(stdout, '{');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Not an object');
    payload = parsed as Record<string, unknown>;
  } catch {
    batch.warnings.push('Social Analyzer output could not be parsed as JSON (the run may have been stopped early).');
    return batch;
  }

  const detected = Array.isArray(payload.detected) ? (payload.detected as Record<string, unknown>[]) : [];
  const seenSites = new Set<string>();

  for (const item of detected) {
    if (item?.status === 'bad') continue;
    const url = typeof item?.link === 'string' ? httpUrl(item.link.trim()) : undefined;
    if (!url) continue;

    let site = '';
    const metaList = Array.isArray(item.metadata) ? (item.metadata as Record<string, unknown>[]) : [];
    const metaMap = new Map<string, string>();
    for (const m of metaList) {
      const k = typeof m?.property === 'string' ? m.property : typeof m?.name === 'string' ? m.name : '';
      const v = typeof m?.content === 'string' ? m.content.trim() : '';
      if (k && v && !metaMap.has(k)) metaMap.set(k, v.slice(0, 400));
    }
    site = metaMap.get('og:site_name') || new URL(url).hostname.replace(/^www\./i, '');
    const siteKey = site.toLowerCase();
    if (seenSites.has(siteKey)) continue;
    seenSites.add(siteKey);

    const attributes: Record<string, unknown> = {
      platform: site,
      url,
      username: target.value,
    };
    if (typeof item.title === 'string' && item.title.trim()) attributes.title = item.title.trim().slice(0, 300);
    if (typeof item.rate === 'string' && item.rate.trim()) attributes.match_rate = item.rate.trim();
    if (typeof item.country === 'string' && item.country.trim()) attributes.country = item.country.trim();
    if (typeof item.language === 'string' && item.language.trim()) attributes.language = item.language.trim();
    if (typeof item.type === 'string' && item.type.trim()) attributes.category = item.type.trim();
    const desc = metaMap.get('og:description') || metaMap.get('description');
    if (desc) attributes.bio = desc;

    const idx = batch.entities.length - 1;
    const key = `sa${idx}`;
    batch.entities.push({
      key,
      type: 'account',
      name: `${target.value} (${site})`,
      aliases: [url],
      attributes,
      tags: [spec.id],
      source_url: url,
      observed_at: observed,
      raw: { link: url, status: item.status, rate: item.rate, title: item.title },
    });
    batch.relationships.push({
      key: `rel${idx}`,
      source: 'input',
      target: key,
      type: 'has_account',
      directed: true,
      status: 'candidate',
      source_url: url,
      observed_at: observed,
      note: `Detected by ${spec.name} for "${target.value}" on ${site}${item.rate ? ` (${item.rate})` : ''}.`,
      raw: { link: url, rate: item.rate },
    });
  }

  if (batch.entities.length === 1) {
    batch.warnings.push(`${spec.name} detected no matching profiles for "${target.value}".`);
  }
  return batch;
}

// ── DNSRecon ──────────────────────────────────────────────────────────────

export interface DnsRecord {
  type: string;
  name: string;
  data: string;
  line: string;
}

/** Lines look like "[*] \t A example.com 93.184.216.34" (verified against dnsrecon output). */
export function parseDnsReconRecords(stdout: string): DnsRecord[] {
  const out: DnsRecord[] = [];
  const seen = new Set<string>();
  for (const line of cleanLines(stdout)) {
    const m = /^\[\*\]\s+([A-Z0-9]{1,10})\s+(\S+)\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const [, type, name, data] = m;
    if (!/^(A|AAAA|NS|MX|CNAME|SOA|TXT|SRV|PTR)$/.test(type)) continue;
    const key = `${type}|${name.toLowerCase()}|${data}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type, name: name.toLowerCase().replace(/\.$/, ''), data: data.trim(), line });
  }
  return out;
}

const isIp = (v: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(v) || (/^[0-9a-f:]+:[0-9a-f:]*$/i.test(v) && v.includes(':'));

function dnsReconBatch(spec: ToolSpec, target: ToolTarget, stdout: string, observed: string): ImportBatch {
  const domain = target.value.toLowerCase();
  const input: ImportEntity = {
    key: 'input',
    type: target.entity?.type ?? 'domain',
    name: target.entity?.name ?? domain,
    raw: { tool_input: domain },
  };
  const batch: ImportBatch = {
    format: `tool:${spec.id}`,
    tool: spec.name,
    fileName: `${toolBinName(spec)} -d ${domain}`,
    entities: [input],
    relationships: [],
    unmapped: [],
    warnings: [],
  };
  const byName = new Map<string, string>(); // "type|name" → key
  const seenRel = new Set<string>();
  const entity = (type: EntityType, name: string, raw: string) => {
    if (type === 'domain' && name === domain) return 'input';
    const k = `${type}|${name}`;
    let key = byName.get(k);
    if (!key) {
      key = `dns${batch.entities.length}`;
      byName.set(k, key);
      batch.entities.push({ key, type, name, tags: [spec.id], observed_at: observed, raw });
    }
    return key;
  };
  const link = (from: string, to: string, type: string, raw: string, note: string) => {
    const k = `${from}>${to}|${type}`;
    if (from === to || seenRel.has(k)) return;
    seenRel.add(k);
    batch.relationships.push({
      key: `rel${batch.relationships.length}`,
      source: from,
      target: to,
      type,
      directed: true,
      status: 'candidate',
      observed_at: observed,
      note,
      raw,
    });
  };

  for (const r of parseDnsReconRecords(stdout)) {
    const host = r.name;
    switch (r.type) {
      case 'A':
      case 'AAAA': {
        if (!isIp(r.data)) break;
        const h = entity('domain', host, r.line);
        link(h, entity('ip', r.data, r.line), 'resolves_to', r.line, `${r.type} record of ${host}`);
        if (h !== 'input' && !host.endsWith(`.${domain}`) && host !== domain) break;
        if (h !== 'input') link('input', h, 'has_subdomain', r.line, `${host} found in ${domain}'s DNS`);
        break;
      }
      case 'NS':
      case 'MX': {
        const ns = entity('domain', host, r.line);
        link('input', ns, r.type === 'NS' ? 'uses_nameserver' : 'mail_handled_by', r.line, `${r.type} record of ${domain}`);
        if (isIp(r.data)) link(ns, entity('ip', r.data, r.line), 'resolves_to', r.line, `Address of ${host}`);
        break;
      }
      case 'CNAME': {
        const alias = entity('domain', host, r.line);
        const target2 = entity('domain', r.data.replace(/\.$/, '').toLowerCase(), r.line);
        link(alias, target2, 'alias_of', r.line, `CNAME ${host} → ${r.data}`);
        if (alias !== 'input') link('input', alias, 'has_subdomain', r.line, `${host} found in ${domain}'s DNS`);
        break;
      }
      default:
        batch.unmapped.push({ reason: `${r.type} record (kept as reference)`, raw: r.line });
    }
  }
  if (batch.entities.length === 1) batch.warnings.push(`${spec.name} found no A/AAAA/NS/MX records for "${domain}".`);
  return batch;
}

// ── dnstwist ──────────────────────────────────────────────────────────────

const MAX_LOOKALIKES = 300;

function dnsTwistBatch(spec: ToolSpec, target: ToolTarget, stdout: string, observed: string): ImportBatch {
  const domain = target.value.toLowerCase();
  const input: ImportEntity = { key: 'input', type: target.entity?.type ?? 'domain', name: target.entity?.name ?? domain, raw: { tool_input: domain } };
  const batch: ImportBatch = {
    format: `tool:${spec.id}`,
    tool: spec.name,
    fileName: `${toolBinName(spec)} ${domain}`,
    entities: [input],
    relationships: [],
    unmapped: [],
    warnings: [],
  };

  let rows: unknown;
  try {
    rows = parseJsonObjectOrArray(stdout, '[');
  } catch {
    batch.warnings.push('dnstwist output could not be parsed as JSON (the run may have been stopped early).');
    return batch;
  }
  if (!Array.isArray(rows)) return batch;
  let count = 0;
  for (const row of rows as Record<string, unknown>[]) {
    const name = typeof row?.domain === 'string' ? row.domain.toLowerCase() : '';
    const fuzzer = typeof row?.fuzzer === 'string' ? row.fuzzer : '';
    if (!name || fuzzer === '*original' || name === domain) continue;
    if (count >= MAX_LOOKALIKES) {
      batch.unmapped.push({ reason: 'beyond the 300 look-alike limit', raw: row });
      continue;
    }
    const list = (k: string) => (Array.isArray(row[k]) ? (row[k] as unknown[]).filter((x) => typeof x === 'string').slice(0, 8) : []);
    const attributes: Record<string, unknown> = { fuzzer, lookalike_of: domain };
    for (const [attr, k] of [
      ['dns_a', 'dns_a'],
      ['dns_aaaa', 'dns_aaaa'],
      ['dns_mx', 'dns_mx'],
      ['dns_ns', 'dns_ns'],
    ] as const) {
      const v = list(k);
      if (v.length) attributes[attr] = v.join(', ');
    }
    const key = `twist${count++}`;
    batch.entities.push({ key, type: 'domain', name, attributes, tags: [spec.id, 'lookalike'], observed_at: observed, raw: row });
    batch.relationships.push({
      key: `rel${count}`,
      source: 'input',
      target: key,
      type: 'lookalike_domain',
      directed: true,
      status: 'candidate',
      observed_at: observed,
      note: `Registered look-alike of ${domain} (${fuzzer || 'permutation'}). Check before treating as malicious.`,
      raw: row,
    });
  }
  if (count === 0) batch.warnings.push(`dnstwist found no registered look-alike domains of "${domain}".`);
  if (rows.length > MAX_LOOKALIKES + 1) batch.warnings.push(`Only the first ${MAX_LOOKALIKES} look-alike domains are listed; the rest are kept in the import source.`);
  return batch;
}

// ── whoisit (RDAP for Domain & IP) ────────────────────────────────────────

function normalisePhoneLoose(raw: string): string | null {
  const cleaned = raw.replace(/^tel:/i, '').trim();
  const digits = cleaned.replace(/[^\d+]/g, '');
  return digits.length >= 7 ? cleaned : null;
}

function whoisitBatch(spec: ToolSpec, target: ToolTarget, stdout: string, observed: string): ImportBatch {
  const query = target.value.toLowerCase();
  const targetIsIp = isIp(query);
  const inputType: EntityType = target.entity?.type ?? (targetIsIp ? 'ip' : 'domain');
  const input: ImportEntity = {
    key: 'input',
    type: inputType,
    name: target.entity?.name ?? query,
    attributes: {},
    raw: { tool_input: query },
  };
  const batch: ImportBatch = {
    format: `tool:${spec.id}`,
    tool: spec.name,
    fileName: `${toolBinName(spec)} ${query}`,
    entities: [input],
    relationships: [],
    unmapped: [],
    warnings: [],
  };

  let doc: Record<string, unknown>;
  try {
    const parsed = parseJsonObjectOrArray(stdout, '{');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Not an object');
    doc = parsed as Record<string, unknown>;
  } catch {
    batch.warnings.push('whoisit output could not be parsed as RDAP JSON.');
    return batch;
  }

  const rdapUrl = typeof doc.url === 'string' ? httpUrl(doc.url) : undefined;
  const inputAttrs: Record<string, unknown> = {};
  for (const [k, label] of [
    ['handle', 'rdap_handle'],
    ['rir', 'rir'],
    ['whois_server', 'whois_server'],
    ['registration_date', 'registered_at'],
    ['expiration_date', 'expires_at'],
    ['last_changed_date', 'updated_rdap_at'],
  ] as const) {
    if (typeof doc[k] === 'string' && (doc[k] as string).trim()) {
      inputAttrs[label] = (doc[k] as string).trim();
    }
  }
  if (typeof doc.dnssec === 'boolean') inputAttrs.dnssec = doc.dnssec;
  if (Array.isArray(doc.status) && doc.status.length > 0) {
    inputAttrs.rdap_status = (doc.status as unknown[]).filter((x) => typeof x === 'string').join(', ');
  }
  if (Array.isArray(doc.description) && doc.description.length > 0) {
    inputAttrs.network_description = (doc.description as unknown[]).filter((x) => typeof x === 'string').join(' · ').slice(0, 400);
  }
  input.attributes = inputAttrs;

  const byTypeAndName = new Map<string, string>();
  const seenRel = new Set<string>();

  const addEntity = (type: EntityType, name: string, attributes: Record<string, unknown>, raw: unknown): string | null => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    if (type === inputType && trimmed.toLowerCase() === query) return 'input';
    const mapKey = `${type}|${trimmed.toLowerCase()}`;
    const existing = byTypeAndName.get(mapKey);
    if (existing) return existing;
    const key = `rdap${batch.entities.length}`;
    byTypeAndName.set(mapKey, key);
    batch.entities.push({
      key,
      type,
      name: trimmed,
      attributes,
      tags: ['whoisit', 'rdap'],
      source_url: rdapUrl,
      observed_at: observed,
      raw,
    });
    return key;
  };

  const addLink = (from: string, to: string | null, type: string, note: string, raw: unknown) => {
    if (!to || from === to) return;
    const relKey = `${from}>${to}|${type}`;
    if (seenRel.has(relKey)) return;
    seenRel.add(relKey);
    batch.relationships.push({
      key: `rel${batch.relationships.length}`,
      source: from,
      target: to,
      type,
      directed: true,
      status: 'candidate',
      source_url: rdapUrl,
      observed_at: observed,
      note,
      raw,
    });
  };

  // IP network block name (e.g. "APNIC-LABS" / "CLOUDFLARENET")
  if (targetIsIp && typeof doc.name === 'string' && doc.name.trim()) {
    const netAttrs: Record<string, unknown> = {};
    if (typeof doc.handle === 'string' && doc.handle.trim()) netAttrs.ip_range = doc.handle.trim();
    if (typeof doc.rir === 'string' && doc.rir.trim()) netAttrs.rir = doc.rir.trim().toUpperCase();
    if (inputAttrs.network_description) netAttrs.description = inputAttrs.network_description;
    const netOrg = addEntity('organization', doc.name.trim(), netAttrs, { name: doc.name, handle: doc.handle, rir: doc.rir });
    addLink('input', netOrg, 'allocated_to', `IP network ${doc.handle || query} (${doc.name})`, { handle: doc.handle });
  }

  // Nameservers on domain RDAP
  const nsIps = doc.nameserver_ips && typeof doc.nameserver_ips === 'object' ? (doc.nameserver_ips as Record<string, unknown>) : {};
  if (Array.isArray(doc.nameservers)) {
    for (const rawNs of doc.nameservers) {
      if (typeof rawNs !== 'string' || !rawNs.trim()) continue;
      const nsHost = rawNs.trim().toLowerCase().replace(/\.$/, '');
      const nsKey = addEntity('domain', nsHost, { role: 'nameserver' }, rawNs);
      addLink('input', nsKey, 'uses_nameserver', `RDAP nameserver for ${query}`, rawNs);
      const ipsForNs = nsIps[rawNs] ?? nsIps[nsHost];
      if (nsKey && Array.isArray(ipsForNs)) {
        for (const ipVal of ipsForNs) {
          if (typeof ipVal === 'string' && isIp(ipVal)) {
            const ipKey = addEntity('ip', ipVal.toLowerCase(), {}, ipVal);
            addLink(nsKey, ipKey, 'resolves_to', `Glue IP of nameserver ${nsHost}`, ipVal);
          }
        }
      }
    }
  }

  // Role entities: registrar, registrant, administrative, technical, abuse, billing
  const entitiesObj = doc.entities && typeof doc.entities === 'object' ? (doc.entities as Record<string, unknown>) : {};
  const roleRelMap: Record<string, string> = {
    registrar: 'registered_with',
    registrant: 'registered_to',
    administrative: 'managed_by',
    technical: 'managed_by',
    abuse: 'abuse_contact',
    billing: 'managed_by',
  };

  for (const [role, entries] of Object.entries(entitiesObj)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries as Record<string, unknown>[]) {
      const name = typeof entry?.name === 'string' && entry.name.trim() ? entry.name.trim() : '';
      const kind = typeof entry?.kind === 'string' ? entry.kind : '';
      const entType: EntityType = kind === 'individual' ? 'person' : 'organization';
      const attrs: Record<string, unknown> = { rdap_role: role };
      if (typeof entry?.handle === 'string' && entry.handle.trim()) attrs.rdap_handle = entry.handle.trim();
      if (typeof entry?.rir === 'string' && entry.rir.trim()) attrs.rir = entry.rir.trim();
      const addr = entry?.address && typeof entry.address === 'object' ? (entry.address as Record<string, unknown>) : null;
      if (addr && typeof addr.label === 'string' && addr.label.trim()) {
        attrs.address = addr.label.trim().replace(/\s+/g, ', ');
      }

      const orgKey = name ? addEntity(entType, name, attrs, entry) : null;
      if (orgKey) {
        addLink('input', orgKey, roleRelMap[role] ?? 'associated_with', `RDAP ${role} record for ${query}`, entry);
      }
      const anchor = orgKey ?? 'input';

      const emails = new Set<string>();
      if (typeof entry?.email === 'string' && entry.email.includes('@')) emails.add(entry.email.trim().toLowerCase());
      if (Array.isArray(entry?.emails)) {
        for (const em of entry.emails) if (typeof em === 'string' && em.includes('@')) emails.add(em.trim().toLowerCase());
      }
      for (const em of emails) {
        const emKey = addEntity('email', em, { rdap_role: role }, { role, email: em });
        addLink(anchor, emKey, 'has_email', `RDAP ${role} email for ${name || query}`, { role, email: em });
      }

      const phones = new Set<string>();
      if (typeof entry?.tel === 'string') {
        const p = normalisePhoneLoose(entry.tel);
        if (p) phones.add(p);
      }
      if (Array.isArray(entry?.phones)) {
        for (const ph of entry.phones) {
          if (typeof ph === 'string') {
            const p = normalisePhoneLoose(ph);
            if (p) phones.add(p);
          }
        }
      }
      for (const ph of phones) {
        const phKey = addEntity('phone', ph, { rdap_role: role }, { role, phone: ph });
        addLink(anchor, phKey, 'has_phone', `RDAP ${role} phone for ${name || query}`, { role, phone: ph });
      }
    }
  }

  if (batch.entities.length === 1) {
    batch.warnings.push(`whoisit returned no linked RDAP entities or nameservers for "${query}".`);
  }
  return batch;
}

// ── waymore (Wayback Machine & URLScan archived URLs) ─────────────────────

const MAX_WAYMORE_ENTITIES = 200;
const DOC_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|csv|json|xml|ya?ml|sql|bak|zip|tar\.gz|7z|env|conf|log)$/i;
const INTERESTING_PATH_RE = /\/(admin|api|auth|login|graphql|config|backup|export|upload|wp-json|v\d+|internal|portal|dashboard)(\/|$|\?)/i;

function waymoreBatch(spec: ToolSpec, target: ToolTarget, stdout: string, observed: string): ImportBatch {
  const domain = target.value.toLowerCase();
  const input: ImportEntity = {
    key: 'input',
    type: target.entity?.type ?? 'domain',
    name: target.entity?.name ?? domain,
    raw: { tool_input: domain },
  };
  const batch: ImportBatch = {
    format: `tool:${spec.id}`,
    tool: spec.name,
    fileName: `${toolBinName(spec)} -i ${domain}`,
    entities: [input],
    relationships: [],
    unmapped: [],
    warnings: [],
  };

  const hostKeys = new Map<string, string>([[domain, 'input']]);
  const hostUrlCounts = new Map<string, number>();
  const seenUrls = new Set<string>();
  const notableUrls: { url: string; host: string; pathname: string; isDoc: boolean }[] = [];

  for (const rawLine of cleanLines(stdout)) {
    const trimmed = rawLine.trim();
    if (!/^https?:\/\//i.test(trimmed)) continue;
    const clean = httpUrl(trimmed);
    if (!clean) continue;
    let parsed: URL;
    try {
      parsed = new URL(clean);
    } catch {
      continue;
    }
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (host !== domain && !host.endsWith(`.${domain}`)) continue;

    // Normalise default ports for deduplication
    const normUrl = `${parsed.protocol}//${host}${parsed.port && parsed.port !== '80' && parsed.port !== '443' ? `:${parsed.port}` : ''}${parsed.pathname}${parsed.search}`;
    if (seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);
    hostUrlCounts.set(host, (hostUrlCounts.get(host) ?? 0) + 1);

    if (host !== domain && !hostKeys.has(host) && batch.entities.length - 1 < MAX_WAYMORE_ENTITIES) {
      const key = `sub${batch.entities.length}`;
      hostKeys.set(host, key);
      batch.entities.push({
        key,
        type: 'domain',
        name: host,
        attributes: { parent_domain: domain, source_archive: 'waymore' },
        tags: ['waymore', 'subdomain'],
        source_url: normUrl,
        observed_at: observed,
        raw: normUrl,
      });
      batch.relationships.push({
        key: `rel${batch.relationships.length}`,
        source: 'input',
        target: key,
        type: 'has_subdomain',
        directed: true,
        status: 'candidate',
        source_url: normUrl,
        observed_at: observed,
        note: `Archived subdomain discovered by waymore (${normUrl})`,
        raw: normUrl,
      });
    }

    const pathOnly = parsed.pathname || '/';
    const isDoc = DOC_EXT_RE.test(pathOnly);
    const isInteresting = isDoc || INTERESTING_PATH_RE.test(pathOnly) || (pathOnly !== '/' && seenUrls.size <= 30);
    if (isInteresting) {
      notableUrls.push({ url: normUrl, host, pathname: pathOnly, isDoc });
    } else {
      batch.unmapped.push({ reason: 'archived URL (kept in import source)', raw: normUrl });
    }
  }

  // Update subdomain URL counts on created subdomain entities
  for (const ent of batch.entities) {
    if (ent.key !== 'input' && ent.type === 'domain') {
      const count = hostUrlCounts.get(ent.name);
      if (count) ent.attributes = { ...ent.attributes, archived_urls: count };
    }
  }

  for (const item of notableUrls) {
    if (batch.entities.length - 1 >= MAX_WAYMORE_ENTITIES) {
      batch.unmapped.push({ reason: `beyond the ${MAX_WAYMORE_ENTITIES} entity limit`, raw: item.url });
      continue;
    }
    const parentKey = hostKeys.get(item.host) ?? 'input';
    const key = `url${batch.entities.length}`;
    const type: EntityType = item.isDoc ? 'document' : 'website';
    batch.entities.push({
      key,
      type,
      name: item.url.slice(0, 240),
      attributes: { url: item.url, host: item.host, path: item.pathname },
      tags: ['waymore', 'archived'],
      source_url: item.url,
      observed_at: observed,
      raw: item.url,
    });
    batch.relationships.push({
      key: `rel${batch.relationships.length}`,
      source: parentKey,
      target: key,
      type: item.isDoc ? 'hosts_document' : 'has_archived_url',
      directed: true,
      status: 'candidate',
      source_url: item.url,
      observed_at: observed,
      note: `Historical URL archived for ${item.host}`,
      raw: item.url,
    });
  }

  if (seenUrls.size === 0) {
    batch.warnings.push(`waymore found no archived URLs for "${domain}".`);
  } else if (batch.entities.length - 1 >= MAX_WAYMORE_ENTITIES) {
    batch.warnings.push(
      `Found ${seenUrls.size} archived URLs; the top ${MAX_WAYMORE_ENTITIES} subdomains/endpoints are listed and the rest are preserved in the import source.`
    );
  }
  return batch;
}

// ── ExifTool (local file metadata, offline) ───────────────────────────────

function basenameOfPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}

const EMAIL_IN_TEXT_RE = /\b([A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24})\b/g;
const URL_IN_TEXT_RE = /\b(https?:\/\/[^\s"'<>)\]]+)/gi;

function exiftoolBatch(spec: ToolSpec, target: ToolTarget, stdout: string, observed: string): ImportBatch {
  const fileName = basenameOfPath(target.value);
  const input: ImportEntity = {
    key: 'input',
    type: target.entity?.type ?? 'document',
    name: target.entity?.name ?? fileName,
    attributes: {},
    tags: target.entity ? undefined : ['exiftool'],
    observed_at: observed,
    raw: { file: fileName },
  };
  const batch: ImportBatch = {
    format: `tool:${spec.id}`,
    tool: spec.name,
    fileName: `${toolBinName(spec)} ${fileName}`,
    entities: [input],
    relationships: [],
    unmapped: [],
    warnings: [],
  };

  let arr: unknown;
  try {
    arr = parseJsonObjectOrArray(stdout, '[');
  } catch {
    batch.warnings.push('ExifTool output could not be parsed as JSON.');
    return batch;
  }
  if (!Array.isArray(arr) || arr.length === 0 || typeof arr[0] !== 'object' || !arr[0]) {
    batch.warnings.push(`ExifTool returned no metadata for "${fileName}".`);
    return batch;
  }

  const meta = arr[0] as Record<string, unknown>;
  const str = (k: string): string => {
    const v = meta[k];
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return v.filter((x) => typeof x === 'string').join(', ').trim();
    return '';
  };

  const attrs: Record<string, unknown> = { file_name: fileName };
  const COPY_FIELDS: [string, string][] = [
    ['FileType', 'file_type'],
    ['MIMEType', 'mime_type'],
    ['FileSize', 'file_size'],
    ['CreateDate', 'create_date'],
    ['DateTimeOriginal', 'date_taken'],
    ['ModifyDate', 'modify_date'],
    ['Make', 'camera_make'],
    ['Model', 'camera_model'],
    ['LensModel', 'lens_model'],
    ['SerialNumber', 'serial_number'],
    ['CameraSerialNumber', 'camera_serial'],
    ['Software', 'software'],
    ['CreatorTool', 'creator_tool'],
    ['Producer', 'pdf_producer'],
    ['Title', 'title'],
    ['Subject', 'subject'],
    ['Description', 'description'],
    ['Copyright', 'copyright'],
    ['PageCount', 'page_count'],
  ];
  for (const [srcKey, dstKey] of COPY_FIELDS) {
    const val = str(srcKey);
    if (val) attrs[dstKey] = val.slice(0, 400);
  }
  const w = meta.ImageWidth;
  const h = meta.ImageHeight;
  if ((typeof w === 'number' || typeof w === 'string') && (typeof h === 'number' || typeof h === 'string')) {
    attrs.dimensions = `${w}×${h}`;
  }

  const byKey = new Map<string, string>();
  const addLinked = (
    type: EntityType,
    name: string,
    relType: string,
    note: string,
    extraAttrs: Record<string, unknown> = {},
  ) => {
    const clean = name.trim();
    if (!clean) return;
    const dedup = `${type}|${clean.toLowerCase()}`;
    if (byKey.has(dedup)) return;
    const key = `exif${batch.entities.length}`;
    byKey.set(dedup, key);
    batch.entities.push({
      key,
      type,
      name: clean,
      attributes: extraAttrs,
      tags: ['exiftool'],
      observed_at: observed,
      raw: { source_file: fileName, field: note },
    });
    batch.relationships.push({
      key: `rel${batch.relationships.length}`,
      source: 'input',
      target: key,
      type: relType,
      directed: true,
      status: 'candidate',
      observed_at: observed,
      note,
      raw: { source_file: fileName, field: note },
    });
  };

  // 1. GPS coordinates → Location entity
  const lat = typeof meta.GPSLatitude === 'number' ? meta.GPSLatitude : Number(meta.GPSLatitude);
  const lon = typeof meta.GPSLongitude === 'number' ? meta.GPSLongitude : Number(meta.GPSLongitude);
  if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    const latFixed = Number(lat.toFixed(6));
    const lonFixed = Number(lon.toFixed(6));
    attrs.gps_coordinates = `${latFixed}, ${lonFixed}`;
    const locAttrs: Record<string, unknown> = { latitude: latFixed, longitude: lonFixed };
    const alt = typeof meta.GPSAltitude === 'number' ? meta.GPSAltitude : Number(meta.GPSAltitude);
    if (Number.isFinite(alt)) locAttrs.altitude_m = Number(alt.toFixed(1));
    if (attrs.date_taken || attrs.create_date) locAttrs.captured_at = attrs.date_taken || attrs.create_date;
    addLinked('location', `${latFixed}, ${lonFixed}`, 'located_at', `EXIF GPS coordinates in ${fileName}`, locAttrs);
  }

  // 2. Author / Creator / Artist / Owner
  const authors = new Set<string>();
  for (const k of ['Author', 'Artist', 'Creator', 'XPAuthor', 'OwnerName', 'CameraOwnerName', 'LastModifiedBy']) {
    const v = str(k);
    if (v && v.length >= 2 && !/^(unknown|none|n\/a|admin|user)$/i.test(v)) authors.add(v);
  }
  for (const author of authors) {
    addLinked('person', author, 'created_by', `Metadata author/owner in ${fileName}`, { role: 'author' });
  }

  // 3. Organization / Publisher / Company
  const orgs = new Set<string>();
  for (const k of ['Publisher', 'Company', 'Organization', 'Source']) {
    const v = str(k);
    if (v && v.length >= 2) orgs.add(v);
  }
  for (const org of orgs) {
    addLinked('organization', org, 'published_by', `Metadata organization in ${fileName}`);
  }

  // 4. Camera / capture device
  const make = str('Make');
  const model = str('Model');
  if (make || model) {
    const deviceName = model && make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : model || make;
    const isPhone = /iphone|pixel|galaxy|sm-[a-z0-9]+|redmi|xiaomi|oneplus|huawei|motorola/i.test(deviceName);
    const devAttrs: Record<string, unknown> = {};
    if (make) devAttrs.make = make;
    if (model) devAttrs.model = model;
    if (attrs.serial_number || attrs.camera_serial) devAttrs.serial_number = attrs.serial_number || attrs.camera_serial;
    if (attrs.lens_model) devAttrs.lens = attrs.lens_model;
    if (!isPhone) devAttrs.device_kind = 'camera';
    addLinked(
      isPhone ? 'smartphone' : 'custom',
      deviceName,
      'captured_with',
      `EXIF device in ${fileName}`,
      devAttrs,
    );
  }

  // 5. Emails & HTTP(S) URLs embedded in XMP / comments / copyright
  const textPool = [
    str('CreatorWorkEmail'),
    str('CreatorWorkURL'),
    str('Copyright'),
    str('Comment'),
    str('UserComment'),
    str('XPComment'),
    str('Rights'),
    str('Instructions'),
  ]
    .filter(Boolean)
    .join('\n');

  for (const m of textPool.matchAll(EMAIL_IN_TEXT_RE)) {
    addLinked('email', m[1].toLowerCase(), 'mentions', `Email found in ${fileName} metadata`);
  }
  for (const m of textPool.matchAll(URL_IN_TEXT_RE)) {
    const u = httpUrl(m[1].replace(/[.,;:]+$/, ''));
    if (u && !/ns\.adobe\.com|purl\.org|w3\.org/i.test(u)) {
      addLinked('website', u, 'mentions', `URL found in ${fileName} metadata`, { url: u });
    }
  }

  input.attributes = attrs;

  if (batch.entities.length === 1 && Object.keys(attrs).length <= 1) {
    batch.warnings.push(`ExifTool found no notable metadata fields in "${fileName}".`);
  }
  return batch;
}

export function toolOutputToBatch(spec: ToolSpec, target: ToolTarget, stdout: string, ranAt = new Date()): ImportBatch {
  const observed = ranAt.toISOString();
  if (spec.id === 'social-analyzer') return socialAnalyzerBatch(spec, target, stdout, observed);
  if (spec.id === 'whoisit') return whoisitBatch(spec, target, stdout, observed);
  if (spec.id === 'dnsrecon') return dnsReconBatch(spec, target, stdout, observed);
  if (spec.id === 'dnstwist') return dnsTwistBatch(spec, target, stdout, observed);
  if (spec.id === 'waymore') return waymoreBatch(spec, target, stdout, observed);
  if (spec.id === 'exiftool') return exiftoolBatch(spec, target, stdout, observed);

  // Holehe and Ignorant print "[+] service" lines; Sherlock and Maigret print "[+] Site: URL".
  const hits = spec.id === 'holehe' || spec.id === 'ignorant' ? parseHoleheHits(stdout) : parseSiteUrlHits(stdout);

  const inputType: EntityType =
    target.entity?.type ?? (spec.input.kind === 'email' ? 'email' : spec.input.kind === 'phone' ? 'phone' : 'account');
  const input: ImportEntity = {
    key: 'input',
    type: inputType,
    name: target.entity?.name ?? target.value,
    raw: { tool_input: target.value },
  };

  const relType: Partial<Record<ToolId, string>> = {
    sherlock: 'has_account',
    maigret: 'has_account',
    holehe: 'registered_on',
    ignorant: 'registered_on',
  };
  const entities: ImportEntity[] = [input];
  const batch: ImportBatch = {
    format: `tool:${spec.id}`,
    tool: spec.name,
    fileName: `${toolBinName(spec)} ${target.value}`,
    entities,
    relationships: [],
    unmapped: [],
    warnings: [],
  };

  hits.forEach((h, i) => {
    const key = `hit${i}`;
    const attributes: Record<string, unknown> = { platform: h.site, ...(h.url ? { url: h.url } : {}), ...h.details };
    if (spec.input.kind === 'username') attributes.username = target.value;
    else if (spec.input.kind === 'phone') attributes.phone = target.value;
    else attributes.email = target.value;
    entities.push({
      key,
      type: 'account',
      name: `${target.value} (${h.site})`,
      aliases: h.url ? [h.url] : [],
      attributes,
      tags: [spec.id],
      source_url: h.url,
      observed_at: observed,
      raw: h.line,
    });
    batch.relationships.push({
      key: `rel${i}`,
      source: 'input',
      target: key,
      type: relType[spec.id] ?? 'related_to',
      directed: true,
      status: 'candidate',
      source_url: h.url,
      observed_at: observed,
      note: `Reported by ${spec.name} for "${target.value}" on ${h.site}.`,
      raw: h.line,
    });
  });

  if (hits.length === 0) batch.warnings.push(`${spec.name} reported no results for "${target.value}".`);
  return batch;
}

/**
 * Counts reviewable findings in a single-target tool batch.
 * Normally `batch.entities.length - 1` (excluding the input entity), except for
 * ExifTool on a brand-new local file where the extracted document entity itself
 * carries metadata attributes worth importing even if no GPS/author was present.
 */
export function countBatchHits(spec: ToolSpec, batch: ImportBatch, hasExistingTarget: boolean): number {
  const linked = Math.max(0, batch.entities.length - 1);
  if (linked > 0) return linked;
  if (spec.id === 'exiftool' && !hasExistingTarget) {
    const attrCount = Object.keys(batch.entities[0]?.attributes ?? {}).length;
    return attrCount > 1 ? 1 : 0;
  }
  return 0;
}

/**
 * Combines multiple single-target ImportBatches (from a batch run across
 * selected entities) into one ImportBatch with collision-free entity and
 * relationship keys so all findings can be reviewed together in ImportReview.
 */
export function mergeImportBatches(spec: ToolSpec, batches: ImportBatch[], label?: string): ImportBatch {
  const combined: ImportBatch = {
    format: `tool:${spec.id}`,
    tool: spec.name,
    fileName: label || `${toolBinName(spec)} (${batches.length} targets)`,
    entities: [],
    relationships: [],
    unmapped: [],
    warnings: [],
  };

  const sharedByTypeAndName = new Map<string, string>();

  batches.forEach((b, idx) => {
    const keyMap = new Map<string, string>();
    for (const ent of b.entities) {
      const dedup = `${ent.type}|${ent.name.trim().toLowerCase()}`;
      const existingKey = sharedByTypeAndName.get(dedup);
      if (existingKey) {
        keyMap.set(ent.key, existingKey);
        continue;
      }
      const newKey = `b${idx}_${ent.key}`;
      keyMap.set(ent.key, newKey);
      sharedByTypeAndName.set(dedup, newKey);
      combined.entities.push({ ...ent, key: newKey });
    }
    for (const rel of b.relationships) {
      const source = keyMap.get(rel.source);
      const target = keyMap.get(rel.target);
      if (!source || !target || source === target) continue;
      combined.relationships.push({
        ...rel,
        key: `b${idx}_${rel.key}`,
        source,
        target,
      });
    }
    combined.unmapped.push(...b.unmapped);
    combined.warnings.push(...b.warnings);
  });

  return combined;
}

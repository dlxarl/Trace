/**
 * Marketplace catalog of external OSINT tools TRACE can install and run.
 *
 * Shared by the Electron main process (which builds the exact command line —
 * the renderer can only pass a catalog id and a validated input value) and the
 * renderer (which shows the catalog and parses the output into an import batch).
 *
 * PyPI tools are installed into their own virtual environments under the app's
 * data folder; system binary tools (such as ExifTool) use an existing binary on
 * the computer without touching the network.
 */
import type { EntityType } from '@/types';

export type ToolId =
  | 'sherlock'
  | 'maigret'
  | 'social-analyzer'
  | 'holehe'
  | 'ignorant'
  | 'dnsrecon'
  | 'dnstwist'
  | 'whoisit'
  | 'waymore'
  | 'exiftool';

export type ToolInputKind = 'username' | 'email' | 'phone' | 'domain' | 'domain_or_ip' | 'file';
export type ToolCategory = 'Username' | 'Email' | 'Phone' | 'Domain' | 'Domain & IP' | 'File';

export interface SystemToolSpec {
  bin: string;
  installHint: {
    darwin: string;
    win32: string;
    linux: string;
    nixos: string;
  };
}

export interface ToolSpec {
  id: ToolId;
  name: string;
  tagline: string;
  description: string;
  image: string;
  category: ToolCategory;
  homepage: string;
  license: string;
  /** PyPI package and console script it installs (absent for system binaries). */
  pip?: { package: string; bin: string };
  /** System binary detected on PATH (absent for PyPI-managed tools). */
  system?: SystemToolSpec;
  input: {
    kind: ToolInputKind;
    label: string;
    placeholder: string;
    /** Entity types whose name/path can be used as the input. */
    entityTypes: EntityType[];
  };
  /** Rough duration hint shown before running. */
  durationHint: string;
  /** Hard limit; the run is killed after this many seconds. */
  timeoutSec: number;
}

export const isSystemTool = (spec: ToolSpec): boolean => !!spec.system && !spec.pip;
export const toolBinName = (spec: ToolSpec): string => spec.pip?.bin ?? spec.system?.bin ?? spec.id;

export function systemInstallHint(spec: ToolSpec, platform?: string, isNixOS?: boolean): string | undefined {
  if (!spec.system) return undefined;
  if (isNixOS) return spec.system.installHint.nixos;
  if (platform === 'darwin') return spec.system.installHint.darwin;
  if (platform === 'win32') return spec.system.installHint.win32;
  return spec.system.installHint.linux;
}

export const TOOL_CATALOG: ToolSpec[] = [
  {
    id: 'sherlock',
    name: 'Sherlock',
    tagline: 'Find a username across 400+ social networks',
    description:
      'Checks which websites have an account with the given username. Each hit becomes a candidate account linked to the target entity.',
    image: 'https://avatars.githubusercontent.com/u/48293496?s=60&v=4',
    category: 'Username',
    homepage: 'https://github.com/sherlock-project/sherlock',
    license: 'MIT',
    pip: { package: 'sherlock-project', bin: 'sherlock' },
    input: { kind: 'username', label: 'Username', placeholder: 'e.g. johndoe', entityTypes: ['account', 'person'] },
    durationHint: '1–3 min',
    timeoutSec: 600,
  },
  {
    id: 'maigret',
    name: 'Maigret',
    tagline: 'Username dossier from 3000+ sites with profile data',
    description:
      'Searches the top 500 sites for the username and extracts profile details (full name, location, links, IDs) where the site exposes them. Extracted fields are kept as attributes.',
    image: 'https://lh7-us.googleusercontent.com/sitesv-images-rt/APXyLQdbQX4-CQQgeiWo24lK8ZDLzeTN60AI_dKdbX9HFD7mzog3K4VsvLSRrtv4wi0h4oVVa6AgXTr3wdH6mjma-m_WcbY_hlXRH0IDtGK8mDCVwtt9T_Wn_Gs-ZCXUYlAtpLQsQORu8pe84gKKGfkUOE4NzplnHihPQohEvwwlZn7lwu2X0f4cNE57mJCjRUpylVr71pGG9dELILHKG8kSHqskKA',
    category: 'Username',
    homepage: 'https://github.com/soxoj/maigret',
    license: 'MIT',
    pip: { package: 'maigret', bin: 'maigret' },
    input: { kind: 'username', label: 'Username', placeholder: 'e.g. johndoe', entityTypes: ['account', 'person'] },
    durationHint: '2–5 min',
    timeoutSec: 900,
  },
  {
    id: 'social-analyzer',
    name: 'Social Analyzer',
    tagline: 'Find profiles and page metadata across 900+ social sites',
    description:
      'Scans the top 100 social platforms for a username and extracts OpenGraph / profile metadata (title, description, country, language, confidence score). Detected profiles become candidate accounts.',
    image: 'https://avatars.githubusercontent.com/u/67438358?s=60&v=4',
    category: 'Username',
    homepage: 'https://github.com/qeeqbox/social-analyzer',
    license: 'AGPL-3.0',
    pip: { package: 'social-analyzer', bin: 'social-analyzer' },
    input: { kind: 'username', label: 'Username', placeholder: 'e.g. johndoe', entityTypes: ['account', 'person'] },
    durationHint: '1–3 min',
    timeoutSec: 600,
  },
  {
    id: 'holehe',
    name: 'Holehe',
    tagline: 'Check which services an email is registered on',
    description:
      'Uses sign-up and login flows of 120+ services to tell whether an email address has an account there. Runs with password-recovery checks disabled, so the target is not notified.',
    image: 'https://holehe.org/logo.png',
    category: 'Email',
    homepage: 'https://github.com/megadose/holehe',
    license: 'GPL-3.0',
    pip: { package: 'holehe', bin: 'holehe' },
    input: { kind: 'email', label: 'Email address', placeholder: 'name@example.com', entityTypes: ['email'] },
    durationHint: '< 1 min',
    timeoutSec: 300,
  },
  {
    id: 'ignorant',
    name: 'Ignorant',
    tagline: 'Check which services a phone number is registered on',
    description:
      'Uses the sign-up flows of services such as Instagram, Amazon and Snapchat to tell whether a phone number has an account there. Enter the number with its country code, e.g. “+1 2025550123”. Does not message or notify the number.',
    image: 'https://avatars.githubusercontent.com/u/51822495?s=60&v=4',
    category: 'Phone',
    homepage: 'https://github.com/megadose/ignorant',
    license: 'GPL-3.0',
    pip: { package: 'ignorant', bin: 'ignorant' },
    input: { kind: 'phone', label: 'Phone (+code number)', placeholder: '+1 2025550123', entityTypes: ['phone'] },
    durationHint: '< 1 min',
    timeoutSec: 300,
  },
  {
    id: 'whoisit',
    name: 'whoisit (RDAP)',
    tagline: 'WHOIS / RDAP registration records for domains and IP addresses',
    description:
      'Queries official registry and RIR RDAP servers (the structured replacement for WHOIS) for a domain name or IPv4/IPv6 address. Extracts registrars, network allocations, name servers, registrant organizations, and abuse/admin contacts.',
    image: 'https://avatars.githubusercontent.com/u/1430835?s=60&v=4',
    category: 'Domain & IP',
    homepage: 'https://github.com/meeb/whoisit',
    license: 'BSD-3-Clause',
    pip: { package: 'whoisit', bin: 'whoisit' },
    input: {
      kind: 'domain_or_ip',
      label: 'Domain or IP address',
      placeholder: 'example.com or 93.184.216.34',
      entityTypes: ['domain', 'website', 'ip'],
    },
    durationHint: '< 15 sec',
    timeoutSec: 120,
  },
  {
    id: 'dnsrecon',
    name: 'DNSRecon',
    tagline: 'DNS records, name servers and mail hosts of a domain',
    description:
      'Standard DNS enumeration: A, AAAA, NS, MX, CNAME and SRV records. Hosts and IP addresses become entities linked to the domain; TXT and SOA records are kept in the import source. Queries the domain’s public DNS only.',
    image: 'https://avatars.githubusercontent.com/u/521246?s=60&v=4',
    category: 'Domain',
    homepage: 'https://github.com/darkoperator/dnsrecon',
    license: 'GPL-2.0',
    pip: { package: 'dnsrecon', bin: 'dnsrecon' },
    input: { kind: 'domain', label: 'Domain', placeholder: 'example.com', entityTypes: ['domain', 'website'] },
    durationHint: '< 1 min',
    timeoutSec: 300,
  },
  {
    id: 'dnstwist',
    name: 'dnstwist',
    tagline: 'Find look-alike and typosquatting domains',
    description:
      'Generates permutations of a domain (typos, homoglyphs, added or swapped characters) and reports the ones that are actually registered, with their DNS records. Useful for spotting phishing and brand impersonation. Each registered look-alike becomes a candidate domain entity.',
    image: 'https://avatars.githubusercontent.com/u/8627380?s=60&v=4',
    category: 'Domain',
    homepage: 'https://github.com/elceef/dnstwist',
    license: 'Apache-2.0',
    pip: { package: 'dnstwist', bin: 'dnstwist' },
    input: { kind: 'domain', label: 'Domain', placeholder: 'example.com', entityTypes: ['domain', 'website'] },
    durationHint: '1–3 min',
    timeoutSec: 600,
  },
  {
    id: 'waymore',
    name: 'waymore',
    tagline: 'Archived URLs and subdomains from Wayback Machine and URLScan',
    description:
      'Streams historical URLs archived for a domain from the Internet Archive Wayback Machine and URLScan without requiring API keys. Discovered subdomains and notable archived documents or endpoints become candidate entities.',
    image: 'https://avatars.githubusercontent.com/u/84544946?s=60&v=4',
    category: 'Domain',
    homepage: 'https://github.com/xnl-h4ck3r/waymore',
    license: 'MIT',
    pip: { package: 'waymore', bin: 'waymore' },
    input: { kind: 'domain', label: 'Domain', placeholder: 'example.com', entityTypes: ['domain', 'website'] },
    durationHint: '< 1 min',
    timeoutSec: 300,
  },
  {
    id: 'exiftool',
    name: 'ExifTool',
    tagline: 'Extract EXIF, GPS, XMP and document metadata from local files',
    description:
      'Reads embedded metadata from local images, PDFs, Office files and media using the system ExifTool binary — completely offline, with no network requests. GPS coordinates become a candidate location, and author/creator/contact fields become candidate entities.',
    image: 'https://exiftool.org/favicon.ico',
    category: 'File',
    homepage: 'https://exiftool.org',
    license: 'GPL-1.0 / Artistic',
    system: {
      bin: 'exiftool',
      installHint: {
        darwin: 'brew install exiftool',
        win32: 'winget install OliverBetz.ExifTool',
        linux: 'sudo apt install libimage-exiftool-perl',
        nixos: 'nix profile install nixpkgs#exiftool',
      },
    },
    input: {
      kind: 'file',
      label: 'Local file path',
      placeholder: '/path/to/photo.jpg or document.pdf',
      entityTypes: ['document'],
    },
    durationHint: '< 5 sec',
    timeoutSec: 60,
  },
];

export function getToolSpec(id: unknown): ToolSpec | undefined {
  return TOOL_CATALOG.find((t) => t.id === id);
}

const USERNAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/;
const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const PHONE_RE = /^\+(\d{1,3})\s+(\d[\d\s-]{3,14}\d)$/;
const EMAIL_RE = /^[A-Za-z0-9._%+][A-Za-z0-9._%+-]{0,63}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;

function parseValidIp(raw: string): string | null {
  const s = raw.replace(/^\[|\]$/g, '').trim();
  if (!s || s.startsWith('-')) return null;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (v4) {
    const octets = v4.slice(1).map(Number);
    return octets.every((n) => n >= 0 && n <= 255) ? octets.join('.') : null;
  }
  // Standard IPv6 (2–39 hex/colon chars, at least two colons, no triple colons, valid hex groups)
  if (/^[0-9a-fA-F:]{2,39}$/.test(s) && s.includes(':') && !s.includes(':::')) {
    const parts = s.split('::');
    if (parts.length > 2) return null;
    const left = parts[0] ? parts[0].split(':') : [];
    const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
    const okGroup = (g: string) => /^[0-9a-fA-F]{1,4}$/.test(g);
    if (!left.every(okGroup) || !right.every(okGroup)) return null;
    if (parts.length === 1 && left.length === 8) return s.toLowerCase();
    if (parts.length === 2 && left.length + right.length < 8) return s.toLowerCase();
  }
  return null;
}

function extractDomainHost(v: string): string {
  return v
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
    .toLowerCase();
}

/**
 * Normalises and validates a tool input. Values can never start with "-",
 * so they cannot be mistaken for command-line flags.
 */
export function normaliseToolInput(kind: ToolInputKind, raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = (raw || '').trim();
  if (kind === 'file') {
    let p = trimmed.replace(/^(["'])(.*)\1$/, '$2').trim();
    if (/^file:\/\//i.test(p)) {
      try {
        const u = new URL(p);
        p = decodeURIComponent(u.pathname);
        if (/^\/[A-Za-z]:[\\/]/.test(p)) p = p.slice(1);
      } catch {
        return { ok: false, error: 'Invalid file URL.' };
      }
    }
    if (!p || p.startsWith('-') || /[\0\r\n]/.test(p) || p.length > 1024) {
      return { ok: false, error: 'Choose or enter a valid absolute file path.' };
    }
    const isAbsPosix = p.startsWith('/');
    const isAbsWin = /^[A-Za-z]:[\\/]/.test(p);
    if (!isAbsPosix && !isAbsWin) {
      return { ok: false, error: 'Enter an absolute file path (for example /Users/name/photo.jpg).' };
    }
    return { ok: true, value: p };
  }

  const v = trimmed.replace(/^@/, '');
  if (kind === 'domain') {
    const host = extractDomainHost(v);
    return DOMAIN_RE.test(host) ? { ok: true, value: host } : { ok: false, error: 'Enter a domain name such as example.com.' };
  }
  if (kind === 'domain_or_ip') {
    const directIp = parseValidIp(v);
    if (directIp) return { ok: true, value: directIp };
    const host = extractDomainHost(v);
    const urlIp = parseValidIp(host);
    if (urlIp) return { ok: true, value: urlIp };
    if (DOMAIN_RE.test(host)) return { ok: true, value: host };
    return { ok: false, error: 'Enter a domain name (example.com) or IP address (93.184.216.34).' };
  }
  if (kind === 'phone') {
    const m = PHONE_RE.exec(v);
    return m
      ? { ok: true, value: `+${m[1]} ${m[2].replace(/\D/g, '')}` }
      : { ok: false, error: 'Enter the country code, a space, then the number — e.g. +1 2025550123.' };
  }
  if (kind === 'username') {
    return USERNAME_RE.test(v)
      ? { ok: true, value: v }
      : { ok: false, error: 'Usernames may contain letters, digits, ".", "_" and "-" (max 64).' };
  }
  return EMAIL_RE.test(v) ? { ok: true, value: v.toLowerCase() } : { ok: false, error: 'Enter a valid email address.' };
}

/** Exact argv (after the executable) for a validated input. */
export function buildToolArgs(spec: ToolSpec, value: string): string[] {
  switch (spec.id) {
    case 'sherlock':
      return ['--print-found', '--no-color', '--timeout', '15', value];
    case 'maigret':
      return ['--no-color', '--no-progressbar', '--timeout', '20', '--top-sites', '500', value];
    case 'social-analyzer':
      return ['--metadata', '--top', '100', '--output', 'json', '--username', value];
    case 'holehe':
      return ['--only-used', '--no-color', '--no-clear', '-NP', '-T', '10', value];
    case 'ignorant': {
      const [cc, number] = value.split(' '); // "+1 2025550123" (already validated)
      return ['--only-used', '--no-color', '--no-clear', '-T', '10', cc, number];
    }
    case 'whoisit':
      return ['-p', '--no-cache', '--color', 'never', value];
    case 'dnsrecon':
      return ['--lifetime', '5', '-d', value];
    case 'dnstwist':
      return ['--registered', '--format', 'json', '--threads', '20', value];
    case 'waymore':
      return ['-mode', 'U', '--stream', '--providers', 'wayback,urlscan', '-lr', '3', '-t', '20', '-i', value];
    case 'exiftool':
      return ['-j', '-n', value];
  }
}

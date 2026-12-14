/** Bookmarks offered when Quick Access is empty: common OSINT sites and two free JSON APIs. */
import type { QuickSource } from '@/types';

export const OSINT_STARTER_PACK: Array<Omit<QuickSource, 'id' | 'created_at'>> = [
  {
    title: 'IP-API Geolocation (API)',
    url: 'http://ip-api.com/json/8.8.8.8',
    source_type: 'api',
    method: 'GET',
    description: 'Free IP geolocation and network lookup JSON API',
  },
  {
    title: 'Crt.sh Certificates (API)',
    url: 'https://crt.sh/?q=example.com&output=json',
    source_type: 'api',
    method: 'GET',
    description: 'Certificate transparency log search API',
  },
  {
    title: 'VirusTotal',
    url: 'https://www.virustotal.com',
    source_type: 'tool',
    description: 'Analyse suspicious files, domains, IPs and URLs',
  },
  {
    title: 'OSINT Framework',
    url: 'https://osintframework.com',
    source_type: 'tool',
    description: 'Directory of OSINT tools and resources',
  },
  {
    title: 'Wayback Machine',
    url: 'https://archive.org/web/',
    source_type: 'archive',
    description: 'Explore web pages saved over time',
  },
  {
    title: 'Shodan',
    url: 'https://www.shodan.io',
    source_type: 'database',
    description: 'Search engine for connected devices',
  },
  {
    title: 'WHOIS Lookup',
    url: 'https://who.is',
    source_type: 'webpage',
    description: 'Domain and IP WHOIS lookup',
  },
];

/** Attribute names offered in the editor and the inspector, and how values are read. */

export interface AttributePreset {
  key: string;
  label: string;
  placeholder: string;
  category: string;
}

export const ATTRIBUTE_PRESETS: AttributePreset[] = [
  { key: 'phone', label: 'Phone Number', placeholder: '+1 (555) 000-0000', category: 'Contact' },
  { key: 'email', label: 'Email Address', placeholder: 'subject@domain.com', category: 'Contact' },
  { key: 'address', label: 'Physical Address', placeholder: '123 Main St, City, Country', category: 'Location' },
  { key: 'location', label: 'City / Region', placeholder: 'London, United Kingdom', category: 'Location' },
  { key: 'coordinates', label: 'GPS Coordinates', placeholder: '51.5074° N, 0.1278° W', category: 'Location' },
  { key: 'website', label: 'Website URL', placeholder: 'https://example.com', category: 'Online' },
  { key: 'telegram', label: 'Telegram Handle', placeholder: '@username or channel', category: 'Social' },
  { key: 'twitter', label: 'Twitter / X', placeholder: '@handle', category: 'Social' },
  { key: 'ip', label: 'IP Address', placeholder: '192.168.1.1', category: 'Network' },
  { key: 'asn', label: 'Autonomous System', placeholder: 'AS12345', category: 'Network' },
  { key: 'passport', label: 'Passport / ID', placeholder: 'AB1234567', category: 'Identity' },
  { key: 'tax_id', label: 'Tax / Company Reg', placeholder: 'REG-98765432', category: 'Identity' },
  { key: 'date_of_birth', label: 'Date of Birth', placeholder: 'YYYY-MM-DD', category: 'Identity' },
  { key: 'employer', label: 'Employer / Organization', placeholder: 'Acme Corp', category: 'Work' },
  { key: 'job_title', label: 'Role / Job Title', placeholder: 'Lead Engineer / Director', category: 'Work' },
  { key: 'crypto_wallet', label: 'Crypto Wallet', placeholder: '0x... or bc1...', category: 'Finance' },
  { key: 'iban', label: 'IBAN / Bank Account', placeholder: 'GB29 XXXXX...', category: 'Finance' },
];

/** Pictures are shown as the entity's photo, not as text. */
const PHOTO_KEYS = ['photo', 'image', 'avatar'];
export const isPhotoKey = (key: string) => PHOTO_KEYS.includes(key);

/** Lists and objects (e.g. linked API sources) are kept by the app and not edited as text. */
export const isEditableValue = (value: unknown) => value === null || typeof value !== 'object';

/** Typed text back to a value: a number stays a number when it still reads as one. */
export function parseAttributeValue(text: string, previous: unknown): string | number | boolean {
  const trimmed = text.trim();
  if (typeof previous === 'number' && trimmed !== '' && Number.isFinite(Number(trimmed))) return Number(trimmed);
  if (typeof previous === 'boolean' && (trimmed === 'true' || trimmed === 'false')) return trimmed === 'true';
  return trimmed;
}

/** Whether the value can be looked up on the map. */
export const isLocationKey = (key: string) => /address|location|city|country|coord|geo/i.test(key);

/** Attributes edited as text, with saved numbers and yes/no values kept as such. */
export const keepValueTypes = (edited: Record<string, unknown>, saved: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(edited).map(([k, v]) => [k, typeof v === 'string' && ['number', 'boolean'].includes(typeof saved[k]) ? parseAttributeValue(v, saved[k]) : v]),
  );

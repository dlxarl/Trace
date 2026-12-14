import { describe, expect, it } from 'vitest';
import { mergeDraft } from '@/services/mergeDraft';
import { keepValueTypes, parseAttributeValue } from '@/features/entities/attributes';

describe('merging an unsaved draft with a newer saved record', () => {
  const base = { id: 'e1', name: 'Ann', tags: ['a'], attributes: { phone: '1', city: 'Kyiv', old: 'x' } as Record<string, unknown> };

  it('keeps edits from both sides', () => {
    const draft = { ...base, name: 'Anna', attributes: { ...base.attributes, phone: '2' } };
    const incoming = { ...base, tags: ['a', 'b'], attributes: { ...base.attributes, city: 'Lviv', email: 'a@b.c' } };
    expect(mergeDraft(base, draft, incoming)).toEqual({
      id: 'e1',
      name: 'Anna',
      tags: ['a', 'b'],
      attributes: { phone: '2', city: 'Lviv', old: 'x', email: 'a@b.c' },
    });
  });

  it('respects removals on either side', () => {
    const { old: _o, ...withoutOld } = base.attributes;
    const { city: _c, ...withoutCity } = base.attributes;
    expect(mergeDraft(base, { ...base, attributes: withoutOld }, { ...base, attributes: withoutCity }).attributes).toEqual({ phone: '1' });
  });

  it('prefers the draft when both changed the same field', () => {
    expect(mergeDraft(base, { ...base, name: 'Mine' }, { ...base, name: 'Theirs' }).name).toBe('Mine');
  });

  it('keeps a field the draft turned back while its own save was running', () => {
    const saved = { ...base, name: 'Ann B' };
    expect(mergeDraft(saved, { ...saved, name: 'Ann' }, saved).name).toBe('Ann');
  });
});

describe('attribute values', () => {
  it('keeps numbers and yes/no values typed', () => {
    expect(parseAttributeValue(' 42 ', 7)).toBe(42);
    expect(parseAttributeValue('n/a', 7)).toBe('n/a');
    expect(parseAttributeValue('0042', '0041')).toBe('0042');
    expect(parseAttributeValue('false', true)).toBe(false);
  });

  it('leaves text as it was typed and converts only saved numbers', () => {
    expect(keepValueTypes({ age: '43', phone: ' 1 ', sources: ['s1'] }, { age: 42, phone: '1', sources: ['s1'] })).toEqual({ age: 43, phone: ' 1 ', sources: ['s1'] });
  });
});

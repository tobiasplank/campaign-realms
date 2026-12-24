/** The registry of content kinds (fix plan 20261223_audit_2a_fixplan.md, S10) */
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_CONTENT_KINDS } from '../../../types/database.types';
import { QUEST_CONTENT } from '../../quests/kinds';
import { KIND_LISTS, missingKinds } from './allKinds';
import { LIBRARY_CONTENT } from '../kinds';
import { ENTRY_KINDS } from '../payload';
import { kindsOf, parseContentPayload, strict } from '../registry';

describe('registry of content kinds', () => {
  it('has a parser for every kind', () => {
    expect(missingKinds()).toEqual([]);
  });

  it('lets one module enter a kind, and only kinds the database knows', () => {
    const entered = KIND_LISTS.flatMap(({ list }) => Object.keys(list));
    expect([...entered].sort()).toEqual([...CAMPAIGN_CONTENT_KINDS].sort());
  });

  it('loads rules entries, notes and the manifest for the library', () => {
    expect(kindsOf(LIBRARY_CONTENT).sort()).toEqual([...ENTRY_KINDS, 'note', 'ruleset'].sort());
  });
});

describe('parseContentPayload', () => {
  const kinds = { quest_settings: strict((value) => (value.fine === true ? { fine: true } : null)) };

  it('returns kind and payload', () => {
    expect(parseContentPayload(kinds, 'quest_settings', { v: 1, fine: true })).toEqual({ ok: true, value: { kind: 'quest_settings', payload: { fine: true } } });
  });

  it('refuses other versions and values that are no object', () => {
    for (const value of [{ v: 2, fine: true }, { fine: true }, null, 'text', [1]]) expect(parseContentPayload(kinds, 'quest_settings', value)).toEqual({ ok: false, problems: ['v: unsupported'] });
  });

  it('names the kind when its parser gives no reason', () => {
    expect(parseContentPayload(kinds, 'quest_settings', { v: 1 })).toEqual({ ok: false, problems: ['quest_settings'] });
  });

  it('refuses a kind the list does not enter', () => {
    expect(parseContentPayload(QUEST_CONTENT, 'shop', { v: 1 }).ok).toBe(false);
  });
});

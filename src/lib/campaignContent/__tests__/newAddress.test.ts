import { describe, expect, it } from 'vitest';
import type { CharacterOptionRule } from '../payload';
import { startingUnlock, startsHidden, withChoices, withHidden } from '../newAddress';

const NEW = 'https://realm.test/campaigns/abc/content/new?kind=item&return=%2Fcampaigns%2Fabc%2Finventory%3Fview%3Dtexts';
const searchOf = (address: string) => new URL(address, 'https://realm.test').search;

describe('the address of new content', () => {
  it('keeps that only DM roles see it when the page loads again or another step opens', () => {
    const address = withHidden(NEW, true);
    expect(startsHidden(searchOf(address))).toBe(true);
    const step = new URL(address, 'https://realm.test');
    step.searchParams.set('step', 'review');
    expect(startsHidden(step.search)).toBe(true);
    expect(step.searchParams.get('return')).toBe('/campaigns/abc/inventory?view=texts');
  });

  it('says nothing once the entry is for the party', () => {
    expect(startsHidden(searchOf(NEW))).toBe(false);
    expect(startsHidden(searchOf(withHidden(new URL(withHidden(NEW, true), NEW).href, false)))).toBe(false);
  });

  it('never turns an unknown word into one for the party', () => {
    for (const search of ['?visibility=', '?visibility=GM', '?visibility=x', '?visibility=party&visibility=gm']) expect(startsHidden(search)).toBe(true);
    expect(startsHidden('?visibility=party')).toBe(false);
  });

  const ALL: CharacterOptionRule = { scope: 'all' };
  const CHOSEN: CharacterOptionRule = { scope: { parties: ['party-id'], characters: ['character-id'] } };
  const again = (rule: CharacterOptionRule | null, hidden = false) => startingUnlock(searchOf(withChoices(NEW, hidden, rule)), ALL);

  it('keeps the kind of the unlock, a selection comes back empty', () => {
    expect(again(ALL)).toEqual(ALL);
    expect(again(null)).toBeNull();
    expect(again({ ...ALL, requiresApproval: true })).toEqual({ ...ALL, requiresApproval: true });
    expect(again(CHOSEN)).toEqual({ scope: { parties: [], characters: [] } });
    expect(again({ ...CHOSEN, requiresApproval: true }, true)).toEqual({ scope: { parties: [], characters: [] }, requiresApproval: true });
  });

  it('never names the chosen parties and characters', () => {
    const address = withChoices(NEW, false, CHOSEN);
    expect(address).not.toMatch(/party-id|character-id/);
    expect(new URL(address, NEW).searchParams.get('return')).toBe('/campaigns/abc/inventory?view=texts');
  });

  it('starts as usual without a word, and closed for hidden entries and unknown words', () => {
    expect(startingUnlock(searchOf(NEW), ALL)).toEqual(ALL);
    expect(startingUnlock(searchOf(withHidden(NEW, true)), ALL)).toBeNull();
    for (const search of ['?unlock=', '?unlock=ALL', '?unlock=x', '?unlock=all&unlock=selected']) expect(startingUnlock(search, ALL)).toBeNull();
    expect(withChoices(new URL(withChoices(NEW, false, ALL), NEW).href, false, undefined)).not.toContain('unlock');
  });
});

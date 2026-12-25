import { describe, expect, it } from 'vitest';
import { startsHidden, withHidden } from '../newAddress';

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
});

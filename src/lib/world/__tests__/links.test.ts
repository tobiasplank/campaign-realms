/** Links to what players can't read: the row's parser and where a link belongs (links.ts) */
import { describe, expect, it } from 'vitest';
import { fitsWithoutRow, linksRowId, parseWorldLinks, parseWorldSecretRow, isPersonSecret, splitLinks, type NodeLinks, type VisibilityOf } from '../links';
import { parseWorldSecret } from '../secret';
import { isUuid } from '../../validate';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [NODE, PARTY, GM, SOME, GONE] = [1, 2, 3, 4, 5].map(id);
const readers: VisibilityOf = (target) => ({ [PARTY]: 'party', [GM]: 'gm', [SOME]: 'selected' } as const)[target];

describe('row of hidden links', () => {
  it('reads one or both links', () => {
    expect(parseWorldLinks({ v: 1, worldId: NODE, parentId: GM })).toEqual({ v: 1, worldId: NODE, parentId: GM });
    expect(parseWorldLinks({ v: 1, worldId: NODE, parentId: GM, wikiId: SOME })).toEqual({ v: 1, worldId: NODE, parentId: GM, wikiId: SOME });
    // Emptied, never deleted
    expect(parseWorldLinks({ v: 1, worldId: NODE })).toEqual({ v: 1, worldId: NODE });
  });

  it('has the same id for an entry every time, and another for every entry, campaign and DM key', async () => {
    const [key, other] = [1, 2].map((seed) => new Uint8Array(32).fill(seed));
    const own = await linksRowId('c', NODE, key);
    expect(isUuid(own)).toBe(true);
    expect(await linksRowId('C', NODE.toUpperCase(), key)).toBe(own);
    for (const different of [linksRowId('c', GM, key), linksRowId('d', NODE, key), linksRowId('c', NODE, other)]) expect(await different).not.toBe(own);
  });

  it('keeps the ids it made before the calculation was shared (rowId.ts), so two releases never write two rows', async () => {
    const [campaign, entry] = ['01900000-0000-7000-8000-00000000000c', '01900000-0000-7000-8000-000000000001'];
    expect(await linksRowId(campaign, entry, new Uint8Array(32).fill(1))).toBe('7aaff226-b133-85bd-9d89-cee7e8811d9a');
  });

  it('refuses anything else', () => {
    for (const value of [null, { v: 2, worldId: NODE, parentId: GM }, { v: 1, parentId: GM }, { v: 1, worldId: NODE, parentId: null }, { v: 1, worldId: NODE, parentId: 'x' }, { v: 1, worldId: NODE, parentId: GM, title: 'x' }]) {
      expect(parseWorldLinks(value), JSON.stringify(value)).toBeNull();
    }
  });

  it('is never mistaken for the links of a person, nor by a release that knows only those', () => {
    const links = { v: 1, worldId: NODE, parentId: GM };
    const person = { v: 1, worldId: NODE, npcId: null, statBlock: null };
    expect(parseWorldSecret(links)).toBeNull();
    expect(parseWorldLinks(person)).toBeNull();
    expect([links, person].map((value) => isPersonSecret(parseWorldSecretRow(value)!))).toEqual([false, true]);
  });
});

describe('where a link belongs', () => {
  it('hides links to what only DM roles read, each for itself', () => {
    expect(splitLinks('party', { parentId: GM, wikiId: PARTY }, null, readers)).toEqual({ open: { parentId: null, wikiId: PARTY }, hidden: { parentId: GM, wikiId: null } });
    expect(splitLinks('party', { parentId: PARTY, wikiId: GM }, null, readers)).toEqual({ open: { parentId: PARTY, wikiId: null }, hidden: { parentId: null, wikiId: GM } });
  });

  it('keeps every link in entries for DM roles and links to articles for some players', () => {
    expect(splitLinks('gm', { parentId: GM, wikiId: GONE }, null, readers).open).toEqual({ parentId: GM, wikiId: GONE });
    expect(splitLinks('party', { parentId: null, wikiId: SOME }, null, readers).open.wikiId).toBe(SOME);
  });

  it('leaves a target nobody finds where it is, and hides it in a new link', () => {
    const links = { parentId: GONE, wikiId: null };
    expect(splitLinks('party', links, links, readers).open.parentId).toBe(GONE);
    expect(splitLinks('party', links, { parentId: null, wikiId: null }, readers).hidden.parentId).toBe(GONE);
    expect(splitLinks('party', links, null, readers).hidden.parentId).toBe(GONE);
  });
});

describe('saves that may not touch the row', () => {
  const none = { parentId: null, wikiId: null };
  const fits = (links: NodeLinks, previous: { stored: NodeLinks; links?: NodeLinks } | null) => fitsWithoutRow(splitLinks('party', links, previous?.stored ?? null, readers), previous);

  it('fit while nothing hidden changes', () => {
    expect(fits({ parentId: PARTY, wikiId: null }, null)).toBe(true);
    expect(fits({ parentId: GM, wikiId: null }, { stored: none, links: { parentId: GM, wikiId: null } })).toBe(true);
    expect(fits({ parentId: GM, wikiId: PARTY }, { stored: none, links: { parentId: GM, wikiId: null } })).toBe(true);
    // Left over from an interrupted save, the entry wins
    expect(fits({ parentId: PARTY, wikiId: null }, { stored: { parentId: PARTY, wikiId: null }, links: { parentId: GM, wikiId: null } })).toBe(true);
  });

  it('do not fit when a link has to be hidden, taken away or brought back', () => {
    expect(fits({ parentId: GM, wikiId: null }, null)).toBe(false);
    expect(fits({ parentId: GM, wikiId: null }, { stored: { parentId: GM, wikiId: null } })).toBe(false);
    expect(fits({ parentId: GM, wikiId: GM }, { stored: none, links: { parentId: GM, wikiId: null } })).toBe(false);
    expect(fits(none, { stored: none, links: { parentId: GM, wikiId: null } })).toBe(false);
    expect(fits({ parentId: PARTY, wikiId: null }, { stored: none, links: { parentId: PARTY, wikiId: null } })).toBe(false);
  });
});

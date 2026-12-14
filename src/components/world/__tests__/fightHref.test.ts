/** "Into the fight" links carry only the reference, never the person's name (audit WP-03, F-A2-1) */
import { describe, expect, it } from 'vitest';
import { fightHref } from '../PersonLinks';

const NPC = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const HREF = '/campaigns/abc/encounters';

describe('fightHref', () => {
  it('links to the stat block by reference only', () => {
    const href = fightHref(HREF, { npcId: NPC, statBlock: { source: 'srd', ref: 'bandit-captain' } });
    expect(href).not.toBeNull();
    const url = new URL(href ?? '', 'http://localhost');
    expect(url.pathname).toBe(HREF);
    expect([...url.searchParams.keys()]).toEqual(['fight']);
    expect(url.searchParams.get('fight')).toBe('srd:bandit-captain');
  });

  it('falls back to the NPC sheet and carries only its id', () => {
    const url = new URL(fightHref(HREF, { npcId: NPC, statBlock: null }) ?? '', 'http://localhost');
    expect([...url.searchParams.keys()]).toEqual(['fight']);
    expect(url.searchParams.get('fight')).toContain(NPC);
  });

  it('gives no link without a target or without anything linked', () => {
    expect(fightHref(null, { npcId: NPC, statBlock: null })).toBeNull();
    expect(fightHref(HREF, { npcId: null, statBlock: null })).toBeNull();
    expect(fightHref(HREF, null)).toBeNull();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { sheetRulesMark } from '../approvalMode';
import { knownWaiting, tellWaiting } from '../attention';

const rules = sheetRulesMark({ maxStartingLevel: 1 }, null);
const sheet = (characterId: string, at = '2026-12-30T10:00:00Z') => ({ characterId, publicId: characterId, at });

describe('sheets that wait, remembered for the tab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('knows the number as long as the same sheets stand there unchanged', () => {
    const kept = new Map<string, string>();
    const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
    const told: unknown[] = [];
    vi.stubGlobal('window', { dispatchEvent: (event: CustomEvent) => told.push(event.detail) });
    const list = [sheet('a'), sheet('b')];
    expect(knownWaiting('c', rules, [], store)).toBe(0);
    expect(knownWaiting('c', rules, list, store)).toBeNull();
    tellWaiting('c', { rules, attention: { partyRequests: [{ partyId: 'p', characterId: 'a', createdAt: '' }], itemRequests: [], proposals: [], unapproved: list } }, 1, store);
    expect(told).toEqual([{ area: 'characters', open: 2 }]);
    expect(knownWaiting('c', rules, [...list].reverse(), store)).toBe(1);
    expect(knownWaiting('c', rules, [sheet('a'), sheet('b', '2026-12-30T11:00:00Z')], store)).toBeNull();
    // Other rules or every change waiting: found out again
    expect(knownWaiting('c', sheetRulesMark({ maxStartingLevel: 3 }, null), list, store)).toBeNull();
    expect(knownWaiting('c', sheetRulesMark({ maxStartingLevel: 1 }, { approval: 'always' }), list, store)).toBeNull();
    expect(knownWaiting('d', rules, list, store)).toBeNull();
  });
});

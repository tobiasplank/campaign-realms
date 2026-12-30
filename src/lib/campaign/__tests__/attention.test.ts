import { afterEach, describe, expect, it, vi } from 'vitest';
import { knownWaiting, tellWaiting } from '../attention';

const sheet = (characterId: string, at = '2026-12-30T10:00:00Z') => ({ characterId, publicId: characterId, at });

describe('sheets that wait, remembered for the tab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('knows the number as long as the same sheets stand there unchanged', () => {
    const kept = new Map<string, string>();
    const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
    const told: unknown[] = [];
    vi.stubGlobal('window', { dispatchEvent: (event: CustomEvent) => told.push(event.detail) });
    const list = [sheet('a'), sheet('b')];
    expect(knownWaiting('c', [], store)).toBe(0);
    expect(knownWaiting('c', list, store)).toBeNull();
    tellWaiting('c', { partyRequests: [{ partyId: 'p', characterId: 'a', createdAt: '' }], itemRequests: [], proposals: [], unapproved: list }, 1, store);
    expect(told).toEqual([{ area: 'characters', open: 2 }]);
    expect(knownWaiting('c', [...list].reverse(), store)).toBe(1);
    expect(knownWaiting('c', [sheet('a'), sheet('b', '2026-12-30T11:00:00Z')], store)).toBeNull();
    expect(knownWaiting('d', list, store)).toBeNull();
  });
});

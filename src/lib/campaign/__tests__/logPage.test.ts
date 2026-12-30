import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';
import { DEFAULT_LOG_FILTER, loadLogPage } from '../logs';

afterEach(() => vi.unstubAllGlobals());

const entry = (id: string, event: string) => ({ id, actorId: null, subjectUserId: null, characterId: null, contentId: null, encounterId: null, category: 'inventory', severity: 'info', event, createdAt: '2026-12-30T00:00:00Z', keyVersion: null, iv: null, ciphertext: null });

describe('a page of the log', () => {
  it('leaves out events it does not know, and the next page starts after them', async () => {
    const body = { success: true, entries: [entry('a', 'inventory.used'), entry('b', 'inventory.of_a_later_release'), entry('c', 'inventory.used')], people: {}, hasMore: true, notifyLevel: 'error' };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
    const page = await loadLogPage('00000000-0000-7000-8000-000000000001', {} as Identity, DEFAULT_LOG_FILTER, 20);
    expect(page.entries.map(({ id }) => id)).toEqual(['a', 'c']);
    expect(page.next).toBe(23);
  });
});

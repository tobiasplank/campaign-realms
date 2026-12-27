/** What a DM role reads about false copies, and when it counts as read */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import type { CheckedCopies } from '../../../lib/encounters/copyCheck';

const [FIRST, LAST] = ['01a2425b-785b-7000-8000-0000000000c1', '01a2425b-785b-7000-8000-0000000000c9'];
const known = vi.hoisted(() => ({ found: null as CheckedCopies | null, asked: [] as (string | null)[], titles: new Map<string, string>(), toasts: [] as { text: string; press: () => void }[] }));
vi.mock('../../../lib/encounters/copyCheck', () => ({ checkCopies: async (_campaign: string, _keys: unknown, _identity: unknown, after: string | null) => (known.asked.push(after), known.found) }));
vi.mock('../../../lib/encounters/titles', () => ({ loadEncounterTitles: async () => known.titles }));
vi.mock('../../../lib/ui/toast', () => ({ showLastingToast: (text: string, action: { run: () => void }) => void known.toasts.push({ text, press: action.run }) }));

const compare = async () => (await import('../copyNotice')).compareCopies('c', {} as Pick<CampaignKeys, 'keys'>, { userId: 'dm' } as Identity);

beforeEach(() => {
  vi.resetModules();
  const storage = () => {
    const stored = new Map<string, string>();
    return { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) };
  };
  vi.stubGlobal('window', { localStorage: storage(), sessionStorage: storage() });
  Object.assign(known, { asked: [], titles: new Map([['bridge', 'The bridge']]), toasts: [] });
});
afterEach(() => vi.unstubAllGlobals());

it('says nothing and goes on from there when all copies are true', async () => {
  known.found = { place: LAST, seen: LAST, differing: [] };
  await compare();
  await compare();
  expect([known.toasts, known.asked]).toEqual([[], [null, LAST]]);
});

it('says each case once with what is known about it, and remembers it only once all are read', async () => {
  known.found = { place: FIRST, seen: LAST, differing: [{ encounterId: 'bridge', author: 'Ann', copyId: FIRST, full: false }, { encounterId: 'other', author: null, copyId: LAST, full: false }] };
  await compare();
  await compare();
  expect(known.toasts.map((item) => item.text)).toEqual(['New members see only part of the fight “The bridge”. The device of Ann stored something else for them than what really happened. Nothing changes for anyone else.']);
  known.toasts[0].press();
  expect(known.toasts[1].text).toBe('New members see only part of a fight. What is stored for them is not what really happened. Nothing changes for anyone else.');
  await compare();
  known.toasts[1].press();
  await compare();
  expect([known.toasts.length, known.asked]).toEqual([2, [null, FIRST, FIRST, LAST]]);
});

it('comes back with the next page when nobody pressed the button', async () => {
  known.found = { place: null, seen: LAST, differing: [{ encounterId: 'other', author: 'Ann', copyId: FIRST, full: false }] };
  await compare();
  vi.resetModules();
  await compare();
  expect(known.toasts).toHaveLength(2);
});

it('says that storage is missing, once per visit, and again when the copy could be put right', async () => {
  const item = { encounterId: 'bridge', author: 'Ann', copyId: LAST, full: true };
  known.found = { place: FIRST, seen: FIRST, differing: [item] };
  await compare();
  expect(known.toasts[0].text).toBe('New members see the fight “The bridge” wrongly. The device of Ann stored something else for them than what really happened. The campaign has too little storage left to correct it.');
  known.toasts[0].press();
  vi.resetModules();
  await compare();
  expect([known.toasts.length, known.asked]).toEqual([1, [null, FIRST]]);
  known.found = { place: FIRST, seen: LAST, differing: [{ ...item, full: false }] };
  await compare();
  expect(known.toasts).toHaveLength(2);
});

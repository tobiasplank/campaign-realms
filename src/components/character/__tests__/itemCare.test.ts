/**
 * Automatic wear with the real hook: a hit wears the armor once, on the
 * device it was entered on, not again where it is only taken over.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { en } from '../../../i18n/en';
import { defaultCurrencyBook } from '../../../lib/campaign/currency';
import { defaultConditionSettings } from '../../../lib/items/conditions';
import { emptyPlayState, wearKey, type CharacterPlayState } from '../../../lib/play/state';
import type { Taken } from '../../play/usePlayState';

const page = await vi.hoisted(async () => (await import('../../play/__tests__/fakeReact')).fakePage());
vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
import { useItemCare, type ItemCareInput } from '../useItemCare';

afterEach(() => {
  page.reset();
  vi.unstubAllGlobals();
});

const [armor, shield] = ['srd:item:chain-mail', 'srd:item:shield'];
let state: CharacterPlayState;
let taken: { current: Taken };
const update: ItemCareInput['update'] = (next) => void (state = typeof next === 'function' ? next(state) : next);
/** Draws the sheet; the hook sees what it stores only with the next drawing */
const show = (next: CharacterPlayState, armorClass: object, channel: string | null = null, changed: Partial<ItemCareInput> = {}) => {
  state = next;
  const input = {
    sheet: { armorClass, equipment: { items: [], coins: {} }, spellcastingClasses: [], spellGroups: [] },
    content: { get: () => ({ data: { armor: { training: 'heavy' } } }) },
    ledger: { conditions: { ...defaultConditionSettings(), mode: 'standard', wear: 'automatic' }, changes: [], book: defaultCurrencyBook() },
    roller: null,
    dictionary: en,
    itemName: () => '',
    countsWear: true,
    stopped: false,
  } as unknown as Omit<ItemCareInput, 'state' | 'update' | 'taken'>;
  page.render(() => void useItemCare({ ...input, state: next, update, taken, channel, ...changed }));
};
const wear = (ref: string) => state.wear?.[wearKey(ref, 'good')] ?? 0;
beforeEach(() => {
  taken = { current: { state: null, at: 0 } };
  show(emptyPlayState(), { armor, shield });
});

it('counts a hit only where it was entered', () => {
  show({ ...state, damage: 5 }, { armor });
  const once = wear(armor);
  expect(once).toBeGreaterThan(0);
  taken.current = { state: { ...state, damage: 9 }, at: 1 };
  show(taken.current.state!, { armor });
  expect(wear(armor)).toBe(once);
  show({ ...state, damage: 12 }, { armor });
  expect(wear(armor)).toBe(once * 2);
});

it('wears armor and shield with the same hit', () => {
  show({ ...state, damage: 5 }, { armor, shield });
  expect(wear(armor)).toBeGreaterThan(0);
  expect(wear(shield)).toBe(wear(armor));
});

it('leaves a hit to the first window of the sheet, and goes on once that one closes', async () => {
  let turn: (() => void) | null = null;
  const request = vi.fn((_name: string, _options: object, start: () => unknown) => new Promise((resolve) => (turn = () => resolve(start()))));
  vi.stubGlobal('navigator', { locks: { request } });
  page.reset();
  show(emptyPlayState(), { armor }, 'character:bram');
  expect(request.mock.calls[0][0]).toBe('realm-wear:character:bram');
  show({ ...state, damage: 5 }, { armor }, 'character:bram');
  expect(wear(armor)).toBe(0);
  turn!();
  show({ ...state, damage: 8 }, { armor }, 'character:bram');
  const once = wear(armor);
  expect(once).toBeGreaterThan(0);
  // What it did not count before stays with the other window
  show({ ...state }, { armor }, 'character:bram');
  expect(wear(armor)).toBe(once);
});

it.each<[string, Partial<ItemCareInput>]>([
  ['stores nothing any more', { stopped: true }],
  ['has no inventory', { ledger: null }],
])('leaves the count to the next window while this one %s', async (_why, unable) => {
  const holding = new Set<unknown>();
  const request = vi.fn(async (_name: string, _options: object, start: () => Promise<void>) => {
    const done = start();
    holding.add(done);
    await done;
    holding.delete(done);
  });
  vi.stubGlobal('navigator', { locks: { request } });
  page.reset();
  show(emptyPlayState(), { armor }, 'character:bram', unable);
  expect(request).not.toHaveBeenCalled();
  show(state, { armor }, 'character:bram');
  expect(holding.size).toBe(1);
  show(state, { armor }, 'character:bram', unable);
  await vi.waitFor(() => expect(holding.size).toBe(0));
  // What reaches it now counts elsewhere
  show({ ...state, damage: 5 }, { armor }, 'character:bram', unable);
  expect(wear(armor)).toBe(0);
  show(state, { armor }, 'character:bram');
  show({ ...state, damage: 8 }, { armor }, 'character:bram');
  expect(wear(armor)).toBeGreaterThan(0);
});

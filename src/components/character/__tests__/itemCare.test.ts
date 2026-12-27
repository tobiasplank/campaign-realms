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

afterEach(() => page.reset());

const [armor, shield] = ['srd:item:chain-mail', 'srd:item:shield'];
let state: CharacterPlayState;
let taken: { current: Taken };
const update: ItemCareInput['update'] = (next) => void (state = typeof next === 'function' ? next(state) : next);
/** Draws the sheet; the hook sees what it stores only with the next drawing */
const show = (next: CharacterPlayState, armorClass: object) => {
  state = next;
  const input = {
    sheet: { armorClass, equipment: { items: [], coins: {} }, spellcastingClasses: [], spellGroups: [] },
    content: { get: () => ({ data: { armor: { training: 'heavy' } } }) },
    ledger: { conditions: { ...defaultConditionSettings(), mode: 'standard', wear: 'automatic' }, changes: [], book: defaultCurrencyBook() },
    roller: null,
    dictionary: en,
    itemName: () => '',
    countsWear: true,
  } as unknown as Omit<ItemCareInput, 'state' | 'update' | 'taken'>;
  page.render(() => void useItemCare({ ...input, state: next, update, taken }));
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

/**
 * Automatic wear with the real hook: a hit wears the armor once, on the
 * device it was entered on, not again where it is only taken over.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { en } from '../../../i18n/en';
import { defaultCurrencyBook } from '../../../lib/campaign/currency';
import { defaultConditionSettings } from '../../../lib/items/conditions';
import { emptyPlayState, wearKey, type CharacterPlayState } from '../../../lib/play/state';
import type { Taken } from '../../play/usePlayState';

const page = await vi.hoisted(async () => (await import('../../play/__tests__/fakeReact')).fakePage());
vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
import { useItemCare, type ItemCareInput } from '../useItemCare';

afterEach(() => page.reset());

it('counts a hit only where it was entered', () => {
  const armor = 'srd:item:chain-mail';
  const item = { data: { armor: { training: 'heavy' } } };
  const input = {
    sheet: { armorClass: { armor }, equipment: { items: [], coins: {} }, spellcastingClasses: [], spellGroups: [] },
    content: { get: () => item },
    ledger: { conditions: { ...defaultConditionSettings(), mode: 'standard', wear: 'automatic' }, changes: [], book: defaultCurrencyBook() },
    roller: null,
    dictionary: en,
    itemName: () => 'Chain Mail',
    countsWear: true,
  } as unknown as Omit<ItemCareInput, 'state' | 'update' | 'taken'>;
  let state = emptyPlayState();
  const taken: { current: Taken } = { current: { state: null, at: 0 } };
  const update: ItemCareInput['update'] = (next) => void (state = typeof next === 'function' ? next(state) : next);
  const show = (next: CharacterPlayState) => {
    state = next;
    page.render(() => void useItemCare({ ...input, state, update, taken }));
  };
  const worn = () => state.wear?.[wearKey(armor, 'good')] ?? 0;
  show(state);
  show({ ...state, damage: 5 });
  const once = worn();
  expect(once).toBeGreaterThan(0);

  taken.current = { state: { ...state, damage: 9 }, at: 1 };
  show(taken.current.state!);
  expect(worn()).toBe(once);
  show({ ...state, damage: 12 });
  expect(worn()).toBe(once * 2);
});

import { describe, expect, it } from 'vitest';
import { reducePlayState } from '../detach';
import { emptyPlayState, type CharacterPlayState } from '../state';

const CAMP = 'campaign:0190a000-0000-7000-8000-000000000001@2';

describe('reducePlayState', () => {
  it('removes campaign references and the encounter marker, keeps SRD content', () => {
    const state: CharacterPlayState = {
      ...emptyPlayState(),
      spentUses: { rages: 1, [`item:${CAMP}`]: 2 },
      encounter: { id: '0190a000-0000-7000-8000-000000000009', seq: 4 },
      restWindow: { rest: 'long', before: { prepared: [CAMP] } },
      restChoices: { prepared: ['srd:spell:bless', CAMP], mastery: [CAMP] },
      restBase: { prepared: { picks: [CAMP, 'srd:spell:aid'], sheet: 4 }, mastery: { picks: ['srd:item:mace'] } },
      favoriteSpells: [CAMP, 'srd:spell:bless'],
      wear: { 'srd:item:longsword|good': 3, [`${CAMP}|good`]: 1 },
      repairs: { [`tools:${CAMP}|worn`]: 'long' },
      equipped: { mainHand: { ref: 'srd:item:longsword' }, chest: { ref: CAMP } },
      packs: { 'srd:item:backpack#1': { items: [{ ref: CAMP, quantity: 1 }, { ref: 'srd:item:rope', quantity: 1 }] }, [`${CAMP}#1`]: { items: [] } },
      liquids: { [CAMP]: 2 },
      stowedFuel: { 'srd:item:lantern': 4, [CAMP]: 1 },
    };
    const next = reducePlayState(state);
    expect(next.spentUses).toEqual({ rages: 1 });
    expect(next.encounter).toBeUndefined();
    expect(next).not.toHaveProperty('restWindow');
    expect(next.restChoices).toEqual({ prepared: ['srd:spell:bless'] });
    expect(next.restBase).toEqual({ prepared: { picks: ['srd:spell:aid'], sheet: 4 } });
    expect(next.favoriteSpells).toEqual(['srd:spell:bless']);
    expect(next.wear).toEqual({ 'srd:item:longsword|good': 3 });
    expect(next.repairs).toBeUndefined();
    expect(next.equipped).toEqual({ mainHand: { ref: 'srd:item:longsword' } });
    expect(next.packs).toEqual({ 'srd:item:backpack#1': { items: [{ ref: 'srd:item:rope', quantity: 1 }] } });
    expect(next.liquids).toBeUndefined();
    expect(next.stowedFuel).toEqual({ 'srd:item:lantern': 4 });
  });

  it('leaves a state without campaign references unchanged', () => {
    const state: CharacterPlayState = { ...emptyPlayState(), damage: 3, equipped: {} };
    expect(reducePlayState(state)).toEqual(state);
  });
});

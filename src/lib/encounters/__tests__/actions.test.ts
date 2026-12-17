import { describe, expect, it } from 'vitest';
import monsters from '../../../data/srd/5.2.1/monsters.json';
import { castingCost, creatureSave, multiattackOf, savesOf, sheetSpellActions, spellAction, statBlockActions } from '../actions';
import { createRulesContent } from '../../rules/srd521/content';
import { loadSrdSources, makeBuild, ref } from '../../rules/srd521/__tests__/fixtures';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { itemSpellGrants } from '../../play/spellbook';

type Monster = { slug: string; data: Record<string, unknown> };
const all = monsters as unknown as Monster[];
const bySlug = (slug: string) => all.find((item) => item.slug === slug)!.data;

describe('stat block actions', () => {
  it('reads save actions with damage, half on success and conditions', () => {
    const chimera = statBlockActions(bySlug('chimera'), 'en');
    expect(chimera.find((item) => item.name.startsWith('Fire Breath'))).toMatchObject({ damage: '7d8', save: { ability: 'dex', dc: 15, half: true } });
    expect(creatureSave('*Wisdom Saving Throw:* DC 11, one creature. *Failure:* The target has the Frightened condition until the end of the next turn.')).toMatchObject({ damage: null, condition: 'frightened', save: { ability: 'wis', dc: 11, half: false } });
    // An attack with a rider stays an attack
    expect(creatureSave('*Melee Attack Roll:* +5, reach 5 ft. *Hit:* 12 (2d8 + 3) Piercing damage. *Constitution Saving Throw:* DC 12.')).toBeNull();
  });

  it('reads Multiattack in order', () => {
    const options = statBlockActions(bySlug('ettercap'), 'en');
    expect(multiattackOf(bySlug('ettercap'), options, 'en')).toEqual(['Bite', 'Claw']);
    const gargoyle = bySlug('gargoyle');
    expect(multiattackOf(gargoyle, statBlockActions(gargoyle, 'en'), 'en')).toEqual(['Claw', 'Claw']);
    const vampire = bySlug('vampire-spawn');
    expect(multiattackOf(vampire, statBlockActions(vampire, 'en'), 'en')).toEqual(['Claw', 'Claw', 'Bite']);
  });

  it('reads every SRD monster without failing; most Multiattacks resolve', () => {
    let multi = 0;
    let resolved = 0;
    for (const monster of all) {
      const options = statBlockActions(monster.data, 'en');
      for (const option of options) expect(option.save ? option.save.dc : option.toHit).toBeTypeOf('number');
      const sections = monster.data.sections as { actions?: { entries?: { name: { en?: string } }[] } } | undefined;
      if (sections?.actions?.entries?.some((entry) => entry.name.en?.startsWith('Multiattack'))) {
        multi++;
        if (multiattackOf(monster.data, options, 'en').length > 1) resolved++;
      }
      expect(Object.keys(savesOf(monster.data))).toHaveLength(6);
    }
    expect(resolved / multi).toBeGreaterThan(0.85);
  });
});

describe('spell actions', () => {
  const stats = { key: 'wizard', kind: 'class' as const, ref: 'wizard', saveDc: 14, attackBonus: 6, modifier: 4 };
  it('turns save, attack and healing spells into actions', () => {
    const fireball = spellAction('Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.\n\n**Using a Higher-Level Spell Slot.** The damage increases by 1d6 for each spell slot level above 3.', 3, 4, 5, stats, 2, 'Fireball', false);
    expect(fireball).toMatchObject({ damage: '9d6', save: { ability: 'dex', dc: 14, half: true } });
    const cure = spellAction('A creature you touch regains a number of Hit Points equal to 2d8 plus your spellcasting ability modifier.', 1, 1, 5, stats, 2, 'Cure Wounds', false);
    expect(cure).toMatchObject({ effect: true, heal: '2d8+4' });
    const bless = spellAction('You bless up to three creatures within range.', 1, 1, 5, stats, 2, 'Bless', true);
    expect(bless).toMatchObject({ effect: true, damage: null, concentration: true });
  });
});

describe('action costs (G5)', () => {
  it('marks stat block bonus actions and reactions', () => {
    expect(statBlockActions(bySlug('bugbear-stalker'), 'en').find((item) => item.name === 'Quick Grapple')).toMatchObject({ cost: 'bonus' });
    expect(statBlockActions(bySlug('bugbear-stalker'), 'en').filter((item) => !item.cost).length).toBeGreaterThan(0);
  });

  it('reads the cost of a spell from its casting time', () => {
    expect(castingCost('Bonus Action')).toBe('bonus');
    expect(castingCost('Reaction, which you take when you are hit by an attack roll')).toBe('reaction');
    expect(castingCost('Action')).toBeUndefined();
    expect(castingCost('1 minute')).toBeUndefined();
    expect(castingCost(undefined)).toBeUndefined();
  });
});

describe('item spells in a fight (S2)', () => {
  const staff = {
    kind: 'item' as const,
    ref: 'campaign:01a25000-0000-7000-8000-000000000002@1',
    name: { en: 'Staff of Embers', de: 'Glutstab' },
    description: { en: '' },
    data: { cost: 100, weight: 4, use: { category: 'focus' as const, slots: ['mainHand' as const] }, charges: { max: 10, recharge: 'long' as const }, spells: [{ spell: 'fireball', charges: 3 }] },
  };
  const itemContent = createRulesContent([...loadSrdSources(), staff]);
  const fighter = deriveCharacterSheet(makeBuild({ level: 3, class: ref('class', 'fighter') }), itemContent);

  it('offers the spells of held items with their item names, and none without the item in hand', () => {
    const carried = [{ item: staff.ref, quantity: 1 }];
    const sheet = { ...fighter, carried };
    expect(sheetSpellActions(sheet, itemContent, 'de', itemSpellGrants(carried, {}, itemContent))).toEqual([]);
    const spells = sheetSpellActions(sheet, itemContent, 'de', itemSpellGrants(carried, { mainHand: { ref: staff.ref } }, itemContent));
    expect(spells.map((spell) => spell.entry.ref)).toEqual([ref('spell', 'fireball')]);
    expect(spells[0].itemNames.get(staff.ref)).toBe('Glutstab');
  });
});

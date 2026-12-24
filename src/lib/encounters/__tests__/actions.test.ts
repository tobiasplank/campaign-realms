import { describe, expect, it } from 'vitest';
import monsters from '../../../data/srd/5.2.1/monsters.json';
import { creatureSave, multiattackOf, savesOf, statBlockActions } from '../actions';
import { castingCost, longCastingTime, sheetSpellActions, spellAction, spellReach } from '../spellActions';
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

  it('reads the attacks of SRD 5.1 creatures', () => {
    expect(statBlockActions(bySlug('srd51-orc'), 'en')).toEqual([
      { name: 'Greataxe', toHit: 5, damage: '1d12+3', reach: 5 },
      { name: 'Javelin', toHit: 5, damage: '1d6+3', reach: 5, range: [30, 120] },
    ]);
    // Ranged weapon attack with a saving throw rider stays an attack
    expect(statBlockActions(bySlug('srd51-drow'), 'de')).toEqual([
      { name: 'Kurzschwert', toHit: 4, damage: '1d6+2', reach: 5 },
      { name: 'Handarmbrust', toHit: 4, damage: '1d6+2', ranged: true, range: [30, 120] },
    ]);
    // "or 11 (2d8 + 2) piercing damage while enlarged" is an alternative
    expect(statBlockActions(bySlug('srd51-duergar'), 'en').map((item) => item.damage)).toEqual(['1d8+2', '1d6+2']);
    expect(statBlockActions(bySlug('srd51-lizardfolk'), 'en')).toHaveLength(4);
    expect(bySlug('srd51-orc').edition).toBe('5.1');
  });

  it('reads the save actions of SRD 5.1 creatures', () => {
    const breath = statBlockActions(bySlug('srd51-half-red-dragon-veteran'), 'en').find((option) => option.name.startsWith('Fire Breath'));
    expect(breath).toEqual({ name: 'Fire Breath (Recharge 5–6)', toHit: 0, damage: '7d6', save: { ability: 'dex', dc: 15, half: true } });
    const roars = statBlockActions(bySlug('srd51-androsphinx'), 'en').filter((option) => option.name.endsWith('Roar'));
    expect(roars).toEqual([
      { name: 'First Roar', toHit: 0, damage: null, save: { ability: 'wis', dc: 18, half: false }, condition: 'frightened' },
      { name: 'Second Roar', toHit: 0, damage: null, save: { ability: 'wis', dc: 18, half: false }, condition: 'frightened' },
      { name: 'Third Roar', toHit: 0, damage: '8d10', save: { ability: 'con', dc: 18, half: true }, condition: 'prone' },
    ]);
    // Attacks with a save rider stay attacks; the shrieker's reaction is no action
    const [bite] = statBlockActions(bySlug('srd51-poisonous-snake'), 'en');
    expect(bite).toMatchObject({ name: 'Bite', toHit: 5 });
    expect(bite.save).toBeUndefined();
    // Its only entry is a reaction without a roll: an effect for the DM's reaction prompt
    expect(statBlockActions(bySlug('srd51-shrieker'), 'en')).toEqual([{ name: 'Shriek', toHit: 0, damage: null, effect: true, cost: 'reaction' }]);
    expect(creatureSave('The target must succeed on a DC 15 Wisdom saving throw or be magically charmed for 1 day.', true)).toEqual({
      toHit: 0,
      damage: null,
      save: { ability: 'wis', dc: 15, half: false },
      condition: 'charmed',
    });
    // The 5.2.1 reading ignores the 5.1 wording
    expect(creatureSave('The target must succeed on a DC 15 Wisdom saving throw or be charmed.')).toBeNull();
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
    expect(castingCost('Bonusaktion')).toBe('bonus');
    expect(castingCost('Reaktion, die du ausführst, wenn du getroffen wirst')).toBe('reaction');
    expect(castingCost('Aktion')).toBeUndefined();
  });

  it('reads how far a spell gets in both languages', () => {
    expect(spellReach('Touch')).toEqual({ reach: 5 });
    expect(spellReach('Berührung')).toEqual({ reach: 5 });
    expect(spellReach('60 feet')).toEqual({ range: [60, 60] });
    expect(spellReach('18 Meter')).toEqual({ range: [60, 60] });
    expect(spellReach('4,5 Meter')).toEqual({ range: [15, 15] });
    expect(spellReach('Self')).toEqual({});
    expect(spellReach('Selbst')).toEqual({});
    expect(spellReach('1,6 Kilometer')).toEqual({});
    expect(spellReach(undefined)).toEqual({});
  });
});

describe('casting times on the cards of a fight', () => {
  it('names only what takes longer than an action, in both languages', () => {
    expect(['1 minute', '10 minutes or Ritual', '8 Stunden', '1 Minute oder Ritual'].map(longCastingTime)).toEqual(['1 minute', '10 minutes', '8 Stunden', '1 Minute']);
    expect(['Action', 'Aktion oder Ritual', 'Bonus Action', 'Reaction, which you take when you are hit', 'Action (Overgrowth) or 8 hours (Enrichment)', ''].map(longCastingTime)).toEqual([null, null, null, null, null, null]);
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

  it('name the save DC of the item for the details (Wand of Fireballs)', () => {
    const wand = { ...staff, data: { ...staff.data, spellSaveDc: 15 } };
    const content = createRulesContent([...loadSrdSources(), wand]);
    const carried = [{ item: wand.ref, quantity: 1 }];
    const [spell] = sheetSpellActions({ ...fighter, carried }, content, 'de', itemSpellGrants(carried, { mainHand: { ref: wand.ref } }, content));
    expect(spell.at(3).save).toMatchObject({ ability: 'dex', dc: 15 });
    // The line of the item in the details is found by the key of its source
    expect(spell.stats.find((entry) => entry.key === spell.entry.sources[0].key)).toMatchObject({ kind: 'item', ref: wand.ref, saveDc: 15 });
  });

  it('carry their school, and their picture once they have one', () => {
    const image = { path: 'spell/fireball/01a2a8db-3345-7635-9c8a-c057f77b77e5.webp', width: 512, height: 512 };
    const pictured = createRulesContent([...loadSrdSources().map((source) => (source.kind === 'spell' && source.slug === 'fireball' ? { ...source, image } : source)), staff]);
    const carried = [{ item: staff.ref, quantity: 1 }];
    const spellOf = (content: typeof itemContent) => sheetSpellActions({ ...fighter, carried }, content, 'de', itemSpellGrants(carried, { mainHand: { ref: staff.ref } }, content))[0];
    expect(spellOf(pictured)).toMatchObject({ school: 'evocation', image });
    expect(spellOf(itemContent)).not.toHaveProperty('image');
  });
});

describe('stat block reactions without a roll (G5)', () => {
  it('offers Parry as a reaction effect besides the attacks', () => {
    const knight = statBlockActions(bySlug('knight'), 'en');
    expect(knight.find((item) => item.name === 'Parry')).toEqual({ name: 'Parry', toHit: 0, damage: null, effect: true, cost: 'reaction' });
    expect(knight.filter((item) => item.cost === undefined).map((item) => item.name)).toEqual(['Greatsword', 'Heavy Crossbow']);
  });
});

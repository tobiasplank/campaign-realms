import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices';
import { deriveCharacterSheet } from '../derive';
import { restSwapSlots, speciesCantripId, withRestChoices } from '../restChoices';
import { takenOptions } from '../sources';
import { allowsPicks, alwaysReady, byLevel, heldBeside, replacePick, spellSlotsOf, swapCount, swapPlaces, takeBack } from '../swapping';
import { makeBuild, ref, srd } from './fixtures';

const start = ['a', 'b', 'c'];
const place = (value: string, before: string | null = null, added = false) => ({ value, before, added });

describe('swapping picks one for one', () => {
  it('shows what replaced what, in the place of what went', () => {
    expect(swapPlaces(start, start)).toEqual(start.map((value) => place(value)));
    expect(swapPlaces(start, ['a', 'x', 'c'])).toEqual([place('a'), place('x', 'b'), place('c')]);
    // Chosen anew: still instead of the first one
    expect(swapPlaces(start, replacePick(['a', 'x', 'c'], 'x', 'y'))[1]).toEqual(place('y', 'b'));
    // The stored order says nothing more: every new one still stands for one that went
    expect(swapPlaces(start, ['c', 'a', 'x'])).toEqual([place('a'), place('x', 'b'), place('c')]);
  });

  it('knows a place that was free', () => {
    expect(swapPlaces(start, [...start, 'x'])).toEqual([...start.map((value) => place(value)), place('x', null, true)]);
    expect(swapPlaces([], ['x'])).toEqual([place('x', null, true)]);
  });

  it('counts swaps, never what fills a free place', () => {
    expect(swapCount(start, ['a', 'x', 'c', 'y'])).toBe(1);
    expect(allowsPicks(start, ['a', 'x', 'c', 'y'], 4, 1)).toBe(true);
    // A free place is no reason for a second swap
    expect(allowsPicks(start, ['x', 'y', 'c'], 4, 1)).toBe(false);
    expect(allowsPicks(start, ['x', 'y', 'c'], 3, null)).toBe(true);
    expect(allowsPicks(start, [...start, 'x'], 3, null)).toBe(false);
  });

  it('goes on when a pick that went comes back for another one', () => {
    // b by x, then c by b
    const picks = replacePick(replacePick(start, 'b', 'x'), 'c', 'b');
    expect(picks).toEqual(['a', 'x', 'b']);
    expect(swapPlaces(start, picks)).toEqual([place('a'), place('b'), place('x', 'c')]);
  });

  it('takes one change back and leaves the others', () => {
    const picks = ['x', 'b', 'y', 'z'];
    const places = swapPlaces(start, picks);
    expect(takeBack(picks, places[0])).toEqual(['a', 'b', 'y', 'z']);
    expect(takeBack(picks, places[3])).toEqual(['x', 'b', 'y']);
  });

  it('comes back to the start from any row of changes, never past the limit', () => {
    let seed = 11;
    const below = (count: number) => (seed = (seed * 48271) % 2147483647) % count;
    const options = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (let run = 0; run < 300; run += 1) {
      const limit = [null, 1, 2][below(3)];
      let picks = [...start];
      for (let step = 0; step < 8; step += 1) {
        const open = options.filter((value) => !picks.includes(value));
        const add = open[below(open.length)];
        const next = picks.length < 4 && below(3) === 0 ? [...picks, add] : replacePick(picks, picks[below(picks.length)], add);
        if (allowsPicks(start, next, 4, limit)) picks = next;
        const places = swapPlaces(start, picks);
        expect(places.map(({ value }) => value).sort()).toEqual([...picks].sort());
        if (limit !== null) expect(swapCount(start, picks)).toBeLessThanOrEqual(limit);
      }
      for (let left = 0; left < 9; left += 1) {
        const changed = swapPlaces(start, picks).find(({ before, added }) => before !== null || added);
        if (changed) picks = takeBack(picks, changed);
      }
      expect([...picks].sort()).toEqual(start);
    }
  });
});

describe('what the character has through something else', () => {
  const spells = (...slugs: string[]) => slugs.map((slug) => ref('spell', slug));
  const elf = speciesCantripId('elven-lineage');
  const wizard = makeBuild({
    level: 3,
    class: ref('class', 'wizard'),
    species: ref('species', 'elf'),
    choices: {
      'species.option.elven-lineage': ['high-elf'],
      'class.cantrips': spells('fire-bolt', 'light', 'mage-hand'),
      'class.spellbook': spells('shield', 'sleep', 'magic-missile', 'mage-armor', 'feather-fall', 'thunderwave'),
      'class.spells': spells('shield', 'sleep'),
    },
  });
  const held = (build: typeof wizard, slot: string, value: string) => {
    const resolved = resolveBuild(build, srd);
    const swaps = restSwapSlots(resolved, srd, 'long');
    return heldBeside(takenOptions(resolved, srd), swaps.find((swap) => swap.slot.id === slot)!.slot, ref('spell', value), swaps);
  };

  it('finds the same cantrip in the other slot, both ways', () => {
    expect(held(wizard, elf, 'fire-bolt')).toBe('beside');
    expect(held(wizard, 'class.cantrips', 'prestidigitation')).toBe('beside');
    expect(held(wizard, elf, 'ray-of-frost')).toBeNull();
    expect(held(wizard, 'class.cantrips', 'ray-of-frost')).toBeNull();
  });

  it('never stands in the way of the cantrip the species brings once it was replaced', () => {
    const swapped = withRestChoices(wizard, { [elf]: spells('ray-of-frost') }, srd);
    expect(held(swapped, elf, 'prestidigitation')).toBeNull();
    expect(held(swapped, 'class.cantrips', 'prestidigitation')).toBeNull();
    expect(held(swapped, 'class.cantrips', 'ray-of-frost')).toBe('beside');
  });

  it('finds spells of a feat, which are always prepared', () => {
    const cleric = makeBuild({
      level: 1,
      class: ref('class', 'cleric'),
      species: ref('species', 'human'),
      choices: {
        'class.spells': spells('bless'),
        'species.trait.versatile.feat': [ref('feat', 'magic-initiate')],
        'species.trait.versatile.feat.magic-initiate.variant': ['cleric'],
        'species.trait.versatile.feat.magic-initiate.cantrips': spells('light', 'guidance'),
        'species.trait.versatile.feat.magic-initiate.spell': spells('healing-word'),
      },
    });
    expect(held(cleric, 'class.spells', 'healing-word')).toMatchObject({ kind: 'slot' });
    expect(held(cleric, 'class.spells', 'bless')).toBeNull();
    expect(held(cleric, 'class.spells', 'command')).toBeNull();
  });
});

describe('spells by level', () => {
  it('shows the gap where a level has slots and no spell', () => {
    const [one, three] = [{ level: 1 }, { level: 3 }];
    expect(byLevel([three, one])).toEqual([{ level: 1, options: [one] }, { level: 3, options: [three] }]);
    expect(byLevel([three, one], [4, 3, 2])).toEqual([{ level: 1, options: [one] }, { level: 2, options: [] }, { level: 3, options: [three] }]);
    expect(byLevel([], [2, 0])).toEqual([{ level: 1, options: [] }]);
    // Nothing may be chosen above: no gap, but what stands there anyway stays
    expect(byLevel([one], [4, 3, 2], 2)).toEqual([{ level: 1, options: [one] }, { level: 2, options: [] }]);
    expect(byLevel([three, one], [4, 3, 2], 1)).toEqual([{ level: 1, options: [one] }, { level: 3, options: [three] }]);
  });

  it('knows the slots of the rules, shared ones and those of a Warlock', () => {
    const slots = (build: ReturnType<typeof makeBuild>) => spellSlotsOf(deriveCharacterSheet(build, srd).spellcastingClasses);
    expect(slots(makeBuild({ level: 5, class: ref('class', 'wizard') }))).toMatchObject({ pact: null });
    expect(slots(makeBuild({ level: 5, class: ref('class', 'wizard') })).shared.slice(0, 3)).toEqual([4, 3, 2]);
    expect(slots(makeBuild({ level: 5, class: ref('class', 'warlock') }))).toEqual({ shared: [], pact: { count: 2, level: 3 }, joint: false, highest: { 'class.spells': 3 } });
    expect(slots(makeBuild({ level: 5, class: ref('class', 'fighter') }))).toEqual({ shared: [], pact: null, joint: false, highest: {} });
  });

  it('knows what is ready without choosing it: through the subclass and through a feat', () => {
    const spell = (slug: string) => ref('spell', slug);
    const ready = alwaysReady(
      deriveCharacterSheet(
        makeBuild({
          level: 3,
          class: ref('class', 'cleric'),
          species: ref('species', 'human'),
          choices: { 'class.subclass': [ref('subclass', 'life-domain')], 'class.spells': [spell('guiding-bolt')], 'species.trait.versatile.feat': [ref('feat', 'magic-initiate')], 'species.trait.versatile.feat.magic-initiate.variant': ['wizard'], 'species.trait.versatile.feat.magic-initiate.spell': [spell('shield')] },
        }),
        srd,
      ),
    );
    expect([...ready]).toEqual(expect.arrayContaining([spell('bless'), spell('aid'), spell('shield')]));
    expect(ready.has(spell('guiding-bolt'))).toBe(false);
  });

  it('says when several classes share the slots', () => {
    const joint = (first: string, second: string) => spellSlotsOf(deriveCharacterSheet(makeBuild({ level: 6, class: ref('class', first), multiclass: [{ class: ref('class', second), level: 3 }] }), srd).spellcastingClasses).joint;
    expect(joint('cleric', 'wizard')).toBe(true);
    // Spells of a Warlock can be cast with them too, next to the Pact Magic slots
    expect(joint('cleric', 'warlock')).toBe(true);
    expect(joint('cleric', 'fighter')).toBe(false);
    expect(joint('warlock', 'fighter')).toBe(false);
  });

  it('knows that shared slots can go higher than the spells of each class', () => {
    const slots = spellSlotsOf(deriveCharacterSheet(makeBuild({ level: 7, class: ref('class', 'cleric'), multiclass: [{ class: ref('class', 'wizard'), level: 2 }] }), srd).spellcastingClasses);
    expect(slots.shared.filter((count) => count > 0)).toEqual([4, 3, 3, 1]);
    expect(slots.highest).toEqual({ 'class.spells': 3, 'mc.wizard.spells': 1 });
  });
});

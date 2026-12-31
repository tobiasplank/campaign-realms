import { describe, expect, it } from 'vitest';
import { appliedSwaps, netSwaps, withoutSwaps, type LevelUpPlan } from '../../../../lib/rules/srd521/advancement';
import { resolveBuild } from '../../../../lib/rules/srd521/choices';
import { fighterBuild, ref, srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import type { CharacterBuild } from '../../../../lib/rules/srd521/types';
import { levelsOf, sharedSwap, swapSlotsOf, withPicks, withSwap } from '../plan';

const spell = (slug: string) => ref('spell', slug);
const cleric = ref('class', 'cleric');
const FEAT = 'species.trait.versatile.feat.magic-initiate';

/** A cleric whose species feat is Magic Initiate: own cantrips, and two cantrips and a spell that share one replacement per level */
const base: CharacterBuild = {
  ...fighterBuild(),
  class: cleric,
  level: 1,
  choices: {
    'class.cantrips': ['light', 'guidance', 'sacred-flame'].map(spell),
    'species.trait.versatile.feat': [ref('feat', 'magic-initiate')],
    [`${FEAT}.variant`]: ['wizard'],
    [`${FEAT}.ability`]: ['int'],
    [`${FEAT}.cantrips`]: ['fire-bolt', 'mage-hand'].map(spell),
    [`${FEAT}.spell`]: [spell('shield')],
  },
};
const start = (count: number): LevelUpPlan => ({ classes: Array.from({ length: count }, () => cleric), hitPoints: Array.from({ length: count }, () => 'fixed' as const), choices: {} });
const slotsAt = (plan: LevelUpPlan, level: number) => swapSlotsOf(levelsOf(base, { count: plan.classes.length, plan }, srd)[level], plan);
const picksOf = (plan: LevelUpPlan) => levelsOf(base, { count: plan.classes.length, plan }, srd).at(-1)!.after.choices;
/** The picks of a slot as the wizard stores them, read from the ones it shows */
const before = (plan: LevelUpPlan, slot: string) => withoutSwaps(appliedSwaps(base, plan, plan.classes.length, srd), slot, picksOf(plan)[slot]);

describe('replacing picks in the level-up step', () => {
  const cantrip = { remove: spell('fire-bolt'), add: spell('ray-of-frost') };

  it('keeps the replacement of one choice when another one keeps everything', () => {
    const slots = slotsAt(start(1), 0);
    expect(slots.map(({ slot }) => slot.id)).toEqual(expect.arrayContaining(['class.cantrips', `${FEAT}.cantrips`, `${FEAT}.spell`]));
    const swapped = withSwap(start(1), slots, 0, `${FEAT}.cantrips`, cantrip);
    for (const { slot } of slots.filter((entry) => entry.slot.id !== `${FEAT}.cantrips`)) expect(withSwap(swapped, slots, 0, slot.id, null)).toEqual(swapped);
    expect(picksOf(swapped)[`${FEAT}.cantrips`]).toEqual([spell('ray-of-frost'), spell('mage-hand')]);
    expect(withSwap(swapped, slots, 0, `${FEAT}.cantrips`, null).swaps).toEqual([]);
  });

  it('never trades the one replacement of a group away, and says who has it', () => {
    const slots = slotsAt(start(1), 0);
    const swapped = withSwap(start(1), slots, 0, `${FEAT}.cantrips`, cantrip);
    expect(withSwap(swapped, slots, 0, `${FEAT}.spell`, { remove: spell('shield'), add: spell('magic-missile') })).toBe(swapped);
    expect(sharedSwap(swapped, slots, 0, `${FEAT}.spell`)).toMatchObject({ slot: `${FEAT}.cantrips`, ...cantrip });
    expect(sharedSwap(swapped, slots, 0, `${FEAT}.cantrips`)).toBeNull();
    // The class's own cantrips have a replacement of their own
    expect(sharedSwap(swapped, slots, 0, 'class.cantrips')).toBeNull();
    const both = withSwap(swapped, slots, 0, 'class.cantrips', { remove: spell('light'), add: spell('mending') });
    expect(both.swaps).toHaveLength(2);
    expect(picksOf(both)['class.cantrips']).toContain(spell('mending'));
  });

  it('lets a later level go on from what an earlier one changed', () => {
    const slots = slotsAt(start(2), 0);
    const own = (plan: LevelUpPlan, level: number, remove: string, add: string) => withSwap(plan, slots, level, 'class.cantrips', { remove: spell(remove), add: spell(add) });
    const chain = own(own(start(2), 0, 'light', 'mending'), 1, 'mending', 'thaumaturgy');
    expect(picksOf(own(chain, 0, 'light', 'resistance'))['class.cantrips']).toEqual(['thaumaturgy', 'guidance', 'sacred-flame'].map(spell));
    expect(picksOf(withSwap(chain, slots, 0, 'class.cantrips', null))['class.cantrips']).toEqual(['thaumaturgy', 'guidance', 'sacred-flame'].map(spell));
    // A new pick on the way there
    expect(picksOf(own(own(chain, 0, 'light', 'toll-the-dead'), 0, 'light', 'resistance'))['class.cantrips']).toEqual(['thaumaturgy', 'guidance', 'sacred-flame'].map(spell));
  });

  it('finds the picks from before the replacements, in whatever order the levels were changed', () => {
    const slot = `${FEAT}.cantrips`;
    const own = (plan: LevelUpPlan, level: number, remove: string, add: string) => withSwap(plan, slotsAt(plan, level), level, slot, { remove: spell(remove), add: spell(add) });
    const chain = own(own(start(2), 0, 'fire-bolt', 'ray-of-frost'), 1, 'ray-of-frost', 'mending');
    // The earlier level is changed last and stands last in the list
    const changed = own(chain, 0, 'fire-bolt', 'poison-spray');
    expect(picksOf(changed)[slot]).toEqual([spell('mending'), spell('mage-hand')]);
    expect(before(changed, slot)).toEqual(base.choices[slot]);
    // Something else was changed in between, which stores the picks; then every level keeps everything
    const touched = { ...changed, choices: { [slot]: before(changed, slot) } };
    const kept = withSwap(touched, slotsAt(touched, 0), 0, slot, null);
    expect(picksOf(kept)[slot]).toEqual([spell('mending'), spell('mage-hand')]);
    expect(picksOf(withSwap(kept, slotsAt(kept, 1), 1, slot, null))[slot]).toEqual(base.choices[slot]);
  });

  it('never loses the picks from before over many changes', () => {
    let seed = 7;
    const below = (count: number) => (seed = (seed * 48271) % 2147483647) % count;
    for (let run = 0; run < 6; run += 1) {
      let plan = start(3);
      for (let step = 0; step < 10; step += 1) {
        const level = below(3);
        const slots = slotsAt(plan, level);
        const { slot, picks } = slots[below(slots.length)];
        const free = (slot.options ?? []).filter((option) => !picks.includes(option));
        plan = withSwap(plan, slots, level, slot.id, below(4) === 0 ? null : { remove: picks[below(picks.length)], add: free[below(free.length)] });
        const net = netSwaps(appliedSwaps(base, plan, 3, srd), resolveBuild(levelsOf(base, { count: 3, plan }, srd)[2].after, srd));
        for (const { slot: { id } } of slots) {
          const why = JSON.stringify([id, plan.swaps]);
          expect(before(plan, id), why).toEqual(base.choices[id]);
          // The summary names what the character ends up with
          const named = base.choices[id].map((pick) => net.find((swap) => swap.slot === id && swap.remove === pick)?.add ?? pick);
          expect(named.sort(), why).toEqual([...picksOf(plan)[id]].sort());
        }
      }
      for (const level of [0, 1, 2]) for (const { slot } of slotsAt(plan, level)) plan = withSwap(plan, slotsAt(plan, level), level, slot.id, null);
      expect(picksOf(plan)).toEqual(picksOf(start(3)));
    }
  });

  it('counts what is chosen in the step before, also when it is what a replacement took away', () => {
    const slot = 'class.cantrips';
    const cantrips = base.choices[slot];
    // Level 4 brings a cleric's fourth cantrip
    const plan = withSwap(start(3), slotsAt(start(3), 0), 0, slot, { remove: spell('light'), add: spell('mending') });
    const swapped = withSwap(plan, slotsAt(plan, 1), 1, slot, { remove: spell('guidance'), add: spell('resistance') });
    const choose = (value: LevelUpPlan, shown: string[]) => withPicks(base, { count: 3, plan: value }, slot, shown, srd);
    const fourth = choose(swapped, [...picksOf(swapped)[slot], spell('thaumaturgy')]);
    expect(picksOf(fourth)[slot]).toEqual(['mending', 'resistance', 'sacred-flame', 'thaumaturgy'].map(spell));
    expect(fourth.swaps).toEqual(swapped.swaps);
    expect(before(fourth, slot)).toEqual([...cantrips, spell('thaumaturgy')]);
    // The old cantrip comes back beside the new one: nothing was replaced any more
    const both = choose(swapped, [...picksOf(swapped)[slot], spell('light')]);
    expect(picksOf(both)[slot]).toEqual(['mending', 'resistance', 'sacred-flame', 'light'].map(spell));
    expect(both.swaps).toEqual([{ level: 1, slot, remove: spell('guidance'), add: spell('resistance') }]);
    // Then the new one goes, and doesn't come back in place of the old one
    const back = choose(both, ['resistance', 'sacred-flame', 'light'].map(spell));
    expect([...picksOf(back)[slot]].sort()).toEqual(['light', 'resistance', 'sacred-flame'].map(spell).sort());
    // In one go
    const once = choose(swapped, ['light', 'resistance', 'sacred-flame'].map(spell));
    expect([...picksOf(once)[slot]].sort()).toEqual(['light', 'resistance', 'sacred-flame'].map(spell).sort());
  });
});

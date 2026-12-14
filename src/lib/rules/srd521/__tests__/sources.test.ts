import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices.ts';
import { blockingSource, takenOptions } from '../sources.ts';
import { validateCharacterBuild } from '../validate.ts';
import { makeBuild, ref, srd } from './fixtures.ts';

describe('takenOptions', () => {
  // Criminal grants Sleight of Hand and Stealth; Skilled picks from skills and tools.
  const build = makeBuild({
    class: ref('class', 'fighter'),
    background: ref('background', 'criminal'),
    species: ref('species', 'human'),
    choices: {
      'species.trait.versatile.feat': [ref('feat', 'skilled')],
      'species.trait.versatile.feat.skilled.proficiencies': ['arcana', ref('item', 'lute'), 'history'],
    },
  });
  const resolved = resolveBuild(build, srd);
  const taken = takenOptions(resolved, srd);
  const skilled = resolved.slots.find((slot) => slot.id === 'species.trait.versatile.feat.skilled.proficiencies')!;

  it('names the background as the source of a fixed skill', () => {
    expect(taken.get('stealth')).toEqual([{ kind: 'grant', ref: ref('background', 'criminal') }]);
    expect(blockingSource(taken, skilled, 'stealth')).toEqual({ kind: 'grant', ref: ref('background', 'criminal') });
  });

  it('does not block picks of the slot itself', () => {
    expect(blockingSource(taken, skilled, 'arcana')).toBeNull();
  });

  it('blocks a pick made in another slot', () => {
    const classSkills = resolved.slots.find((slot) => slot.id === 'class.skills');
    expect(classSkills).toBeDefined();
    expect(blockingSource(taken, classSkills!, 'arcana')).toEqual({ kind: 'slot', slotId: skilled.id });
  });
});

describe('feats the character already has', () => {
  // Criminal grants Alert as its origin feat; Versatile (Human) picks another origin feat.
  const build = makeBuild({
    class: ref('class', 'fighter'),
    background: ref('background', 'criminal'),
    species: ref('species', 'human'),
    choices: { 'species.trait.versatile.feat': [ref('feat', 'alert')] },
  });
  const resolved = resolveBuild(build, srd);
  const versatile = resolved.slots.find((slot) => slot.id === 'species.trait.versatile.feat')!;

  it('greys out the background feat in another feat slot and names the background', () => {
    const taken = takenOptions(resolved, srd);
    expect(blockingSource(taken, versatile, ref('feat', 'alert'))).toEqual({ kind: 'grant', ref: ref('background', 'criminal') });
    expect(blockingSource(taken, versatile, ref('feat', 'skilled'))).toBeNull();
  });

  it('frees the feat again once the other source is gone', () => {
    const soldier = resolveBuild({ ...build, background: ref('background', 'soldier') }, srd);
    const slot = soldier.slots.find((candidate) => candidate.id === versatile.id)!;
    expect(blockingSource(takenOptions(soldier, srd), slot, ref('feat', 'alert'))).toBeNull();
  });

  it('never blocks a repeatable feat', () => {
    const skilled = resolveBuild({ ...build, choices: { 'species.trait.versatile.feat': [ref('feat', 'skilled')] } }, srd);
    expect(takenOptions(skilled, srd).has(ref('feat', 'skilled'))).toBe(false);
  });
});

describe('spell duplicates across slots', () => {
  it('reports the same cantrip from two slots', () => {
    // Thaumaturge adds a cleric cantrip slot next to the class cantrips.
    const build = makeBuild({
      class: ref('class', 'cleric'),
      choices: { 'class.feature.divine-order.order': ['thaumaturge'] },
    });
    const resolved = resolveBuild(build, srd);
    const cantripSlots = resolved.slots.filter((slot) => slot.kind === 'cantrip' && slot.options && slot.options.length > 0);
    expect(cantripSlots.length).toBeGreaterThanOrEqual(2);
    const shared = cantripSlots[0].options!.find((option) => cantripSlots[1].options!.includes(option));
    expect(shared).toBeDefined();
    const withDuplicate = makeBuild({ ...build, choices: { ...build.choices, [cantripSlots[0].id]: [shared!], [cantripSlots[1].id]: [shared!] } });
    const codes = validateCharacterBuild(withDuplicate, srd).map((issue) => issue.code);
    expect(codes).toContain('spell.already-known');
  });
});

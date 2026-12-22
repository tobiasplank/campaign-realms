/**
 * Where ability score increases at level 1 come from (plan
 * 20261222_plan_assistant_reading_and_book_content.md, D3 and 6b): the
 * background, a species with increases of its own, or scores typed in as
 * final values. The species and the feat are invented.
 */
import { describe, expect, it } from 'vitest';
import { resolvedAbilityScores, startingIncreases } from '../abilities.ts';
import { resolveBuild } from '../choices.ts';
import { createRulesContent } from '../content.ts';
import { parseCharacterBuild } from '../parse.ts';
import { validateCharacterBuild } from '../index.ts';
import { validateContentData, type Grant } from '../../../srd/schema.ts';
import type { CharacterBuild } from '../types.ts';
import { fighterBuild, loadSrdSources } from './fixtures.ts';

const text = { en: 'Invented' };

/** The SRD whose Human and Savage Attacker (the Soldier's feat) are replaced by an invented species and feat */
function contentWith(species: Grant[], feat: Grant[] = [], own = false) {
  return createRulesContent(
    loadSrdSources().map((source) => {
      if (source.kind === 'species' && source.slug === 'human')
        return {
          ...source,
          data: { creatureType: 'humanoid', sizes: ['medium'], height: text, speed: 30, traits: [{ key: 'born', level: 1, name: text, description: text, grants: species }], ...(own ? { ownAbilityIncreases: true } : {}) },
        };
      if (source.kind === 'feat' && source.slug === 'savage-attacker') return { ...source, data: { repeatable: false, benefits: [{ key: 'gift', level: 1, name: text, description: text, grants: feat }] } };
      return source;
    }),
  );
}

const typed = (build: CharacterBuild, final: boolean): CharacterBuild => ({ ...build, abilities: { method: 'manual', base: { ...build.abilities!.base }, ...(final ? { final: true } : {}) } });
const choice: Grant = { type: 'choice', key: 'rise', choose: 'ability-increase', count: 1, perAbility: 1, maximum: 20 };

describe('starting increases', () => {
  const build = fighterBuild();
  const base = build.abilities!.base;

  it('takes the background as before', () => {
    const resolved = resolveBuild(build, contentWith([]));
    expect(startingIncreases(resolved)).toBe('background');
    expect(resolvedAbilityScores(resolved).str).toBe(base.str + (build.backgroundBonus.str ?? 0));
  });

  it('replaces the background by the fixed bonus of a species', () => {
    const content = contentWith([{ type: 'ability-bonus', abilities: { cha: 2, int: 1 } }]);
    const bare = { ...build, backgroundBonus: {} };
    for (const candidate of [build, bare]) {
      const resolved = resolveBuild(candidate, content);
      expect(startingIncreases(resolved)).toBe('species');
      expect(resolvedAbilityScores(resolved)).toEqual({ ...base, cha: base.cha + 2, int: base.int + 1 });
    }
    expect(validateCharacterBuild(bare, content).some((issue) => issue.path === 'backgroundBonus')).toBe(false);
  });

  it('keeps the background beside a choice of the species unless the species says otherwise', () => {
    expect(startingIncreases(resolveBuild(build, contentWith([choice])))).toBe('background');
    expect(startingIncreases(resolveBuild(build, contentWith([choice], [], true)))).toBe('species');
  });

  it('adds the bonus of a feat to the background, never above its limit', () => {
    const resolved = resolveBuild(build, contentWith([], [{ type: 'ability-bonus', abilities: { cha: 10 }, maximum: 15 }]));
    expect(startingIncreases(resolved)).toBe('background');
    expect(resolvedAbilityScores(resolved).cha).toBe(Math.max(15, base.cha));
  });

  it('adds nothing of background and species to final scores and asks for neither', () => {
    const content = contentWith([{ type: 'ability-bonus', abilities: { cha: 2 } }, choice], [{ type: 'ability-bonus', abilities: { wis: 1 } }]);
    const final = { ...typed(build, true), backgroundBonus: {} };
    const resolved = resolveBuild(final, content);
    expect(startingIncreases(resolved)).toBe('final');
    expect(resolved.slots.some((slot) => slot.kind === 'ability-increase')).toBe(false);
    // Only the feat still counts
    expect(resolvedAbilityScores(resolved)).toEqual({ ...base, wis: base.wis + 1 });
    expect(validateCharacterBuild(final, content).some((issue) => issue.path === 'backgroundBonus')).toBe(false);
  });

  it('never lowers a typed score above the limit of a feat', () => {
    const content = contentWith([], [choice]);
    const slot = resolveBuild(build, content).slots.find((entry) => entry.kind === 'ability-increase')!;
    const final: CharacterBuild = { ...build, abilities: { method: 'manual', base: { ...base, str: 24 }, final: true }, choices: { ...build.choices, [slot.id]: ['str'] } };
    expect(resolvedAbilityScores(resolveBuild(final, content)).str).toBe(24);
  });
});

describe('parsers', () => {
  it('reads the final mark only on typed scores', () => {
    const build = fighterBuild();
    expect(parseCharacterBuild(typed(build, true))?.abilities?.final).toBe(true);
    expect(parseCharacterBuild({ ...build, abilities: { ...build.abilities, final: true } })).toBeNull();
    expect(parseCharacterBuild({ ...build, abilities: { method: 'manual', base: build.abilities!.base, final: false } })).toBeNull();
  });

  it.each([
    ['nothing raised', { type: 'ability-bonus', abilities: {} }],
    ['unknown ability', { type: 'ability-bonus', abilities: { luck: 1 } }],
    ['no points', { type: 'ability-bonus', abilities: { str: 0 } }],
    ['unknown key', { type: 'ability-bonus', abilities: { str: 1 }, extra: 1 }],
  ])('rejects a bonus with %s', (_, grant) => {
    expect(validateContentData('feat', { repeatable: false, benefits: [], grants: [grant] })).not.toEqual([]);
  });

  it('accepts campaign references in effects and empty descriptions only for campaign content', () => {
    const ref = (n: number) => `campaign:00000000-0000-7000-8000-00000000000${n}@1`;
    const grants = [
      { type: 'proficiency', languages: [ref(1)], tools: [ref(2)] },
      { type: 'cast-spells', spells: [{ level: 1, spell: ref(3) }] },
      { type: 'choice', key: 'a', choose: 'cantrip', count: 1, spellList: ref(4) },
      { type: 'choice', key: 'b', choose: 'language', count: 1, from: [ref(1), 'common'] },
    ];
    expect(validateContentData('feat', { repeatable: false, benefits: [], grants })).toEqual([]);
    const silent = { repeatable: false, benefits: [{ key: 'a', level: 1, name: text, description: { en: '' } }] };
    expect(validateContentData('feat', silent)).not.toEqual([]);
    expect(validateContentData('feat', silent, ['en'], { emptyDescriptions: true })).toEqual([]);
  });
});

/** Proficiencies a Dungeon Master adds to a build (plan 20261222_plan_assistant_gaps.md, step 2) */
import { describe, expect, it } from 'vitest';
import { weaponAttacks } from '../../../play/attacks';
import { deriveCharacterSheet } from '../derive';
import { diffBuilds } from '../diff';
import { parseCharacterBuild } from '../parse';
import { buildRefs, reduceReferences } from '../references';
import type { CharacterBuild } from '../types';
import { validateCharacterBuild } from '../validate';
import { fighterBuild, ref, srd } from './fixtures';

const sword = ref('item', 'longsword');
const wizard: CharacterBuild = { ...fighterBuild(), class: ref('class', 'wizard'), choices: {}, purchases: [{ item: sword, quantity: 1 }] };
const trained: CharacterBuild = { ...wizard, training: { weapons: [sword], tools: [ref('item', 'smiths-tools')], languages: [ref('language', 'draconic')] } };
const attack = (build: CharacterBuild) => weaponAttacks(deriveCharacterSheet(build, srd), srd).find((entry) => entry.ref === sword);

const NOTHING = { weapons: [], tools: [], languages: [], weaponCategories: [], armor: [], skills: [], expertise: [], saves: [] };

describe('added proficiencies', () => {
  it('count on the sheet and in the attack', () => {
    const before = attack(wizard);
    const after = attack(trained);
    expect(before?.proficient).toBe(false);
    expect(after?.proficient).toBe(true);
    expect((after?.attackBonus ?? 0) - (before?.attackBonus ?? 0)).toBe(2);
    const sheet = deriveCharacterSheet(trained, srd);
    expect(sheet.extraTraining).toEqual({ ...NOTHING, ...trained.training });
    expect(sheet.proficiencies.tools).toContain(ref('item', 'smiths-tools'));
    expect(sheet.proficiencies.languages).toContain(ref('language', 'draconic'));
    expect(deriveCharacterSheet(wizard, srd).extraTraining).toBeUndefined();
  });

  it('are stored strictly and stay optional', () => {
    expect(parseCharacterBuild(JSON.parse(JSON.stringify(trained)))).toEqual(trained);
    expect(parseCharacterBuild(wizard)).toEqual(wizard);
    for (const training of [{}, { weapons: [] }, { weapons: [sword, sword] }, { armor: [sword] }, { skills: ['whistling'] }, { saves: ['luck'] }, { tools: 'x' }, { languages: [sword] }]) expect(parseCharacterBuild({ ...trained, training })).toBeNull();
  });

  it('cover armor, weapon categories, skills, Expertise and saving throws', () => {
    const before = deriveCharacterSheet(wizard, srd);
    const build: CharacterBuild = { ...wizard, training: { weaponCategories: ['martial'], armor: ['light'], skills: ['stealth', 'acrobatics'], expertise: ['stealth', 'arcana'], saves: ['con'] } };
    const after = deriveCharacterSheet(build, srd);
    expect(parseCharacterBuild(JSON.parse(JSON.stringify(build)))).toEqual(build);
    expect(attack(build)?.proficient).toBe(true);
    expect(after.proficiencies.armor).toContain('light');
    expect(after.skills.acrobatics.bonus - before.skills.acrobatics.bonus).toBe(2);
    expect(after.skills.stealth.bonus - before.skills.stealth.bonus).toBe(4);
    // Expertise without proficiency in the skill gives nothing
    expect(before.skills.arcana.proficient).toBe(false);
    expect(after.skills.arcana.bonus).toBe(before.skills.arcana.bonus);
    expect(after.abilities.con.save - before.abilities.con.save).toBe(2);
    // Words of the rules are no references: leaving a campaign keeps them
    expect(buildRefs(build)).toEqual(buildRefs(wizard));
    expect(reduceReferences(build).build.training).toEqual(build.training);
    expect(diffBuilds(wizard, build).filter((change) => change.field === 'training')).toHaveLength(5);
  });

  it('follow reference changes, show up in the review and name missing content', () => {
    const missing = 'campaign:00000000-0000-7000-8000-0000000000f1@1';
    const homebrew = { ...trained, training: { weapons: [missing] } };
    expect(buildRefs(homebrew)).toContain(missing);
    // Leaving the campaign keeps the place of the weapon, not its content
    expect(reduceReferences(homebrew).build.training?.weapons).toHaveLength(1);
    expect(reduceReferences(homebrew).build.training?.weapons?.[0]).not.toBe(missing);
    expect(deriveCharacterSheet(homebrew, srd).extraTraining).toEqual(NOTHING);
    const codes = (value: CharacterBuild) => validateCharacterBuild(value, srd, { homebrew: false }).map((issue) => issue.code);
    expect(codes(homebrew).length).toBe(codes(wizard).length + 1);
    expect(diffBuilds(wizard, homebrew).some((change) => change.field === 'training' && change.kind === 'weapons' && change.added.length === 1)).toBe(true);
  });
});

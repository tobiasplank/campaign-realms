import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { isComplete, validateCharacterBuild } from '../validate.ts';
import type { CharacterBuild, Issue } from '../types.ts';
import { createRulesContent } from '../content.ts';
import { fighterBuild, loadSrdSources, makeBuild, ref, srd } from './fixtures.ts';

const summary = (issues: Issue[]) => issues.map((i) => `${i.severity}:${i.code}@${i.path}`);
const withChoices = (build: CharacterBuild, choices: Record<string, string[]>): CharacterBuild => ({
  ...build,
  choices: { ...build.choices, ...choices },
});

describe('fighter (human soldier)', () => {
  const build = fighterBuild();

  it('is complete and valid', () => {
    expect(summary(validateCharacterBuild(build, srd))).toEqual([]);
    expect(isComplete(validateCharacterBuild(build, srd))).toBe(true);
  });

  it('derives the sheet', () => {
    const sheet = deriveCharacterSheet(build, srd);
    expect(sheet.proficiencyBonus).toBe(2);
    expect(sheet.abilities.str).toMatchObject({ base: 15, bonus: 2, score: 17, modifier: 3, save: 5, saveProficient: true });
    expect(sheet.abilities.con).toMatchObject({ score: 14, modifier: 2, save: 4 });
    expect(sheet.abilities.int).toMatchObject({ score: 8, modifier: -1, save: -1, saveProficient: false });
    expect(sheet.hitPoints).toEqual({ max: 12, hitDie: 10, hitDice: 1, dice: [{ die: 10, count: 1 }] });
    // Chain Mail 16 + Defense 1; no shield in option A
    expect(sheet.armorClass).toEqual({ value: 17, armor: ref('item', 'chain-mail'), shield: null, unarmoredDefense: false });
    // Dex +2, Alert adds the proficiency bonus
    expect(sheet.initiative).toBe(4);
    expect(sheet.skills.athletics).toMatchObject({ proficient: true, bonus: 5 });
    expect(sheet.skills.stealth).toMatchObject({ proficient: true, bonus: 4 });
    expect(sheet.skills.arcana).toMatchObject({ proficient: false, bonus: -1 });
    expect(sheet.passivePerception).toBe(12);
    expect(sheet.passiveInsight).toBe(10 + sheet.skills.insight.bonus);
    expect(sheet.passiveInvestigation).toBe(10 + sheet.skills.investigation.bonus);
    // Int 8 without proficiency
    expect(sheet.passiveInvestigation).toBe(9);
    expect(sheet.speed).toBe(30);
    expect(sheet.size).toBe('medium');
    expect(sheet.feats.sort()).toEqual([ref('feat', 'alert'), ref('feat', 'defense'), ref('feat', 'savage-attacker')]);
    expect(sheet.proficiencies.languages.sort()).toEqual(
      [ref('language', 'common'), ref('language', 'dwarvish'), ref('language', 'elvish')].sort(),
    );
    expect(sheet.proficiencies.tools).toEqual([ref('item', 'dice')]);
    expect(sheet.proficiencies.weapons).toContain(ref('item', 'longsword'));
    expect(sheet.weaponMasteries).toHaveLength(3);
    expect(sheet.counters).toEqual({ 'second-wind': 2, 'weapon-mastery': 3 });
    expect(sheet.spellcasting).toBeNull();
  });

  it('builds the inventory from both equipment options', () => {
    const sheet = deriveCharacterSheet(build, srd);
    const quantity = (slug: string) => sheet.equipment.items.find((e) => e.item === ref('item', slug))?.quantity;
    // 4 GP from the class, 14 GP from the background
    expect(sheet.equipment.coins).toBe(1800);
    expect(quantity('javelin')).toBe(8);
    // Soldier: the gaming set is the one picked as tool proficiency
    expect(quantity('dice')).toBe(1);
    // Packs are unpacked, ammunition counted in pieces
    expect(quantity('dungeoneers-pack')).toBeUndefined();
    expect(quantity('torch')).toBe(10);
    expect(quantity('arrows')).toBe(20);
  });

  it('lists the choice slots of the wizard', () => {
    const ids = resolveBuild(build, srd).slots.map((slot) => slot.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'class.skills',
        'class.equipment',
        'class.feature.fighting-style.feat',
        'class.feature.weapon-mastery.weapons',
        'background.tools.0',
        'background.equipment',
        'species.size',
        'species.trait.skillful.skill',
        'species.trait.versatile.feat',
        'languages',
      ]),
    );
    const mastery = resolveBuild(build, srd).slots.find((s) => s.id === 'class.feature.weapon-mastery.weapons');
    expect(mastery?.count).toBe(3);
  });

  it('reports rule violations with codes', () => {
    const broken = withChoices(build, {
      'class.skills': ['athletics', 'arcana', 'history'],
      'class.feature.fighting-style.feat': [ref('feat', 'alert')],
      unknown: ['x'],
    });
    expect(summary(validateCharacterBuild(broken, srd))).toEqual(
      expect.arrayContaining([
        'error:choice.invalid@class.skills',
        'error:choice.too-many@class.skills',
        'error:choice.already-proficient@class.skills',
        'error:choice.invalid@class.feature.fighting-style.feat',
        'warning:choice.unused@unknown',
      ]),
    );
  });

  it('rejects a feat picked twice and missing decisions', () => {
    const twice = withChoices(build, { 'species.trait.versatile.feat': [ref('feat', 'savage-attacker')] });
    expect(summary(validateCharacterBuild(twice, srd))).toContain('error:feat.duplicate@species.trait.versatile.feat');
    const missing = { ...build, choices: {}, abilities: null, backgroundBonus: {} };
    const issues = validateCharacterBuild(missing, srd);
    expect(isComplete(issues)).toBe(false);
    expect(summary(issues)).toEqual(
      expect.arrayContaining(['incomplete:abilities.missing@abilities', 'incomplete:choice.incomplete@class.skills', 'incomplete:choice.incomplete@languages']),
    );
  });

  it('rejects unknown content, unsupported levels and overspending', () => {
    const issues = validateCharacterBuild(
      {
        ...build,
        level: 4,
        species: 'srd:species:unknown-species',
        purchases: [{ item: ref('item', 'plate-armor'), quantity: 1 }],
      },
      srd,
      { maxStartingLevel: 3, abilityMethods: ['point-buy'] },
    );
    expect(summary(issues)).toEqual(
      expect.arrayContaining([
        'error:level.not-allowed@level',
        'error:content.unknown@species',
        'error:abilities.method-not-allowed@abilities',
        'error:purchase.insufficient-coins@purchases',
      ]),
    );
  });

  it('gives the SRD 5.1 Half-Elf two skills and the Half-Orc Intimidation, without ability score increases', () => {
    const halfElf = { ...build, species: ref('species', 'srd51-half-elf') };
    const slot = resolveBuild(halfElf, srd).slots.find((entry) => entry.id === 'species.trait.skill-versatility.skills');
    expect(slot?.count).toBe(2);
    expect(deriveCharacterSheet(halfElf, srd).skills.arcana.proficient).toBe(false);
    const picked = deriveCharacterSheet(withChoices(halfElf, { 'species.trait.skill-versatility.skills': ['history', 'arcana'] }), srd);
    expect(picked.skills.history.proficient).toBe(true);
    expect(picked.skills.arcana.proficient).toBe(true);
    expect(picked.darkvision).toBe(60);

    // The Acolyte gives no Intimidation, unlike the Soldier of the fixture
    const acolyte = { ...build, background: ref('background', 'acolyte') };
    const human = deriveCharacterSheet(acolyte, srd);
    const halfOrc = deriveCharacterSheet({ ...acolyte, species: ref('species', 'srd51-half-orc') }, srd);
    expect(human.skills.intimidation.proficient).toBe(false);
    expect(halfOrc.skills.intimidation.proficient).toBe(true);
    for (const ability of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) expect(halfOrc.abilities[ability].score).toBe(human.abilities[ability].score);
    expect(halfOrc.features.filter((feature) => feature.source === 'species').map((feature) => feature.key)).toEqual(['darkvision', 'menacing', 'relentless-endurance', 'savage-attacks']);
  });

  it('sells mundane gear and healing potions but no magic items as starting purchases', () => {
    const issues = validateCharacterBuild(
      {
        ...build,
        purchases: [
          { item: ref('item', 'potion-of-healing'), quantity: 1 },
          { item: ref('item', 'bag-of-holding'), quantity: 1 },
        ],
      },
      srd,
    );
    expect(summary(issues)).toContain('error:purchase.not-for-sale@purchases.1');
    expect(summary(issues)).not.toContain('error:purchase.not-for-sale@purchases.0');
  });

  it('accepts every SRD level and rejects levels a class does not define', () => {
    expect(summary(validateCharacterBuild({ ...build, level: 20 }, srd))).not.toContain('error:level.not-supported@level');

    // A class (for example homebrew) with fewer levels than the build
    const sources = loadSrdSources().map((source) => {
      if (source.kind !== 'class' || source.slug !== 'fighter') return source;
      const data = source.data as { levels: unknown[]; features: { level: number }[] };
      return { ...source, data: { ...data, levels: data.levels.slice(0, 3), features: data.features.filter((f) => f.level <= 3) } };
    });
    const truncated = createRulesContent(sources);
    expect(summary(validateCharacterBuild({ ...build, level: 4 }, truncated))).toContain('error:level.not-supported@level');
  });

  it('applies the campaign rules for homebrew and ability methods', () => {
    const homebrew = { ...build, species: 'campaign:0193a1b2-0000-7000-8000-000000000001@1' };
    expect(summary(validateCharacterBuild(homebrew, srd, { homebrew: false }))).toContain('error:content.homebrew-not-allowed@class');
    expect(summary(validateCharacterBuild(homebrew, srd, { homebrew: true }))).not.toContain('error:content.homebrew-not-allowed@class');

    const rolled = { ...build, abilities: { method: 'rolled' as const, base: build.abilities!.base, rolls: [] } };
    // Rolls are shown in the campaign's dice stream; the build needs no proof
    expect(summary(validateCharacterBuild(rolled, srd, { abilityMethods: ['rolled'] })).some((line) => line.startsWith('warning:abilities'))).toBe(false);
    expect(summary(validateCharacterBuild(rolled, srd, { abilityMethods: ['point-buy'] }))).toContain('error:abilities.method-not-allowed@abilities');
  });

  it('buys items with the starting coins', () => {
    const shopping = { ...build, purchases: [{ item: ref('item', 'shield'), quantity: 1 }] };
    expect(summary(validateCharacterBuild(shopping, srd))).toEqual([]);
    const sheet = deriveCharacterSheet(shopping, srd);
    expect(sheet.equipment.coins).toBe(800);
    expect(sheet.armorClass).toMatchObject({ value: 19, shield: ref('item', 'shield') });
  });
});

describe('class features', () => {
  it('monk: Unarmored Defense and Unarmored Movement', () => {
    const build = makeBuild({
      level: 2,
      class: ref('class', 'monk'),
      species: ref('species', 'elf'),
      abilities: { method: 'standard-array', base: { str: 12, dex: 15, con: 13, int: 10, wis: 14, cha: 8 } },
      choices: { 'species.option.elven-lineage': ['wood-elf'], 'class.equipment': ['b'] },
      hitPoints: { method: 'average', rolls: [] },
    });
    const sheet = deriveCharacterSheet(build, srd);
    expect(sheet.armorClass).toEqual({ value: 14, armor: null, shield: null, unarmoredDefense: true });
    // Wood Elf 35 ft. plus 10 ft. Unarmored Movement at level 2
    expect(sheet.speed).toBe(45);
    // 8 + 1 at level 1, average 5 + 1 at level 2
    expect(sheet.hitPoints.max).toBe(15);
    expect(sheet.proficiencies.weapons).toContain(ref('item', 'shortsword'));
    expect(sheet.proficiencies.weapons).not.toContain(ref('item', 'longsword'));
  });

  it('barbarian: Unarmored Defense with Constitution', () => {
    const build = makeBuild({
      class: ref('class', 'barbarian'),
      abilities: { method: 'standard-array', base: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 } },
      choices: { 'class.equipment': ['a'] },
    });
    const sheet = deriveCharacterSheet(build, srd);
    expect(sheet.armorClass).toMatchObject({ value: 13, unarmoredDefense: true });
    expect(sheet.hitPoints.max).toBe(14);
    const slot = resolveBuild(build, srd).slots.find((s) => s.id === 'class.feature.weapon-mastery.weapons');
    expect(slot?.count).toBe(2);
    // Barbarian weapon mastery: melee weapons only
    expect(slot?.options).toContain(ref('item', 'greataxe'));
    expect(slot?.options).not.toContain(ref('item', 'longbow'));
  });

  it('wizard: spellcasting values and level 2 Scholar expertise', () => {
    const build = makeBuild({
      level: 3,
      class: ref('class', 'wizard'),
      background: ref('background', 'sage'),
      abilities: { method: 'standard-array', base: { str: 8, dex: 12, con: 13, int: 15, wis: 14, cha: 10 } },
      backgroundBonus: { int: 2, con: 1 },
      hitPoints: { method: 'rolled', rolls: [6, 1] },
      choices: { 'class.feature.scholar.expertise': ['arcana'] },
    });
    const sheet = deriveCharacterSheet(build, srd);
    expect(sheet.spellcasting).toEqual({
      class: ref('class', 'wizard'),
      prefix: 'class',
      ability: 'int',
      kind: 'prepared',
      saveDc: 13,
      attackBonus: 5,
      cantrips: 3,
      preparedSpells: 6,
      spellSlots: [4, 2],
      pactSlots: null,
      maxSpellLevel: 2,
      knownCantrips: [],
      preparedList: [],
      alwaysPrepared: [],
      featureCantrips: [],
      featureSpells: [],
      spellbook: [],
    });
    // 6 + 2, then rolls 6 and 1 plus CON +2
    expect(sheet.hitPoints.max).toBe(8 + 8 + 3);
    expect(sheet.skills.arcana).toMatchObject({ expertise: true, bonus: 3 + 4 });
    const expertise = resolveBuild(build, srd).slots.find((s) => s.id === 'class.feature.scholar.expertise');
    // Only proficient skills from the Scholar list (sage gives Arcana and History)
    expect(expertise?.options?.sort()).toEqual(['arcana', 'history']);
    const wrong = { ...build, choices: { 'class.feature.scholar.expertise': ['nature'] } };
    expect(summary(validateCharacterBuild(wrong, srd))).toContain('error:choice.invalid@class.feature.scholar.expertise');
  });

  it('checks hit point rolls', () => {
    const build = makeBuild({ level: 3, class: ref('class', 'wizard'), hitPoints: { method: 'rolled', rolls: [7] } });
    expect(summary(validateCharacterBuild(build, srd))).toEqual(
      expect.arrayContaining(['incomplete:hit-points.rolls-missing@hitPoints.rolls', 'error:hit-points.roll-invalid@hitPoints.rolls.0']),
    );
  });

  it('warlock: pact slots', () => {
    const build = makeBuild({ level: 3, class: ref('class', 'warlock') });
    expect(deriveCharacterSheet(build, srd).spellcasting).toMatchObject({ kind: 'pact', spellSlots: [], pactSlots: { count: 2, level: 2 } });
  });

  it('cleric: Divine Order opens nested choices with spell options', () => {
    const build = makeBuild({
      class: ref('class', 'cleric'),
      abilities: { method: 'standard-array', base: { str: 14, dex: 8, con: 13, int: 10, wis: 15, cha: 12 } },
      choices: { 'class.feature.divine-order.order': ['thaumaturge'], 'class.skills': ['history', 'medicine'] },
    });
    const resolved = resolveBuild(build, srd);
    const cantrips = resolved.slots.find((s) => s.id === 'class.feature.divine-order.order.thaumaturge.cantrips');
    expect(cantrips).toMatchObject({ kind: 'cantrip', count: 1, spellList: 'cleric', spellLevel: 0 });
    expect(cantrips?.options).toContain(ref('spell', 'sacred-flame'));
    expect(cantrips?.options).not.toContain(ref('spell', 'fire-bolt'));
    expect(summary(validateCharacterBuild(build, srd))).toContain('incomplete:choice.incomplete@class.feature.divine-order.order.thaumaturge.cantrips');
    const sheet = deriveCharacterSheet(build, srd);
    // Religion (INT 0) gains WIS +2 from Thaumaturge; History is proficient (+2)
    expect(sheet.skills.religion.bonus).toBe(2);
    expect(sheet.skills.history.bonus).toBe(2);

    const protector = deriveCharacterSheet(withChoices(build, { 'class.feature.divine-order.order': ['protector'] }), srd);
    expect(protector.proficiencies.armor).toContain('heavy');
    expect(protector.proficiencies.weaponCategories).toContain('martial');
  });

  it('bard: Jack of All Trades on untrained checks', () => {
    const build = makeBuild({
      level: 2,
      class: ref('class', 'bard'),
      abilities: { method: 'standard-array', base: { str: 8, dex: 14, con: 12, int: 13, wis: 10, cha: 15 } },
    });
    const sheet = deriveCharacterSheet(build, srd);
    expect(sheet.skills.athletics.bonus).toBe(-1 + 1);
    expect(sheet.initiative).toBe(2 + 1);
  });

  it('paladin: weapon mastery only with proficient weapons, fighting style alternative', () => {
    const build = makeBuild({
      class: ref('class', 'paladin'),
      level: 2,
      choices: { 'class.feature.fighting-style.style': ['blessed-warrior'] },
    });
    const resolved = resolveBuild(build, srd);
    expect(resolved.slots.find((s) => s.id === 'class.feature.fighting-style.style.blessed-warrior.cantrips')).toMatchObject({
      count: 2,
      spellList: 'cleric',
    });
    const mastery = resolved.slots.find((s) => s.id === 'class.feature.weapon-mastery.weapons');
    expect(mastery?.proficientOnly).toBe(true);
    expect(mastery?.options).toContain(ref('item', 'longsword'));
  });
});

describe('species and origin feats', () => {
  it('dwarf: Dwarven Toughness and poison resistance', () => {
    const build = makeBuild({
      level: 3,
      class: ref('class', 'fighter'),
      species: ref('species', 'dwarf'),
      abilities: { method: 'standard-array', base: { str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 } },
    });
    const sheet = deriveCharacterSheet(build, srd);
    // 10 + 1, twice 6 + 1, plus 1 per level
    expect(sheet.hitPoints.max).toBe(11 + 7 + 7 + 3);
    expect(sheet.resistances).toEqual(['poison']);
    expect(sheet.darkvision).toBe(120);
    expect(sheet.size).toBe('medium');
  });

  it('elf lineage and dragonborn ancestry', () => {
    const drow = deriveCharacterSheet(makeBuild({ species: ref('species', 'elf'), choices: { 'species.option.elven-lineage': ['drow'] } }), srd);
    expect(drow.darkvision).toBe(120);
    const dragonborn = deriveCharacterSheet(
      makeBuild({ species: ref('species', 'dragonborn'), choices: { 'species.option.draconic-ancestry': ['silver'] } }),
      srd,
    );
    expect(dragonborn.resistances).toEqual(['cold']);
  });

  it('magic initiate takes the spell list from the background variant', () => {
    const resolved = resolveBuild(makeBuild({ background: ref('background', 'acolyte') }), srd);
    const cantrips = resolved.slots.find((s) => s.id === 'background.feat.magic-initiate.cantrips');
    expect(cantrips).toMatchObject({ count: 2, spellList: 'cleric' });
    expect(cantrips?.options).toContain(ref('spell', 'guidance'));
    expect(resolved.slots.find((s) => s.id === 'background.feat.magic-initiate.ability')?.options).toEqual(['int', 'wis', 'cha']);
  });

  it('a feat picked by the human asks for its variant', () => {
    const build = makeBuild({
      species: ref('species', 'human'),
      choices: {
        'species.trait.versatile.feat': [ref('feat', 'magic-initiate')],
        'species.trait.versatile.feat.magic-initiate.variant': ['druid'],
      },
    });
    const resolved = resolveBuild(build, srd);
    expect(resolved.slots.find((s) => s.id === 'species.trait.versatile.feat.magic-initiate.spell')).toMatchObject({
      spellList: 'druid',
      spellLevel: 1,
    });
  });

  it('skilled: skills or tools, no duplicates with the background', () => {
    const build = makeBuild({
      background: ref('background', 'criminal'),
      species: ref('species', 'human'),
      choices: {
        'species.trait.versatile.feat': [ref('feat', 'skilled')],
        'species.trait.versatile.feat.skilled.proficiencies': ['arcana', ref('item', 'lute'), 'stealth'],
      },
    });
    expect(summary(validateCharacterBuild(build, srd))).toContain(
      'error:choice.already-proficient@species.trait.versatile.feat.skilled.proficiencies',
    );
    const sheet = deriveCharacterSheet(build, srd);
    expect(sheet.skills.arcana.proficient).toBe(true);
    expect(sheet.proficiencies.tools).toEqual(expect.arrayContaining([ref('item', 'lute'), ref('item', 'thieves-tools')]));
  });
});

describe('speeds', () => {
  const human = (cls: string, level: number, choices: Record<string, string[]> = {}) =>
    makeBuild({
      level,
      class: ref('class', cls),
      species: ref('species', 'human'),
      abilities: { method: 'standard-array', base: { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 } },
      choices,
      hitPoints: { method: 'average', rolls: [] },
    });

  it('barbarian: Fast Movement adds 10 feet at level 5', () => {
    expect(deriveCharacterSheet(human('barbarian', 4), srd).speeds).toEqual({ walk: 30 });
    expect(deriveCharacterSheet(human('barbarian', 5), srd).speeds).toEqual({ walk: 40 });
    expect(deriveCharacterSheet(human('barbarian', 5), srd).speed).toBe(40);
  });

  it('ranger: Roving adds 10 feet and Climb and Swim Speeds equal to the Speed', () => {
    expect(deriveCharacterSheet(human('ranger', 6), srd).speeds).toEqual({ walk: 40, climb: 40, swim: 40 });
  });

  it('thief: Second-Story Work gives a Climb Speed', () => {
    const sheet = deriveCharacterSheet(human('rogue', 3, { 'class.subclass': [ref('subclass', 'thief')] }), srd);
    expect(sheet.speeds).toEqual({ walk: 30, climb: 30 });
  });

  it('drops bonuses that need no Heavy armor while the best armor is heavy', () => {
    // A barbarian trained in Heavy armor (homebrew) who bought Plate Armor
    const sources = loadSrdSources().map((source) =>
      source.kind === 'class' && source.slug === 'barbarian'
        ? { ...source, data: { ...(source.data as Record<string, unknown>), armor: ['light', 'medium', 'heavy', 'shield'] } }
        : source,
    );
    const content = createRulesContent(sources);
    const build = { ...human('barbarian', 5), abilities: { method: 'standard-array' as const, base: { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 } }, purchases: [{ item: ref('item', 'plate-armor'), quantity: 1 }] };
    const sheet = deriveCharacterSheet(build, content);
    expect(sheet.armorClass.armor).toBe(ref('item', 'plate-armor'));
    expect(sheet.speeds).toEqual({ walk: 30 });
  });
});

/**
 * Resolves a build against the rules content: which choices the character has
 * to make (choice slots) and which grants are active.
 *
 * Slots are enumerated from the content, never hard-coded per class, so
 * homebrew classes, species and feats work the same way. Picks open further
 * slots: a picked option or feat adds its own grants, nested up to the depth
 * the content schema allows.
 *
 * Slot ids (keys of `build.choices`):
 * - `class.skills`, `class.tools.<i>`, `class.equipment`, `class.equipment.<option>.<i>`
 * - `class.subclass` from the class's `subclassLevel` on
 * - `class.feature.<feature>.<choice>`; picked options and feats nest below:
 *   `<slot>.<option>.<choice>`, `<slot>.<feat>.<choice>`, `<slot>.<feat>.variant`.
 *   A feature listed again at a later level of the class table repeats its
 *   choices there: `class.feature.<feature>@<level>.<choice>` (Ability Score
 *   Improvement at levels 8, 12, 16; Expertise again at Bard level 9).
 * - `subclass.feature.<feature>.<choice>`
 * - `class.options.<list>`: Eldritch Invocations, Metamagic; grants of picked
 *   options nest below as `class.options.<list>.<option>[@<n>].<choice>`
 *   (`@<n>` for the second and later pick of a repeatable option)
 * - `class.cantrips`, `class.spells`: cantrips and prepared spells of the class
 * - `background.tools.<i>`, `background.equipment`, `background.equipment.<option>.<i>`,
 *   `background.feat.<feat>.<choice>`
 * - `species.size`, `species.option.<trait>`, `species.spellcasting-ability`,
 *   `species.trait.<trait>.<choice>`
 * - `languages`: the two languages besides Common
 *
 * Picks are skill and ability keys, option keys and sizes as plain strings;
 * content (tools, items, feats, languages, spells, subclasses) as full
 * references. An `ability-increase` slot lists one ability per point
 * (`['str', 'str']` for +2 Strength).
 */
import type { LocalizedText } from '../../srd/content.ts';
import {
  ABILITIES,
  SKILLS,
  type ClassData,
  type ClassLevel,
  type ClassOption,
  type ClassOptionList,
  type EquipmentOption,
  type Grant,
  type ItemGroup,
  type SpeciesOption,
} from '../../srd/schema.ts';
import { refKey, withCurrentRefs, type RulesContent } from './content.ts';
import type { CharacterBuild, ChoiceSlot, ContentEntry, DerivedFeature } from './types.ts';

/** A fixed grant that applies to the character */
export interface ActiveGrant {
  grant: Grant;
  /** Reference of the class, species, background or feat */
  ref: string;
}

/** A feat the character has, with the slot prefix of its own choices */
export interface ActiveFeat {
  ref: string;
  entry: ContentEntry<'feat'>;
  variant: string | null;
  /** `background`, or the slot id the feat was picked in */
  via: string;
}

/** A picked class option (an Eldritch Invocation, a Metamagic option) */
export interface ActiveClassOption {
  list: ClassOptionList;
  option: ClassOption;
  /** Slot id of the option list */
  via: string;
}

export interface ResolvedBuild {
  build: CharacterBuild;
  classEntry: ContentEntry<'class'> | null;
  subclass: ContentEntry<'subclass'> | null;
  background: ContentEntry<'background'> | null;
  species: ContentEntry<'species'> | null;
  /** Row of the class table at the character level */
  classLevel: ClassLevel | null;
  speciesOptions: SpeciesOption[];
  slots: ChoiceSlot[];
  /** Usable picks per slot: deduplicated, limited to the options and the count */
  picks: Map<string, string[]>;
  grants: ActiveGrant[];
  feats: ActiveFeat[];
  classOptions: ActiveClassOption[];
  features: DerivedFeature[];
  /** Chosen starting equipment options */
  equipment: { source: 'class' | 'background'; option: EquipmentOption }[];
}

/** Maximum nesting of picked options and feats; the content schema allows depth 3 */
const MAX_DEPTH = 4;

export function toolRefs(content: RulesContent, groups?: readonly ItemGroup[]): string[] {
  return content
    .list('item')
    .filter((item) => item.data.tool && (!groups || groups.some((group) => item.data.groups?.includes(group))))
    .map((item) => item.ref);
}

export function itemRefsInGroups(content: RulesContent, groups: readonly ItemGroup[]): string[] {
  return content
    .list('item')
    .filter((item) => groups.some((group) => item.data.groups?.includes(group)))
    .map((item) => item.ref);
}

export function standardLanguageRefs(content: RulesContent): string[] {
  const common = content.resolve('language', 'common');
  return content
    .list('language')
    .filter((language) => language.data.rarity === 'standard' && language.ref !== common)
    .map((language) => language.ref);
}

function resolveList(content: RulesContent, kind: 'item' | 'language', values: readonly string[]): string[] {
  return values.map((value) => content.resolve(kind, value)).filter((ref): ref is string => ref !== null);
}

class Resolver {
  readonly slots: ChoiceSlot[] = [];
  readonly picks = new Map<string, string[]>();
  readonly grants: ActiveGrant[] = [];
  readonly feats: ActiveFeat[] = [];
  private readonly build: CharacterBuild;
  private readonly content: RulesContent;
  private readonly counters: Readonly<Record<string, number | string>>;

  /** Reference of the class, for grants of class options */
  readonly classRef: string;

  constructor(build: CharacterBuild, content: RulesContent, counters: Readonly<Record<string, number | string>>, classRef: string) {
    this.build = build;
    this.content = content;
    this.counters = counters;
    this.classRef = classRef;
  }

  counter(key: string): number | string | undefined {
    return this.counters[key];
  }

  /** Adds a slot and returns its usable picks */
  slot(slot: ChoiceSlot): string[] {
    this.slots.push(slot);
    const picks = this.usablePicks(slot);
    this.picks.set(slot.id, picks);
    return picks;
  }

  usablePicks(slot: ChoiceSlot): string[] {
    const raw = this.build.choices[slot.id] ?? [];
    const seen = new Map<string, number>();
    const usable = raw.filter((value) => {
      if (slot.options !== null && !slot.options.includes(value)) return false;
      const times = (seen.get(value) ?? 0) + 1;
      seen.set(value, times);
      return times <= maxPicksOf(slot, value);
    });
    return usable.slice(0, slot.count);
  }

  /** Re-applies option filters that need the finished proficiency list */
  narrow(slot: ChoiceSlot, options: string[]): void {
    slot.options = options;
    this.picks.set(slot.id, this.usablePicks(slot));
  }

  grantList(grants: readonly Grant[] | undefined, prefix: string, ctx: GrantContext, depth: number): void {
    if (!grants || depth > MAX_DEPTH) return;
    for (const grant of grants) {
      if (grant.type !== 'choice') {
        this.grants.push({ grant, ref: ctx.ref });
        continue;
      }
      const id = `${prefix}.${grant.key}`;
      const counter = grant.countFromCounter ? this.counters[grant.countFromCounter] : undefined;
      const count = typeof counter === 'number' ? counter : grant.count;
      const spellList = grant.spellListFromVariant ? (ctx.variant ?? undefined) : grant.spellList;
      const slot: ChoiceSlot = {
        id,
        kind: grant.choose,
        count,
        options: this.choiceOptions(grant, spellList),
        source: ctx.source,
        ...(ctx.label ? { label: ctx.label } : {}),
        ...(grant.proficientOnly ? { proficientOnly: true } : {}),
        ...(grant.choose === 'option' && grant.options
          ? { optionLabels: Object.fromEntries(grant.options.map((option) => [option.key, option.name])) }
          : {}),
      };
      if (grant.choose === 'cantrip' || grant.choose === 'spell') {
        if (spellList) slot.spellList = spellList;
        slot.spellLevel = grant.choose === 'cantrip' ? 0 : (grant.spellLevel ?? 1);
      }
      if (grant.choose === 'ability-increase') {
        const perAbility = grant.perAbility ?? 1;
        slot.multiples = Object.fromEntries((slot.options ?? []).map((ability) => [ability, perAbility]));
        if (grant.maximum !== undefined) slot.maximum = grant.maximum;
      }
      const picks = this.slot(slot);
      if (grant.choose === 'option') {
        for (const key of picks) {
          const option = grant.options?.find((candidate) => candidate.key === key);
          if (option) this.grantList(option.grants, `${id}.${key}`, { ...ctx, label: option.name }, depth + 1);
        }
      }
      if (grant.choose === 'feat') {
        for (const ref of picks) this.feat(ref, null, id, `${id}.${refKey(ref)}`, ctx.source, depth + 1);
      }
    }
  }

  feat(value: string, variant: string | null, via: string, prefix: string, source: ChoiceSlot['source'], depth: number): void {
    const entry = this.content.get('feat', value);
    if (!entry || depth > MAX_DEPTH) return;
    let chosenVariant = variant;
    const variants = entry.data.variants ?? [];
    if (!chosenVariant && variants.length > 0) {
      const [pick] = this.slot({
        id: `${prefix}.variant`,
        kind: 'option',
        count: 1,
        options: variants.map((v) => v.key),
        source,
        label: entry.name,
        optionLabels: Object.fromEntries(variants.map((v) => [v.key, v.name])),
      });
      chosenVariant = pick ?? null;
    }
    this.feats.push({ ref: entry.ref, entry, variant: chosenVariant, via });
    const ctx: GrantContext = { ref: entry.ref, source, label: entry.name, variant: chosenVariant };
    this.grantList(entry.data.grants, prefix, ctx, depth);
    for (const benefit of entry.data.benefits) this.grantList(benefit.grants, `${prefix}.${benefit.key}`, ctx, depth);
  }

  choiceOptions(grant: Extract<Grant, { type: 'choice' }>, spellList: string | undefined): string[] | null {
    const content = this.content;
    switch (grant.choose) {
      case 'skill':
      case 'expertise':
        return [...(grant.from ?? SKILLS)];
      case 'skill-or-tool':
        return [...SKILLS, ...toolRefs(content)];
      case 'language':
        return grant.from ? resolveList(content, 'language', grant.from) : content.list('language').map((l) => l.ref);
      case 'feat':
        return content
          .list('feat')
          .filter((feat) => !grant.featCategory || feat.category === grant.featCategory)
          .map((feat) => feat.ref);
      case 'weapon-mastery':
        if (grant.from) return resolveList(content, 'item', grant.from);
        return content
          .list('item')
          .filter((item) => item.data.weapon && (!grant.weaponRange || item.data.weapon.range === grant.weaponRange))
          .map((item) => item.ref);
      case 'option':
        return (grant.options ?? []).map((option) => option.key);
      case 'ability':
      case 'ability-increase':
        return [...(grant.from ?? ABILITIES)];
      case 'cantrip':
      case 'spell': {
        // A feat variant names the spell list; until it is picked the choice waits.
        if (!spellList) return null;
        const level = grant.choose === 'cantrip' ? 0 : (grant.spellLevel ?? 1);
        return spellRefs(content, spellList, level, level);
      }
    }
  }

  equipment(source: 'class' | 'background', options: readonly EquipmentOption[], toolPick: string | undefined) {
    const [key] = this.slot({
      id: `${source}.equipment`,
      kind: 'equipment-option',
      count: 1,
      options: options.map((option) => option.key),
      source,
    });
    const option = options.find((candidate) => candidate.key === key);
    if (!option) return null;
    option.items.forEach((entry, index) => {
      if (!('groups' in entry)) return;
      // The item of a `matchesToolChoice` entry is the tool picked as proficiency.
      if (entry.matchesToolChoice && toolPick) return;
      this.slot({
        id: `${source}.equipment.${option.key}.${index}`,
        kind: 'item',
        count: 1,
        options: itemRefsInGroups(this.content, entry.groups),
        source,
      });
    });
    return option;
  }

  tools(source: 'class' | 'background', choices: ClassData['tools']['choices']): string[] {
    const picked: string[] = [];
    choices.forEach((choice, index) => {
      picked.push(
        ...this.slot({
          id: `${source}.tools.${index}`,
          kind: 'tool',
          count: choice.count,
          options: toolRefs(this.content, choice.groups),
          source,
        }),
      );
    });
    return picked;
  }
}

/** How often a slot allows one value (repeatable options, ability points) */
export const maxPicksOf = (slot: ChoiceSlot, value: string): number => slot.multiples?.[value] ?? 1;

/**
 * Spells of a class spell list between two spell levels. `list` is the class
 * slug or the content id of a campaign class; spells name campaign classes by
 * reference, any revision.
 */
export function spellRefs(content: RulesContent, list: string, minLevel: number, maxLevel: number): string[] {
  return content
    .list('spell')
    .filter((spell) => spell.data.level >= minLevel && spell.data.level <= maxLevel && spell.data.classes.some((entry) => refKey(entry) === list))
    .map((spell) => spell.ref);
}

/** Highest spell level of a class table row: the pact slot level, or the highest level with spell slots */
export function maxSpellLevel(row: ClassLevel | null): number {
  if (!row) return 0;
  if (row.pactSlots) return row.pactSlots.level;
  const slots = row.spellSlots ?? [];
  for (let index = slots.length - 1; index >= 0; index--) if (slots[index] > 0) return index + 1;
  return 0;
}

/**
 * Class levels up to `max` at which a feature applies: its own level plus
 * every later row of the class table that lists it again.
 */
export function featureLevels(data: ClassData, key: string, first: number, max: number): number[] {
  const levels = new Set([first]);
  for (const row of data.levels) if (row.features.includes(key) && row.level > first) levels.add(row.level);
  return [...levels].filter((level) => level <= max).sort((a, b) => a - b);
}

interface GrantContext {
  ref: string;
  source: ChoiceSlot['source'];
  label?: LocalizedText;
  /** Feat variant, for `spellListFromVariant` */
  variant?: string | null;
}

export function resolveBuild(stored: CharacterBuild, content: RulesContent): ResolvedBuild {
  // A build may name an older revision of campaign content
  const build = withCurrentRefs(stored, content);
  const classEntry = content.get('class', build.class);
  const background = content.get('background', build.background);
  const species = content.get('species', build.species);
  const classLevel = classEntry?.data.levels.find((row) => row.level === build.level) ?? null;
  const resolver = new Resolver(build, content, classLevel?.counters ?? {}, classEntry?.ref ?? '');
  const features: DerivedFeature[] = [];
  const equipment: ResolvedBuild['equipment'] = [];
  const speciesOptions: SpeciesOption[] = [];
  const classOptions: ActiveClassOption[] = [];
  let subclass: ContentEntry<'subclass'> | null = null;

  // Background first: its fixed skills are known when the class skills are picked.
  if (background) {
    const data = background.data;
    resolver.grants.push({ grant: { type: 'proficiency', skills: data.skills, tools: data.tools.fixed }, ref: background.ref });
    const toolPicks = resolver.tools('background', data.tools.choices);
    const option = resolver.equipment('background', data.startingEquipment, toolPicks[0]);
    if (option) equipment.push({ source: 'background', option });
    const featRef = content.resolve('feat', data.feat.feat);
    if (featRef) {
      resolver.feat(featRef, data.feat.variant ?? null, 'background', `background.feat.${refKey(featRef)}`, 'background', 1);
    }
  }

  if (classEntry) {
    const data = classEntry.data;
    resolver.grants.push({
      grant: { type: 'proficiency', armor: data.armor, weapons: data.weapons.categories, tools: data.tools.fixed },
      ref: classEntry.ref,
    });
    resolver.slot({
      id: 'class.skills',
      kind: 'skill',
      count: data.skills.count,
      options: [...data.skills.from],
      source: 'class',
      label: classEntry.name,
    });
    const toolPicks = resolver.tools('class', data.tools.choices);
    const option = resolver.equipment('class', data.startingEquipment, toolPicks[0]);
    if (option) equipment.push({ source: 'class', option });
    if (build.level >= data.subclassLevel) subclass = resolveSubclass(resolver, content, classEntry);
    for (const feature of data.features) {
      if (feature.level > build.level) continue;
      features.push({ source: 'class', ref: classEntry.ref, key: feature.key, level: feature.level });
      const ctx: GrantContext = { ref: classEntry.ref, source: 'class', label: feature.name };
      const [, ...later] = featureLevels(data, feature.key, feature.level, build.level);
      resolver.grantList(feature.grants, `class.feature.${feature.key}`, ctx, 1);
      // Fixed grants apply once; only the choices come again.
      const choices = feature.grants?.filter((grant) => grant.type === 'choice');
      for (const level of later) resolver.grantList(choices, `class.feature.${feature.key}@${level}`, ctx, 1);
    }
    if (subclass) {
      for (const feature of subclass.data.features) {
        if (feature.level > build.level) continue;
        features.push({ source: 'subclass', ref: subclass.ref, key: feature.key, level: feature.level });
        resolver.grantList(feature.grants, `subclass.feature.${feature.key}`, { ref: subclass.ref, source: 'class', label: feature.name }, 1);
      }
    }
    for (const list of data.optionLists ?? []) classOptions.push(...resolveOptionList(resolver, data, list, build.level));
    classSpells(resolver, content, classEntry, classLevel);
  }

  if (species) {
    const data = species.data;
    if (data.sizes.length > 1) {
      resolver.slot({ id: 'species.size', kind: 'size', count: 1, options: [...data.sizes], source: 'species', label: species.name });
    }
    for (const [trait, options] of Object.entries(data.options ?? {})) {
      const label = data.traits.find((candidate) => candidate.key === trait)?.name;
      const [key] = resolver.slot({
        id: `species.option.${trait}`,
        kind: 'species-option',
        count: 1,
        options: options.map((option) => option.key),
        optionLabels: Object.fromEntries(options.map((option) => [option.key, option.name])),
        source: 'species',
        ...(label ? { label } : {}),
      });
      const picked = options.find((option) => option.key === key);
      if (picked) speciesOptions.push(picked);
    }
    if (data.spellcastingAbilities && data.spellcastingAbilities.length > 0) {
      resolver.slot({
        id: 'species.spellcasting-ability',
        kind: 'ability',
        count: 1,
        options: [...data.spellcastingAbilities],
        source: 'species',
        label: species.name,
      });
    }
    for (const trait of data.traits) {
      if (trait.level > build.level) continue;
      features.push({ source: 'species', ref: species.ref, key: trait.key, level: trait.level });
      resolver.grantList(trait.grants, `species.trait.${trait.key}`, { ref: species.ref, source: 'species', label: trait.name }, 1);
    }
  }

  const common = content.resolve('language', 'common');
  if (common) resolver.grants.push({ grant: { type: 'proficiency', languages: [common] }, ref: common });
  resolver.slot({ id: 'languages', kind: 'language', count: 2, options: standardLanguageRefs(content), source: 'languages' });

  for (const feat of resolver.feats) {
    for (const benefit of feat.entry.data.benefits) features.push({ source: 'feat', ref: feat.ref, key: benefit.key, level: 1 });
  }

  const resolved: ResolvedBuild = {
    build,
    classEntry,
    subclass,
    background,
    species,
    classLevel,
    speciesOptions,
    slots: resolver.slots,
    picks: resolver.picks,
    grants: resolver.grants,
    feats: resolver.feats,
    classOptions,
    features,
    equipment,
  };
  narrowByProficiency(resolved, resolver, content);
  return resolved;
}

/** The subclass slot; returns the picked subclass */
function resolveSubclass(resolver: Resolver, content: RulesContent, classEntry: ContentEntry<'class'>): ContentEntry<'subclass'> | null {
  const options = content
    .list('subclass')
    .filter((entry) => content.resolve('class', entry.data.class) === classEntry.ref)
    .map((entry) => entry.ref);
  const [pick] = resolver.slot({ id: 'class.subclass', kind: 'subclass', count: 1, options, source: 'class', label: classEntry.name });
  return pick ? content.get('subclass', pick) : null;
}

/**
 * One slot per option list. The count comes from the class counter of the
 * list's key, or from `count` per level the feature appears at. Options with
 * a higher level prerequisite are not offered yet.
 */
function resolveOptionList(resolver: Resolver, data: ClassData, list: ClassOptionList, level: number): ActiveClassOption[] {
  const feature = data.features.find((candidate) => candidate.key === list.feature);
  if (!feature || feature.level > level) return [];
  const counter = resolver.counter(list.key);
  const count = typeof counter === 'number' ? counter : (list.count ?? 0) * featureLevels(data, feature.key, feature.level, level).length;
  if (count <= 0) return [];
  const offered = list.options.filter((option) => (option.prerequisite?.level ?? 0) <= level);
  const id = `class.options.${list.key}`;
  const picks = resolver.slot({
    id,
    kind: 'class-option',
    count,
    options: offered.map((option) => option.key),
    optionLabels: Object.fromEntries(offered.map((option) => [option.key, option.name])),
    multiples: Object.fromEntries(offered.filter((option) => option.repeatable).map((option) => [option.key, count])),
    source: 'class',
    label: list.name,
  });
  const active: ActiveClassOption[] = [];
  const times = new Map<string, number>();
  for (const key of picks) {
    const option = list.options.find((candidate) => candidate.key === key);
    if (!option) continue;
    const n = (times.get(key) ?? 0) + 1;
    times.set(key, n);
    active.push({ list, option, via: id });
    const prefix = n === 1 ? `${id}.${key}` : `${id}.${key}@${n}`;
    resolver.grantList(option.grants, prefix, { ref: resolver.classRef, source: 'class', label: option.name }, 2);
  }
  return active;
}

/** Cantrips and prepared spells of a spellcasting class at the character level */
function classSpells(resolver: Resolver, content: RulesContent, classEntry: ContentEntry<'class'>, row: ClassLevel | null): void {
  if (!classEntry.data.spellcasting || !row) return;
  const list = refKey(classEntry.ref);
  if ((row.cantrips ?? 0) > 0) {
    resolver.slot({
      id: 'class.cantrips',
      kind: 'cantrip',
      count: row.cantrips!,
      options: spellRefs(content, list, 0, 0),
      source: 'class',
      label: classEntry.name,
      spellList: list,
      spellLevel: 0,
    });
  }
  const highest = maxSpellLevel(row);
  if ((row.preparedSpells ?? 0) > 0 && highest > 0) {
    resolver.slot({
      id: 'class.spells',
      kind: 'spell',
      count: row.preparedSpells!,
      options: spellRefs(content, list, 1, highest),
      source: 'class',
      label: classEntry.name,
      spellList: list,
      maxSpellLevel: highest,
    });
  }
}

/** Spells always prepared through `prepared-spells` grants up to the character level */
export function alwaysPreparedSpells(resolved: ResolvedBuild, content: RulesContent): string[] {
  const refs = new Set<string>();
  for (const { grant } of resolved.grants) {
    if (grant.type !== 'prepared-spells') continue;
    for (const entry of grant.spells) {
      const ref = entry.level <= resolved.build.level ? content.resolve('spell', entry.spell) : null;
      if (ref) refs.add(ref);
    }
  }
  return [...refs];
}

/**
 * Expertise needs a skill proficiency, and some weapon masteries need a
 * weapon proficiency. Both are known only after every other pick, so these
 * slots are narrowed last.
 */
function narrowByProficiency(resolved: ResolvedBuild, resolver: Resolver, content: RulesContent): void {
  const skills = proficientSkills(resolved);
  const weapons = new Set(proficientWeapons(resolved, content));
  for (const slot of resolved.slots) {
    if (slot.kind === 'expertise' && slot.options) {
      resolver.narrow(slot, slot.options.filter((skill) => skills.has(skill)));
    }
    if (slot.kind === 'weapon-mastery' && slot.options && slot.proficientOnly) {
      resolver.narrow(slot, slot.options.filter((ref) => weapons.has(ref)));
    }
  }
}

/** Picks of all slots of the given kinds */
export function picksOfKind(resolved: ResolvedBuild, kinds: readonly ChoiceSlot['kind'][]): string[] {
  const values: string[] = [];
  for (const slot of resolved.slots) if (kinds.includes(slot.kind)) values.push(...(resolved.picks.get(slot.id) ?? []));
  return values;
}

const isSkill = (value: string): boolean => (SKILLS as readonly string[]).includes(value);

export function proficientSkills(resolved: ResolvedBuild): Set<string> {
  const skills = new Set<string>();
  for (const { grant } of resolved.grants) if (grant.type === 'proficiency') for (const skill of grant.skills ?? []) skills.add(skill);
  for (const value of picksOfKind(resolved, ['skill', 'skill-or-tool'])) if (isSkill(value)) skills.add(value);
  return skills;
}

export function proficientWeaponCategories(resolved: ResolvedBuild): Set<string> {
  const categories = new Set<string>();
  for (const { grant } of resolved.grants) {
    if (grant.type === 'proficiency') for (const category of grant.weapons ?? []) categories.add(category);
  }
  return categories;
}

/** Weapon items the character is proficient with */
export function proficientWeapons(resolved: ResolvedBuild, content: RulesContent): string[] {
  const categories = proficientWeaponCategories(resolved);
  const withProperty = resolved.classEntry?.data.weapons.martialWithAnyProperty ?? [];
  return content
    .list('item')
    .filter((item) => {
      const weapon = item.data.weapon;
      if (!weapon) return false;
      if (categories.has(weapon.category)) return true;
      return weapon.category === 'martial' && weapon.properties.some((property) => withProperty.includes(property));
    })
    .map((item) => item.ref);
}

/**
 * Drops picks of slots the build no longer has, e.g. after lowering the
 * level or changing the class. Nested slots disappear together with the
 * pick that opened them, so this repeats until nothing changes.
 */
export function pruneChoices(build: CharacterBuild, content: RulesContent): CharacterBuild {
  let current = build;
  for (let round = 0; round < MAX_DEPTH + 1; round++) {
    const known = new Set(resolveBuild(current, content).slots.map((slot) => slot.id));
    const kept = Object.entries(current.choices).filter(([id]) => known.has(id));
    if (kept.length === Object.keys(current.choices).length) return current;
    current = { ...current, choices: Object.fromEntries(kept) };
  }
  return current;
}

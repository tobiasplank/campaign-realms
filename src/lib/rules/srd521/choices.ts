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
 * - `class.cantrips`, `class.spells`: cantrips and prepared spells of the class;
 *   `class.spellbook`: spells in the spellbook (Wizard), the prepared spells come from it;
 *   `class.spellbook.copied`: spells copied into the spellbook, as many as were copied
 * - further classes of a multiclass character (phase 14) use `mc.<class key>`
 *   instead of `class` for their own choices (`mc.wizard.subclass`,
 *   `mc.wizard.feature.<feature>.<choice>`, `mc.wizard.spells`, ...), their
 *   subclass features `mc.<class key>.subclass.feature.<feature>.<choice>`;
 *   `mc.<class key>.skills` and `mc.<class key>.tools.<i>` come from the
 *   class's multiclass traits. A repeated feature is `<feature>@<level>`.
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
  SIZES,
  ABILITIES,
  SKILLS,
  type BackgroundFeatChoice,
  type ClassData,
  type ClassLevel,
  type ClassOption,
  type ClassOptionList,
  type EquipmentOption,
  type Grant,
  type LevelScope,
  type ItemGroup,
  type SpeciesOption,
  type Size,
} from '../../srd/schema.ts';
import { refKey, withCurrentRefs, withHeld, type RulesContent } from './content.ts';
import { classSlotPrefix, initialClassLevel, multiclassesOf, subclassFeaturePrefix, subclassSlotId } from './multiclass.ts';
import type { CharacterBuild, ChoiceSlot, ContentEntry, DerivedFeature, ExtraTraining } from './types.ts';

/** A fixed grant that applies to the character */
/** A gift grant of the build with its booking key (`<slot prefix>.<gift key>`, unique per character) */
export interface ActiveGift {
  grant: Extract<Grant, { type: 'gift' }>;
  ref: string;
  key: string;
}

export interface ActiveGrant {
  grant: Grant;
  /** Reference of the class, species, background or feat */
  ref: string;
  /** Class level the grant counts with (class and subclass features); otherwise the character level applies */
  level?: number;
}

/** A feat the character has, with the slot prefix of its own choices */
export interface ActiveFeat {
  ref: string;
  entry: ContentEntry<'feat'>;
  variant: string | null;
  /** `background`, or the slot id the feat was picked in */
  via: string;
  /** Prefix of the feat's own slots */
  prefix: string;
}

/** A picked class option (an Eldritch Invocation, a Metamagic option) */
export interface ActiveClassOption {
  list: ClassOptionList;
  option: ClassOption;
  /** Slot id of the option list */
  via: string;
}

/** A class of the character (the first one or a further one) */
export interface ResolvedClass {
  entry: ContentEntry<'class'>;
  /** The class reference as stored in the build (`build.class`, `multiclass[].class`) */
  ref: string;
  /** Class level */
  level: number;
  /** Row of the class table at the class level */
  row: ClassLevel | null;
  subclass: ContentEntry<'subclass'> | null;
  /** Slot prefix: `class` for the first class, `mc.<key>` for the others */
  prefix: string;
  initial: boolean;
}

export interface ResolvedBuild {
  build: CharacterBuild;
  /** First class */
  classEntry: ContentEntry<'class'> | null;
  /** Subclass of the first class */
  subclass: ContentEntry<'subclass'> | null;
  background: ContentEntry<'background'> | null;
  species: ContentEntry<'species'> | null;
  /** Row of the first class's table at its class level */
  classLevel: ClassLevel | null;
  /** All classes, the first one first; further classes that can't be resolved are left out */
  classes: ResolvedClass[];
  /** Class counters of all classes (rages, sorcery points, ...) */
  counters: Readonly<Record<string, number | string>>;
  speciesOptions: SpeciesOption[];
  slots: ChoiceSlot[];
  /** Usable picks per slot: deduplicated, limited to the options and the count */
  picks: Map<string, string[]>;
  /** Class slots of prepared spells with spells their class always prepares: these take no place there and are no picks */
  placeless: ReadonlyMap<string, Placeless>;
  grants: ActiveGrant[];
  feats: ActiveFeat[];
  /** Gift grants at any level (the engine never applies them; see gifts.ts) */
  gifts: ActiveGift[];
  classOptions: ActiveClassOption[];
  features: DerivedFeature[];
  /** Chosen starting equipment options */
  equipment: { source: 'class' | 'background'; option: EquipmentOption }[];
}

/** Whether a grant's level scope includes the level; no scope: always */
export const inScope = (at: LevelScope | undefined, level: number): boolean => !at || ((at.from ?? 1) <= level && level <= (at.to ?? 20));

/** Source of the proficiencies a Dungeon Master added; no content has this reference */
const DM_TRAINING = 'training';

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

function resolveList(content: RulesContent, kind: 'item' | 'language' | 'feat', values: readonly string[]): string[] {
  return values.map((value) => content.resolve(kind, value)).filter((ref): ref is string => ref !== null);
}

/** Feats a background's feat choice offers: the listed ones the character may use, then every feat of the category */
export function backgroundFeatOptions(content: RulesContent, choice: BackgroundFeatChoice): string[] {
  const listed = resolveList(content, 'feat', choice.feats ?? []).filter((ref) => content.get('feat', ref) !== null);
  const category = choice.category ? content.list('feat').filter((feat) => feat.category === choice.category).map((feat) => feat.ref) : [];
  return [...new Set([...listed, ...category])];
}

class Resolver {
  readonly slots: ChoiceSlot[] = [];
  readonly picks = new Map<string, string[]>();
  readonly grants: ActiveGrant[] = [];
  readonly feats: ActiveFeat[] = [];
  readonly gifts: ActiveGift[] = [];
  private readonly build: CharacterBuild;
  private readonly content: RulesContent;
  private readonly counters: Readonly<Record<string, number | string>>;

  constructor(build: CharacterBuild, content: RulesContent, counters: Readonly<Record<string, number | string>>) {
    this.build = build;
    this.content = content;
    this.counters = counters;
  }


  /** Adds a slot and returns its usable picks */
  slot(slot: ChoiceSlot): string[] {
    this.slots.push(slot);
    const picks = this.usablePicks(slot);
    this.picks.set(slot.id, picks);
    return picks;
  }

  /** Stored picks of a slot id, unchecked */
  storedPicks(id: string): readonly string[] {
    return this.build.choices[id] ?? [];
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
      // Gifts count for every level they name, also below or above the current one
      if (grant.type === 'gift') {
        this.gifts.push({ grant, ref: ctx.ref, key: `${prefix}.${grant.key}` });
        continue;
      }
      if (grant.type !== 'choice') {
        // Grants limited to levels (plan 20261215_plan_homebrew_mechanics_and_reserve.md, A1): class levels for class features, character levels otherwise
        if (!inScope(grant.at, ctx.level ?? this.build.level)) continue;
        // Scores typed in as final already hold what the species and the background add
        if (grant.type === 'ability-bonus' && ctx.origin && this.build.abilities?.final) continue;
        this.grants.push({ grant, ref: ctx.ref, ...(ctx.level !== undefined ? { level: ctx.level } : {}) });
        continue;
      }
      if (grant.choose === 'ability-increase' && ctx.origin && this.build.abilities?.final) continue;
      const id = `${prefix}.${grant.key}`;
      const counters = ctx.counters ?? this.counters;
      const counter = grant.countFromCounter ? counters[grant.countFromCounter] : undefined;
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
        if (grant.freeCasts) slot.freeCasts = grant.freeCasts;
        if (grant.recharge) slot.recharge = grant.recharge;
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
    this.feats.push({ ref: entry.ref, entry, variant: chosenVariant, via, prefix });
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
          // Kinds of weapons only: a magic weapon counts through its base (plan 20261217_plan_srd_magic_items.md, M2)
          .filter((item) => item.data.weapon && !item.data.base && (!grant.weaponRange || item.data.weapon.range === grant.weaponRange))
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

  tools(source: 'class' | 'background', choices: ClassData['tools']['choices'], idPrefix: string = source, label?: LocalizedText): string[] {
    const picked: string[] = [];
    choices.forEach((choice, index) => {
      picked.push(
        ...this.slot({
          id: `${idPrefix}.tools.${index}`,
          ...(label ? { label } : {}),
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
 * reference, any revision; `list` may be such a reference too.
 */
export function spellRefs(content: RulesContent, list: string, minLevel: number, maxLevel: number): string[] {
  return content
    .list('spell')
    .filter((spell) => spell.data.level >= minLevel && spell.data.level <= maxLevel && spell.data.classes.some((entry) => refKey(entry) === refKey(list)))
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
  /** Counters of the class the grant belongs to, for `countFromCounter` */
  counters?: Readonly<Record<string, number | string>>;
  /** Class level of class and subclass grants */
  level?: number;
  /** Grants of the species or background themselves, not of a feat they give */
  origin?: true;
}

export function resolveBuild(stored: CharacterBuild, given: RulesContent): ResolvedBuild {
  const content = withHeld(given, stored);
  // A build may name an older revision of campaign content
  const build = withCurrentRefs(stored, content);
  const classEntry = content.get('class', build.class);
  const background = content.get('background', build.background);
  const species = content.get('species', build.species);
  const classes = resolveClasses(build, content, classEntry);
  const classLevel = classes[0]?.initial ? classes[0].row : null;
  // The first class wins when two classes name the same counter
  const counters: Record<string, number | string> = {};
  for (const entry of [...classes].reverse()) Object.assign(counters, entry.row?.counters ?? {});
  const resolver = new Resolver(build, content, counters);
  const features: DerivedFeature[] = [];
  const equipment: ResolvedBuild['equipment'] = [];
  const speciesOptions: SpeciesOption[] = [];
  const classOptions: ActiveClassOption[] = [];

  // Background first: its fixed skills are known when the class skills are picked.
  if (background) {
    const data = background.data;
    resolver.grants.push({ grant: { type: 'proficiency', skills: data.skills, tools: data.tools.fixed }, ref: background.ref });
    const toolPicks = resolver.tools('background', data.tools.choices);
    const option = resolver.equipment('background', data.startingEquipment, toolPicks[0]);
    if (option) equipment.push({ source: 'background', option });
    const featRef = data.feat ? content.resolve('feat', data.feat.feat) : null;
    if (featRef) {
      resolver.feat(featRef, data.feat?.variant ?? null, 'background', `background.feat.${refKey(featRef)}`, 'background', 1);
    }
    if (data.featChoice) {
      const [pick] = resolver.slot({ id: 'background.feat', kind: 'feat', count: 1, options: backgroundFeatOptions(content, data.featChoice), source: 'background', label: background.name });
      if (pick) resolver.feat(pick, null, 'background', `background.feat.${refKey(pick)}`, 'background', 1);
    }
    resolver.grantList(data.grants, 'background.grants', { ref: background.ref, source: 'background', label: background.name, origin: true }, 0);
  }

  for (const cls of classes) resolveClass(resolver, content, cls, features, equipment, classOptions);
  const subclass = classes[0]?.initial ? classes[0].subclass : null;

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
      if (picked) {
        speciesOptions.push(picked);
        resolver.grantList(picked.grants, `species.option.${trait}.${picked.key}`, { ref: species.ref, source: 'species', label: picked.name, origin: true }, 1);
      }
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
      const option = resolver.picks.get(`species.option.${trait.key}`)?.[0];
      features.push({ source: 'species', ref: species.ref, key: trait.key, level: trait.level, ...(option ? { option } : {}) });
      resolver.grantList(trait.grants, `species.trait.${trait.key}`, { ref: species.ref, source: 'species', label: trait.name, origin: true }, 1);
    }
  }

  const common = content.resolve('language', 'common');
  if (common) resolver.grants.push({ grant: { type: 'proficiency', languages: [common] }, ref: common });
  // What a Dungeon Master added counts like any other proficiency; single weapons, tools and languages follow in extraTraining
  const { armor, weaponCategories, skills, saves } = build.training ?? {};
  if (armor || weaponCategories || skills) resolver.grants.push({ grant: { type: 'proficiency', ...(armor ? { armor } : {}), ...(weaponCategories ? { weapons: weaponCategories } : {}), ...(skills ? { skills } : {}) }, ref: DM_TRAINING });
  if (saves) resolver.grants.push({ grant: { type: 'save-proficiency', abilities: saves }, ref: DM_TRAINING });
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
    classes,
    counters,
    speciesOptions,
    slots: resolver.slots,
    picks: resolver.picks,
    placeless: new Map(),
    grants: resolver.grants,
    feats: resolver.feats,
    gifts: resolver.gifts,
    classOptions,
    features,
    equipment,
  };
  narrowByProficiency(resolved, resolver, content);
  return { ...resolved, placeless: freePlaces(resolved, resolver, content) };
}

/**
 * The first class at the remaining levels, then each further class once.
 * A further class that repeats a class, can't be resolved or has no level
 * is left out; validation reports it.
 */
function resolveClasses(build: CharacterBuild, content: RulesContent, classEntry: ContentEntry<'class'> | null): ResolvedClass[] {
  const classes: ResolvedClass[] = [];
  const rowAt = (entry: ContentEntry<'class'>, level: number) => entry.data.levels.find((row) => row.level === level) ?? null;
  if (classEntry) {
    const level = initialClassLevel(build);
    classes.push({ entry: classEntry, ref: build.class ?? classEntry.ref, level, row: rowAt(classEntry, level), subclass: null, prefix: 'class', initial: true });
  }
  for (const further of multiclassesOf(build)) {
    const entry = content.get('class', further.class);
    if (!entry || !classEntry || further.level < 1 || classes.some((known) => known.entry.ref === entry.ref)) continue;
    classes.push({ entry, ref: further.class, level: further.level, row: rowAt(entry, further.level), subclass: null, prefix: classSlotPrefix(entry.ref, false), initial: false });
  }
  return classes;
}

/** Proficiencies, choices, features, options and spells of one class */
function resolveClass(
  resolver: Resolver,
  content: RulesContent,
  cls: ResolvedClass,
  features: DerivedFeature[],
  equipment: ResolvedBuild['equipment'],
  classOptions: ActiveClassOption[],
): void {
  const { entry, level, prefix } = cls;
  const data = entry.data;
  const counters = cls.row?.counters ?? {};
  if (cls.initial) {
    resolver.grants.push({ grant: { type: 'proficiency', armor: data.armor, weapons: data.weapons.categories, tools: data.tools.fixed }, ref: entry.ref });
    resolver.slot({ id: 'class.skills', kind: 'skill', count: data.skills.count, options: [...data.skills.from], source: 'class', label: entry.name });
    const toolPicks = resolver.tools('class', data.tools.choices);
    const option = resolver.equipment('class', data.startingEquipment, toolPicks[0]);
    if (option) equipment.push({ source: 'class', option });
  } else if (data.multiclass) {
    // Only the traits of the multiclass box: no saving throws, no starting equipment
    const traits = data.multiclass;
    resolver.grants.push({ grant: { type: 'proficiency', armor: traits.armor, weapons: traits.weapons, tools: traits.tools.fixed }, ref: entry.ref });
    if (traits.skills) {
      resolver.slot({ id: `${prefix}.skills`, kind: 'skill', count: traits.skills.count, options: [...(traits.skills.from ?? SKILLS)], source: 'class', label: entry.name });
    }
    resolver.tools('class', traits.tools.choices, prefix, entry.name);
  }
  if (level >= data.subclassLevel) cls.subclass = resolveSubclass(resolver, content, entry, prefix);
  for (const feature of data.features) {
    if (feature.level > level) continue;
    features.push({ source: 'class', ref: entry.ref, key: feature.key, level: feature.level });
    const ctx: GrantContext = { ref: entry.ref, source: 'class', label: feature.name, counters, level };
    const [, ...later] = featureLevels(data, feature.key, feature.level, level);
    resolver.grantList(feature.grants, `${prefix}.feature.${feature.key}`, ctx, 1);
    // Fixed grants apply once; only the choices come again.
    const choices = feature.grants?.filter((grant) => grant.type === 'choice');
    for (const repeat of later) resolver.grantList(choices, `${prefix}.feature.${feature.key}@${repeat}`, ctx, 1);
  }
  const subclass = cls.subclass;
  if (subclass) {
    const subclassPrefix = subclassFeaturePrefix(prefix);
    for (const feature of subclass.data.features) {
      if (feature.level > level) continue;
      features.push({ source: 'subclass', ref: subclass.ref, key: feature.key, level: feature.level });
      resolver.grantList(feature.grants, `${subclassPrefix}.feature.${feature.key}`, { ref: subclass.ref, source: 'class', label: feature.name, counters, level }, 1);
    }
  }
  for (const list of data.optionLists ?? []) classOptions.push(...resolveOptionList(resolver, cls, list));
  classSpells(resolver, content, cls);
}

/** The subclass slot of a class; returns the picked subclass */
function resolveSubclass(resolver: Resolver, content: RulesContent, classEntry: ContentEntry<'class'>, prefix: string): ContentEntry<'subclass'> | null {
  const options = content
    .list('subclass')
    .filter((entry) => content.resolve('class', entry.data.class) === classEntry.ref)
    .map((entry) => entry.ref);
  const [pick] = resolver.slot({ id: subclassSlotId(prefix), kind: 'subclass', count: 1, options, source: 'class', label: classEntry.name });
  return pick ? content.get('subclass', pick) : null;
}

/**
 * One slot per option list. The count comes from the class counter of the
 * list's key, or from `count` per level the feature appears at. Options with
 * a higher level prerequisite are not offered yet.
 */
function resolveOptionList(resolver: Resolver, cls: ResolvedClass, list: ClassOptionList): ActiveClassOption[] {
  const data = cls.entry.data;
  const level = cls.level;
  const feature = data.features.find((candidate) => candidate.key === list.feature);
  if (!feature || feature.level > level) return [];
  const counters = cls.row?.counters ?? {};
  const counter = counters[list.key];
  const count = typeof counter === 'number' ? counter : (list.count ?? 0) * featureLevels(data, feature.key, feature.level, level).length;
  if (count <= 0) return [];
  const offered = list.options.filter((option) => (option.prerequisite?.level ?? 0) <= level);
  const id = `${cls.prefix}.options.${list.key}`;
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
    resolver.grantList(option.grants, prefix, { ref: cls.entry.ref, source: 'class', label: option.name, counters, level }, 2);
  }
  return active;
}

/** Most spells a spellbook holds beyond the ones of the class levels (picks per choice in a stored build) */
export const SPELLBOOK_COPIES_MAX = 32;

/** Cantrips and prepared spells of a spellcasting class at its class level */
function classSpells(resolver: Resolver, content: RulesContent, cls: ResolvedClass): void {
  const { entry: classEntry, row, prefix } = cls;
  if (!classEntry.data.spellcasting || !row) return;
  const list = refKey(classEntry.ref);
  if ((row.cantrips ?? 0) > 0) {
    resolver.slot({
      id: `${prefix}.cantrips`,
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
    let options = spellRefs(content, list, 1, highest);
    const spellbook = classEntry.data.spellcasting.spellbook;
    if (spellbook) {
      // Spells of every level the class has slots for; the class level-up adds them one level at a time
      const picks = resolver.slot({
        id: `${prefix}.spellbook`,
        kind: 'spellbook',
        count: spellbook.initial + spellbook.perLevel * (cls.level - 1),
        options,
        source: 'class',
        label: classEntry.name,
        spellList: list,
        maxSpellLevel: highest,
      });
      // Spells copied into the book (found scrolls and spellbooks): the slot holds as many as were copied
      const copiedId = `${prefix}.spellbook.copied`;
      const copyable = options.filter((ref) => !picks.includes(ref));
      const copied = [...new Set(resolver.storedPicks(copiedId))].filter((ref) => copyable.includes(ref)).slice(0, SPELLBOOK_COPIES_MAX);
      if (copied.length > 0) {
        resolver.slot({
          id: copiedId,
          kind: 'spellbook-copy',
          count: copied.length,
          options: copyable,
          source: 'class',
          label: classEntry.name,
          spellList: list,
          maxSpellLevel: highest,
        });
      }
      // Prepared spells come from the spellbook; without one yet (older characters) from the whole list
      const book = [...picks, ...copied];
      if (book.length > 0) options = options.filter((ref) => book.includes(ref));
    }
    resolver.slot({
      id: `${prefix}.spells`,
      kind: 'spell',
      count: row.preparedSpells!,
      options,
      source: 'class',
      label: classEntry.name,
      spellList: list,
      maxSpellLevel: highest,
    });
  }
}

/**
 * Spells always prepared through `prepared-spells` grants, up to the class
 * level of class and subclass grants (the character level otherwise).
 * `sources` limits the grants to these class and subclass references.
 */
export function alwaysPreparedSpells(resolved: ResolvedBuild, content: RulesContent, sources?: ReadonlySet<string>): string[] {
  const refs = new Set<string>();
  for (const { grant, ref: source, level } of resolved.grants) {
    if (grant.type !== 'prepared-spells') continue;
    if (sources && !sources.has(source)) continue;
    const limit = level ?? resolved.build.level;
    for (const entry of grant.spells) {
      const ref = entry.level <= limit ? content.resolve('spell', entry.spell) : null;
      if (ref) refs.add(ref);
    }
  }
  return [...refs];
}

/**
 * What a class counts as always prepared. Grants of other sources (feats,
 * species) go to the first spellcasting class; what another spellcasting
 * class prepares stays that one's, with its ability.
 */
export function classAlwaysPrepared(resolved: ResolvedBuild, content: RulesContent, cls: ResolvedClass): string[] {
  const casters = resolved.classes.filter((entry) => entry.entry.data.spellcasting && entry.row);
  const refsOf = (entries: readonly ResolvedClass[]) => new Set(entries.flatMap(({ entry, subclass }) => [entry.ref, ...(subclass ? [subclass.ref] : [])]));
  if (casters[0]?.prefix !== cls.prefix) return alwaysPreparedSpells(resolved, content, refsOf([cls]));
  const others = new Set(alwaysPreparedSpells(resolved, content, refsOf(resolved.classes.filter((entry) => entry.entry.data.spellcasting && entry.prefix !== cls.prefix))));
  return alwaysPreparedSpells(resolved, content).filter((ref) => !others.has(ref));
}

/** The spells of a slot that take no place there, and the picks as they are stored */
export interface Placeless {
  spells: ReadonlySet<string>;
  stored: string[];
}

/**
 * A spell that became always prepared after it was picked, through a
 * subclass for example, leaves its place free: it counts no longer against
 * the number of prepared spells. The stored picks stay, so it comes back
 * when the grant goes.
 */
function freePlaces(resolved: ResolvedBuild, resolver: Resolver, content: RulesContent): Map<string, Placeless> {
  const placeless = new Map<string, Placeless>();
  for (const cls of resolved.classes) {
    const id = `${cls.prefix}.spells`;
    const stored = resolver.picks.get(id);
    const spells = new Set(stored ? classAlwaysPrepared(resolved, content, cls) : []);
    if (!stored || spells.size === 0) continue;
    placeless.set(id, { spells, stored });
    resolver.picks.set(id, stored.filter((ref) => !spells.has(ref)));
  }
  return placeless;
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

/** Added proficiencies of the build that exist: weapons, tools and languages by their current reference, the others as they are */
export function extraTraining(resolved: ResolvedBuild, content: RulesContent): Required<ExtraTraining> {
  const { weapons = [], tools = [], languages = [], weaponCategories = [], armor = [], skills = [], expertise = [], saves = [] } = resolved.build.training ?? {};
  return {
    weaponCategories,
    armor,
    skills,
    expertise,
    saves,
    weapons: weapons.filter((ref) => content.get('item', ref)?.data.weapon),
    tools: tools.filter((ref) => content.get('item', ref)?.data.tool),
    languages: languages.filter((ref) => content.get('language', ref)),
  };
}

/** Weapon items the character is proficient with */
export function proficientWeapons(resolved: ResolvedBuild, content: RulesContent): string[] {
  const categories = proficientWeaponCategories(resolved);
  const extra = new Set(extraTraining(resolved, content).weapons);
  const withProperty = resolved.classEntry?.data.weapons.martialWithAnyProperty ?? [];
  // A disabled weapon someone still carries counts too
  return content
    .all('item')
    .filter((item) => {
      const weapon = item.data.weapon;
      if (!weapon) return false;
      // A magic version of an added weapon counts through its base
      const base = item.data.base ? content.resolve('item', item.data.base) : null;
      if (extra.has(item.ref) || (base !== null && extra.has(base))) return true;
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

/** The character's own size: the pick of a species that offers several, otherwise the species' one; null while it is open */
export function sizeOf(resolved: ResolvedBuild): Size | null {
  const picked = resolved.picks.get('species.size')?.[0];
  const sizes = resolved.species?.data.sizes;
  return SIZES.find((size) => size === picked) ?? (sizes?.length === 1 ? sizes[0] : null);
}

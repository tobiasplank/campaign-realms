/**
 * The spellbook tab's model: every spell of the character once, with all
 * the places it comes from (classes, subclass and features, feats, species,
 * worn or carried magic items), whether it is always prepared, and the ways
 * to cast it (at will, free casts, spell slots, item charges). Pure
 * functions; the tab renders them as cards.
 */
import type { CharacterSheet } from '../rules/srd521/types.ts';
import type { RulesContent } from '../rules/srd521/content.ts';
import { setSpentUses, type CharacterPlayState, type PlayLimits } from './state.ts';
import { castWithSlot, slotChoices, type SlotOption } from './spellSlots.ts';
import type { Equipped } from './equipment.ts';
import { itemUse } from '../items/use.ts';
import { magicWorks } from '../items/magic.ts';
import { itemChargesKey } from './itemCharges.ts';
import { hasOnly, isInt, isObject, isText } from '../validate.ts';

export { itemChargesKey };

export type SpellOrigin = 'cantrip' | 'prepared' | 'always' | 'feature' | 'book' | 'item';

export interface SpellSource {
  /** What grants it */
  kind: 'class' | 'feat' | 'species' | 'item';
  /** Class, feat, species or item reference */
  ref: string;
  /** Casting key: the class's slot prefix, the group key or `item:<ref>` (save DC and attack) */
  key: string;
  origin: SpellOrigin;
  /** Item spells: at will, or the charges one cast spends, and the level it casts at */
  item?: { atWill: boolean; charges: number; level: number };
}

export interface SpellbookEntry {
  ref: string;
  level: number;
  sources: SpellSource[];
  /** Prepared by a feature, feat or species, not by an item, whose spells cost its charges: can't be swapped in the spellbook */
  always: boolean;
  /** Prepared through the class's own list (can be swapped) */
  prepared: boolean;
  /** Only in the Wizard's spellbook, not prepared: no cast (rituals aside) */
  bookOnly: boolean;
  /** May be cast as a Ritual: it has the tag and is prepared, or stands in a Wizard's spellbook (SRD 5.2.1 "Rituals", "Ritual Adept") */
  ritual: boolean;
  /** Key of the save DC and attack that apply (the first source with one) */
  statsKey: string;
}

/** Save DC and spell attack of a casting key */
export interface CastingStats {
  key: string;
  kind: SpellSource['kind'];
  ref: string;
  saveDc: number;
  attackBonus: number;
  /** Modifier of the spellcasting ability (healing and effects add it) */
  modifier: number;
}

/** A spell a worn or carried item grants */
export interface ItemSpellGrant {
  item: string;
  spell: string;
  atWill: boolean;
  charges: number;
  level: number | null;
}

/**
 * Spells of the character's items: an item with a slot only while worn or
 * held (paper doll), an item without one while carried; an item that
 * requires Attunement only while attuned (`attuned` absent: not tracked).
 */
export function itemSpellGrants(carried: readonly { item: string; quantity: number }[], equipped: Equipped | undefined, content: RulesContent, attuned?: readonly string[]): ItemSpellGrant[] {
  const worn = new Set(Object.values(equipped ?? {}).flatMap((entry) => (entry ? [entry.ref] : [])));
  const grants: ItemSpellGrant[] = [];
  const seen = new Set<string>();
  for (const line of carried) {
    if (seen.has(line.item) || line.quantity <= 0) continue;
    seen.add(line.item);
    const item = content.get('item', line.item);
    const spells = item?.data.spells;
    if (!item || !spells?.length || !magicWorks(item, line.item, attuned)) continue;
    const needsSlot = (itemUse({ ref: line.item, data: item.data }).slots?.length ?? 0) > 0;
    if (needsSlot && !worn.has(line.item)) continue;
    for (const entry of spells) {
      const spell = content.resolve('spell', entry.spell);
      if (!spell) continue;
      grants.push({ item: line.item, spell, atWill: entry.atWill === true, charges: entry.charges ?? 0, level: entry.level ?? null });
    }
  }
  return grants;
}

/**
 * Every save DC and spell attack of the sheet, by casting key; items with a
 * save DC of their own (Wand of Fireballs: 15) under their charges key, with
 * the user's own attack and modifier (the SRD names only the DC).
 */
export function castingStats(sheet: CharacterSheet, content?: RulesContent, grants: readonly ItemSpellGrant[] = []): CastingStats[] {
  const own = ownStats(sheet);
  const user = own[0] ?? withoutAbility(sheet, '');
  const items = [...new Set(grants.map((grant) => grant.item))].flatMap((ref): CastingStats[] => {
    const dc = content?.get('item', ref)?.data.spellSaveDc;
    return dc ? [{ key: itemChargesKey(ref), kind: 'item', ref, saveDc: dc, attackBonus: user.attackBonus, modifier: user.modifier }] : [];
  });
  return [...own, ...items];
}

/** Casting without a spellcasting ability: modifier +0 and the Proficiency Bonus (SRD 5.2.1 "Magic Items") */
const withoutAbility = (sheet: Pick<CharacterSheet, 'proficiencyBonus'>, key: string): CastingStats => ({
  key,
  kind: 'item',
  ref: '',
  saveDc: 8 + sheet.proficiencyBonus,
  attackBonus: sheet.proficiencyBonus,
  modifier: 0,
});

function ownStats(sheet: CharacterSheet): CastingStats[] {
  return [
    ...sheet.spellcastingClasses.map((casting) => ({
      key: casting.prefix,
      kind: 'class' as const,
      ref: casting.class,
      saveDc: casting.saveDc,
      attackBonus: casting.attackBonus,
      modifier: sheet.abilities[casting.ability].modifier,
    })),
    ...sheet.spellGroups.flatMap((group) =>
      group.ability && group.saveDc !== null && group.attackBonus !== null
        ? [{ key: group.key, kind: group.source, ref: group.ref, saveDc: group.saveDc, attackBonus: group.attackBonus, modifier: sheet.abilities[group.ability].modifier }]
        : [],
    ),
  ];
}

/**
 * The save DC and attack of a spellbook entry: its own key, else the first
 * of the sheet; a character without a spellcasting ability casts from items
 * with modifier +0 and the Proficiency Bonus (SRD 5.2.1 "Magic Items").
 */
export function statsFor(entry: Pick<SpellbookEntry, 'statsKey'>, stats: readonly CastingStats[], sheet: Pick<CharacterSheet, 'proficiencyBonus'>): CastingStats {
  const own = stats.find((item) => item.key === entry.statsKey) ?? stats.find((item) => item.kind !== 'item');
  return own ?? withoutAbility(sheet, entry.statsKey);
}

/** The distinct pairs of save DC and attack bonus (shown once when all casting uses the same) */
export function distinctStats(stats: readonly CastingStats[]): CastingStats[] {
  const result: CastingStats[] = [];
  for (const entry of stats) if (!result.some((other) => other.saveDc === entry.saveDc && other.attackBonus === entry.attackBonus)) result.push(entry);
  return result;
}

/** What a feature or an item only lets cast is not prepared, so it is no Ritual */
export const RITUAL_ORIGINS: readonly SpellOrigin[] = ['prepared', 'always', 'book'];

/** Every spell once, with its sources */
export function spellbookEntries(sheet: CharacterSheet, content: RulesContent, items: readonly ItemSpellGrant[] = []): SpellbookEntry[] {
  const byRef = new Map<string, SpellbookEntry>();
  const add = (ref: string, source: SpellSource) => {
    const spell = content.get('spell', ref)?.data;
    const level = spell?.level ?? 0;
    const entry = byRef.get(ref) ?? { ref, level, sources: [], always: false, prepared: false, bookOnly: true, ritual: false, statsKey: source.key };
    // An item may cast one spell at several levels for more charges (Wand of Fireballs): each is its own way
    const same = (other: SpellSource) => other.key === source.key && other.origin === source.origin && other.ref === source.ref && other.item?.level === source.item?.level && other.item?.charges === source.item?.charges;
    if (!entry.sources.some(same)) entry.sources.push(source);
    if (source.origin === 'always' || source.origin === 'feature') entry.always = level > 0 || entry.always;
    if (source.origin === 'prepared') entry.prepared = true;
    if (source.origin !== 'book') entry.bookOnly = false;
    if (spell?.ritual && level > 0 && RITUAL_ORIGINS.includes(source.origin)) entry.ritual = true;
    // The class's own DC wins over an item's
    if (entry.statsKey.startsWith('item:') && source.kind !== 'item') entry.statsKey = source.key;
    byRef.set(ref, entry);
  };
  for (const casting of sheet.spellcastingClasses) {
    const base = { kind: 'class' as const, ref: casting.class, key: casting.prefix };
    for (const ref of casting.knownCantrips) add(ref, { ...base, origin: 'cantrip' });
    for (const ref of casting.featureCantrips) add(ref, { ...base, origin: 'cantrip' });
    for (const ref of casting.preparedList) add(ref, { ...base, origin: 'prepared' });
    for (const ref of casting.alwaysPrepared) add(ref, { ...base, origin: 'always' });
    for (const ref of casting.featureSpells) add(ref, { ...base, origin: 'feature' });
    for (const ref of casting.spellbook ?? []) add(ref, { ...base, origin: 'book' });
  }
  for (const group of sheet.spellGroups) {
    const base = { kind: group.source, ref: group.ref, key: group.key };
    for (const ref of group.cantrips) add(ref, { ...base, origin: 'cantrip' });
    for (const ref of group.spells) add(ref, { ...base, origin: 'always' });
  }
  for (const grant of items) {
    const level = content.get('spell', grant.spell)?.data.level ?? 0;
    add(grant.spell, { kind: 'item', ref: grant.item, key: itemChargesKey(grant.item), origin: 'item', item: { atWill: grant.atWill, charges: grant.charges, level: grant.level ?? level } });
  }
  return [...byRef.values()];
}

/** Stands in the spellbook without being prepared, also when an item casts it meanwhile */
export const isUnprepared = (entry: SpellbookEntry): boolean => !entry.prepared && !entry.always && entry.sources.some(({ origin }) => origin === 'book');

/** Whether it takes spell slots: through an item, a spell that only stands in the spellbook beside it still costs the item's charges */
export const usesSlots = (entry: SpellbookEntry): boolean => entry.sources.some(({ kind, origin }) => kind !== 'item' && origin !== 'book');

/** Prepared spells against the limit, per class that prepares from its list */
export function preparedCounts(sheet: CharacterSheet): { key: string; ref: string; count: number; max: number }[] {
  return sheet.spellcastingClasses.filter((casting) => casting.preparedSpells > 0).map((casting) => ({ key: casting.prefix, ref: casting.class, count: casting.preparedList.length, max: casting.preparedSpells }));
}

/** A way to cast: a slot option, an item's charges, or an item's cast at will */
export type CastOption =
  | SlotOption
  | { kind: 'item'; key: string; item: string; cost: number; left: number; level: number }
  | { kind: 'at-will'; item: string; level: number };

/** A way to cast on the sheet: also as a Ritual, which takes 10 minutes longer and spends nothing (never in a fight) */
export type SheetCast = CastOption | { kind: 'ritual'; level: number };

/** Spell levels the character has slots for, those of Pact Magic included, lowest first */
export function slotLevels(limits: Pick<PlayLimits, 'slots' | 'pact'>): number[] {
  return limits.slots.flatMap((count, index) => (count > 0 || (limits.pact !== null && limits.pact.count > 0 && limits.pact.level === index + 1) ? [index + 1] : []));
}

/** A way to cast and whether it can be used now (spent slots stay listed, greyed out) */
export interface CastChoice {
  option: SheetCast;
  usable: boolean;
}

/**
 * Every way to cast a spell, used up ones included, so the caster chooses
 * the level himself instead of the sheet casting a higher one silently: at
 * will first, then as a Ritual, then what costs no spell slot (free casts of
 * a feature, feat or species, item charges), then spell slots (lowest first).
 * Spells only in the spellbook are cast as a Ritual or not at all.
 */
export function castChoices(entry: SpellbookEntry, state: CharacterPlayState, limits: PlayLimits): CastChoice[] {
  if (entry.level < 1) return [];
  const ritual: CastChoice[] = entry.ritual ? [{ option: { kind: 'ritual', level: entry.level }, usable: true }] : [];
  if (entry.bookOnly) return ritual;
  const choices: CastChoice[] = [];
  for (const source of entry.sources) if (source.item?.atWill) choices.push({ option: { kind: 'at-will', item: source.ref, level: source.item.level }, usable: true });
  choices.push(...ritual);
  // Without slots a spell may still have a free cast from the sheet
  const slots = slotChoices(state, limits, entry.level, entry.ref).filter((option) => usesSlots(entry) || option.kind === 'free');
  choices.push(...slots.filter((option) => option.kind === 'free').map((option) => ({ option, usable: option.left > 0 })));
  for (const source of entry.sources) {
    if (!source.item || source.item.atWill || source.item.charges <= 0) continue;
    const resource = limits.uses.find((use) => use.key === source.key);
    if (!resource) continue;
    const left = Math.max(0, resource.max - (state.spentUses[source.key] ?? 0));
    choices.push({ option: { kind: 'item', key: source.key, item: source.ref, cost: source.item.charges, left, level: source.item.level }, usable: left >= source.item.charges });
  }
  choices.push(...slots.filter((option) => option.kind !== 'free').map((option) => ({ option, usable: option.left > 0 })));
  return choices;
}

/**
 * The way a sheet offers first: the first that can be used now, up to the
 * lowest spell slot. With that slot spent too it stays the choice, greyed
 * out: a higher slot is only ever spent when the caster picks it.
 */
export function mainChoice(choices: readonly CastChoice[]): CastChoice | null {
  const lowest = choices.findIndex(({ option }) => option.kind === 'slot' || option.kind === 'pact');
  const cheap = lowest === -1 ? choices : choices.slice(0, lowest + 1);
  return cheap.find(({ usable }) => usable) ?? cheap.at(-1) ?? null;
}

/** Whether a spell can be cast in a fight now, by whatever way; a Ritual takes too long for one */
export const castableNow = (choices: readonly CastChoice[]): boolean => choices.some(({ option, usable }) => usable && option.kind !== 'ritual');

/** Ways to cast a spell at once that can be used now (order of `castChoices`, without the Ritual) */
export function castOptions(entry: SpellbookEntry, state: CharacterPlayState, limits: PlayLimits): CastOption[] {
  return castChoices(entry, state, limits).flatMap((choice) => (choice.usable && choice.option.kind !== 'ritual' ? [choice.option] : []));
}

/** A chosen way to cast, kept apart from its uses left (a repair offer carries it until the answer comes) */
export interface CastWay {
  kind: CastOption['kind'];
  level: number;
  /** Counter of a free cast or of item charges, or the item cast at will */
  ref?: string;
}

export const CAST_KINDS = ['slot', 'pact', 'free', 'item', 'at-will'] as const satisfies readonly CastOption['kind'][];
const CAST_REF_MAX = 200;

/** Strict parser of a stored way to cast (only known keys, kinds and levels) */
export function parseCastWay(value: unknown): CastWay | null {
  if (!isObject(value) || !hasOnly(value, ['kind', 'level', 'ref'])) return null;
  const kind = CAST_KINDS.find((entry) => entry === value.kind);
  if (!kind || !isInt(value.level, 0, 9)) return null;
  if (value.ref !== undefined && !isText(value.ref, CAST_REF_MAX)) return null;
  return { kind, level: value.level, ...(typeof value.ref === 'string' ? { ref: value.ref } : {}) };
}

export function castWayOf(option: CastOption): CastWay {
  const ref = option.kind === 'free' || option.kind === 'item' ? option.key : option.kind === 'at-will' ? option.item : undefined;
  return { kind: option.kind, level: option.level, ...(ref ? { ref } : {}) };
}

/** The usable option of exactly this way, never another level */
export function optionFor(options: readonly CastOption[], way: CastWay): CastOption | null {
  return options.find((option) => {
    const own = castWayOf(option);
    return own.kind === way.kind && own.level === way.level && own.ref === way.ref;
  }) ?? null;
}

/** The state after casting with an option (at will and Rituals spend nothing) */
export function castWith(state: CharacterPlayState, limits: PlayLimits, option: SheetCast): CharacterPlayState {
  if (option.kind === 'at-will' || option.kind === 'ritual') return state;
  if (option.kind === 'item') return setSpentUses(state, limits, option.key, (state.spentUses[option.key] ?? 0) + option.cost);
  return castWithSlot(state, limits, option);
}

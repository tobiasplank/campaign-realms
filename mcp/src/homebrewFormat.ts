/**
 * What `data` of a homebrew draft looks like (plan
 * 20261222_plan_assistant_reading_and_book_content.md, step 4): the SRD
 * entries show only what the SRD uses, but campaign content may carry more
 * effects (fixed ability bonuses, uses, drawbacks, ...). The examples are
 * invented and pass the content parser (tested), so a model can start from
 * them. `unknownKeys` names fields the parser would silently ignore, and
 * `referencesOf` lists what an entry refers to, so a typing error is refused
 * instead of giving a character nothing.
 */
import { isObject, type PlainObject } from '../../src/lib/validate';
import type { ContentKind } from '../../src/lib/srd/content';

export const FORMAT_KINDS = ['background', 'feat', 'species', 'class', 'subclass', 'language', 'spell', 'item', 'creature'] as const;
export type FormatKind = (typeof FORMAT_KINDS)[number];

/** Kinds whose data carries effects for the character sheet, and where their features are listed */
export const FEATURE_LISTS = { background: null, feat: 'benefits', species: 'traits', class: 'features', subclass: 'features' } as const;
export const hasEffects = (kind: FormatKind): kind is keyof typeof FEATURE_LISTS => kind in FEATURE_LISTS;

const REFS = `References inside data name SRD entries by slug (srd_search) and the campaign's own by the reference homebrew_list and homebrew_create show, e.g. "campaign:<id>@1". Create what an entry needs first (the feat before its background). Texts inside data are objects by language with the language of the call, e.g. {"en": "..."}. Keys are short slugs in small letters with hyphens, unique within their list. Distances are feet, weights pounds, prices copper pieces.`;

const GRANTS = `Effects ("grants", lists of objects; every effect may carry "at": {"from": level, "to": level}):
- {"type":"proficiency","skills":["stealth"],"tools":["herbalism-kit"],"armor":["light"],"weapons":["martial"],"languages":["elvish"]} (only the lists that apply)
- {"type":"ability-bonus","abilities":{"dex":2,"int":1}} fixed ability score increases; on a species they replace the background's increases. Optional "maximum" (default 20)
- {"type":"hit-points","perLevel":2} or {"type":"hit-points","amount":5}
- {"type":"initiative-proficiency"}, {"type":"resistance","damageTypes":["fire"]}, {"type":"save-proficiency","abilities":["wis"]}
- {"type":"armor-class","bonus":1,"requiresArmor":false}, {"type":"unarmored-defense","abilities":["con"],"allowShield":true}
- {"type":"speed","bonus":10,"equalModes":["climb"],"noHeavyArmor":false}, {"type":"sense","sense":"darkvision","range":60}
- {"type":"roll-mode","mode":"advantage","on":"save","against":["charmed"]}; "on" is check, skill (with "skills"), save (with "abilities" or "against"), attack or initiative
- {"type":"cast-spells","spells":[{"level":1,"spell":"misty-step","free":1}]} spells the character may cast; "free" counts casts without a slot (a number or "proficiency") and "recharge" says after which rest they come back: "short" (a Short or Long Rest) or "long" (default). The same fields work for spells of a species option. {"type":"prepared-spells", ...} the same, always prepared
- {"type":"uses","key":"second-chance","name":{"en":"Second Chance"},"amount":"proficiency","recharge":"long"}; recharge is short, short-one or long
- {"type":"action","name":{"en":"Ember Breath"},"cost":"action","does":"save","use":"ember-breath","dice":"1d8","higher":[{"level":5,"dice":"2d8"}],"damageType":"fire","save":{"ability":"dex","dc":"con","half":true}} an action the sheet and the fight offer. "cost" is action, bonus or reaction. "does" is self or target (no number), heal-self, heal, damage, save (with "save": what the targets roll, the ability behind the DC, half damage or not; optional "condition"), attack (with "attack": {"ability","ranged"?}), heal-pool (the uses are its points) or acts (with "acts": standard actions such as dash, disengage, dodge, hide). The number is "dice" plus "bonus" (an amount; an ability modifier counts as it is unless "minimum" is set). It spends "spend" (default 1) of "use" (the key of a uses effect of the same list) or of "counter" (a counter of the class, e.g. "focus-points" or "channel-divinity"), or nothing when both are left out
- {"type":"temp-hit-points","amount":{"perLevel":1},"rest":"long"} or with "use": the key of a uses effect of the same list
- {"type":"reroll","name":{"en":"..."},"rolls":["attack"],"whose":"own","use":"second-chance","keep":"better"}
- {"type":"extra-damage","name":{"en":"..."},"dice":"1d6","damageType":"radiant","oncePerTurn":true}, {"type":"save-dc","name":{"en":"..."},"ability":"cha"}
- {"type":"drawback","text":{"en":"..."}} a disadvantage without numbers of its own
- {"type":"choice","key":"skill","choose":"skill","count":1,"from":["arcana","history"]}; "choose" is skill, expertise, skill-or-tool, language, feat (with "featCategory"), weapon-mastery, ability, cantrip or spell (with "from", or "spellList" as a class slug and "spellLevel"), ability-increase (count points, "perAbility", "maximum") or option (with "options": [{"key","name","grants"}])
An amount is a number, "proficiency", {"perLevel": n} or {"ability":"wis","minimum":1}. What no effect can express stays in the description.`;

const FEATURE = '{"key","level","name","description","grants"?}; the description may be {"<language>": ""} when the values do not suffice for a text';

const EXAMPLES = {
  background: {
    abilityScores: ['dex', 'int', 'wis'],
    feat: { feat: 'alert' },
    skills: ['nature', 'survival'],
    tools: { fixed: ['navigators-tools'], choices: [] },
    startingEquipment: [
      { key: 'a', items: [{ item: 'rope', quantity: 1 }], coins: 1000 },
      { key: 'b', items: [], coins: 5000 },
    ],
    grants: [{ type: 'proficiency', languages: ['elvish'] }],
  },
  feat: {
    category: 'origin',
    repeatable: false,
    benefits: [{ key: 'steady-light', level: 1, name: { en: 'Steady Light' }, description: { en: 'Your lantern never goes out in the wind.' } }],
    grants: [{ type: 'hit-points', perLevel: 1 }],
  },
  species: {
    creatureType: 'humanoid',
    sizes: ['medium'],
    height: { en: '5 to 6 feet' },
    speed: 30,
    darkvision: 60,
    traits: [
      { key: 'ability-scores', level: 1, name: { en: 'River Strength' }, description: { en: '' }, grants: [{ type: 'ability-bonus', abilities: { con: 2, wis: 1 } }] },
      { key: 'current', level: 1, name: { en: 'Current' }, description: { en: 'Each Reedfolk follows one water.' } },
    ],
    options: {
      current: [
        { key: 'spring', name: { en: 'Spring' }, spells: [{ level: 1, spell: 'light' }] },
        { key: 'delta', name: { en: 'Delta' }, grants: [{ type: 'proficiency', skills: ['stealth'] }] },
      ],
    },
    spellcastingAbilities: ['int', 'wis', 'cha'],
  },
  subclass: {
    class: 'monk',
    features: [
      {
        key: 'falling-leaf',
        level: 3,
        name: { en: 'Falling Leaf' },
        description: { en: 'You let a blow turn you and answer it.' },
        grants: [{ type: 'action', name: { en: 'Falling Leaf' }, cost: 'bonus', does: 'attack', counter: 'focus-points', dice: '1d6', bonus: { ability: 'dex' }, damageType: 'bludgeoning', attack: { ability: 'dex' } }],
      },
      { key: 'quiet-root', level: 6, name: { en: 'Quiet Root' }, description: { en: '' }, grants: [{ type: 'save-proficiency', abilities: ['con'] }] },
    ],
  },
  language: { rarity: 'rare', script: { en: 'Knots' } },
  spell: {
    level: 1,
    school: 'evocation',
    classes: ['wizard'],
    castingTime: { en: 'Action' },
    ritual: false,
    range: { en: '60 feet' },
    components: ['V', 'S'],
    concentration: false,
    duration: { en: 'Instantaneous' },
    facts: { save: { ability: 'dex', half: true }, damage: [{ dice: '2d6', type: 'cold' }], higher: { dice: '1d6', target: 'damage' } },
  },
} as const satisfies Record<Exclude<FormatKind, 'item' | 'creature' | 'class'>, object>;

/** Example data per kind, for the tests as well */
export const FORMAT_EXAMPLES: Readonly<Partial<Record<FormatKind, object>>> = EXAMPLES;

const NOTES: Record<FormatKind, string> = {
  background: 'A background names three abilities it may increase, one feat ("feat") or a choice ("featChoice": {"feats": [...], "category": "origin"}), its skills, tools (fixed ones and choices of groups such as artisan-tools, musical-instrument, gaming-set) and starting equipment options with coins in copper.',
  feat: `A feat has a "category" (origin, general, fighting-style, epic-boon), "repeatable", optional "prerequisite" ({"level","abilities","minimumScore"}), "benefits" (${FEATURE}) and "grants" for the whole feat.`,
  species: `A species has "traits" (${FEATURE}). Lineages or ancestries are "options" of a trait: trait key to at least two options, each with key, name and optionally description, resistance, darkvision, speed, spells and grants. When the species brings increases the player chooses (a choice of ability-increase), set "ownAbilityIncreases": true so the background's increases do not come on top.`,
  class: `A class is large: start from the SRD class that comes closest with "template" (srd_entry shows its data) and replace fields. "features" (${FEATURE}) are the class features; use "addFeatures" for single ones instead of repeating the whole list. "levels" are the 20 rows of the class table (proficiencyBonus, feature keys, cantrips, preparedSpells, spellSlots, "counters" with the value of each counter); features are entered in the rows by themselves at their level. "counters" are the class's own resources: {"key","name","recharge": "short" | "short-one" | "long"}, with their number per level in "levels". Without "recharge" a counter is a value such as a die. A class with other subclass levels sets "subclassLevel" and "subclassFeatureLevels".`,
  subclass: `A subclass has its "class" (an SRD slug such as "fighter", or the reference of a campaign class) and "features" (${FEATURE}) at the levels at which that class gives subclass features ("subclassFeatureLevels", for the SRD classes in srd_entry; most begin at 3). Always prepared spells are an effect of a feature (prepared-spells, "level" is the class level). Levels in "at" and "higher" of class and subclass features are class levels.`,
  language: 'A language has a "rarity" (standard or rare) and optionally "script" and "dialects".',
  spell: 'A spell has rules texts for casting time, range and duration, flags and components ("material" as a text when M is listed). "classes" are the spell lists it belongs to. "facts" are the numbers of the spell card: attack (melee, ranged), save, damage, heal ({"dice","modifier"}), conditions, higher (more dice per slot level).',
  item: 'Items differ a lot by type: read a similar SRD item with srd_entry (for example longsword, chain-mail or a magic item) and use it as "template".',
  creature: 'Creatures are stat blocks: read a similar SRD monster with srd_entry and use it as "template".',
};

/** The format of one kind as the model reads it */
export function formatText(kind: FormatKind): string {
  const example = FORMAT_EXAMPLES[kind];
  const effects = hasEffects(kind) ? GRANTS : null;
  return [`# Data of a ${kind}`, NOTES[kind], REFS, example ? `Example (invented):\n${JSON.stringify(example)}` : null, effects].filter((part) => part !== null).join('\n\n');
}

const KEYS: Partial<Record<FormatKind, readonly string[]>> = {
  background: ['abilityScores', 'feat', 'featChoice', 'skills', 'tools', 'startingEquipment', 'grants'],
  feat: ['category', 'repeatable', 'prerequisite', 'variants', 'benefits', 'grants', 'levelUpSwaps'],
  species: ['edition', 'creatureType', 'sizes', 'height', 'speed', 'darkvision', 'traits', 'options', 'restOptions', 'spellcastingAbilities', 'ownAbilityIncreases'],
  class: ['hitDie', 'primaryAbilities', 'savingThrows', 'skills', 'weapons', 'armor', 'tools', 'startingEquipment', 'standardArray', 'spellcasting', 'multiclass', 'subclassLevel', 'subclassFeatureLevels', 'counters', 'levels', 'features', 'optionLists', 'levelUpSwaps', 'restSwaps'],
  subclass: ['class', 'features', 'restSwaps'],
};
const FEATURE_KEYS = ['key', 'level', 'name', 'description', 'grants'];

/** Fields of the entry and its traits or benefits that mean nothing */
export function unknownKeys(kind: FormatKind, data: PlainObject): string[] {
  const allowed = KEYS[kind];
  if (!allowed) return [];
  const found = Object.keys(data).filter((key) => !allowed.includes(key));
  for (const list of ['traits', 'benefits', 'features']) {
    const features = data[list];
    if (!Array.isArray(features)) continue;
    features.forEach((feature: unknown, index) => {
      if (isObject(feature)) found.push(...Object.keys(feature).filter((key) => !FEATURE_KEYS.includes(key)).map((key) => `${list}[${index}].${key}`));
    });
  }
  return found;
}

/**
 * Class data whose rows list every feature: a new one at its level, one that
 * no longer exists nowhere. Features gained again later keep their rows.
 */
export function withFeatureRows(data: PlainObject): PlainObject {
  if (!Array.isArray(data.levels) || !Array.isArray(data.features)) return data;
  const features = data.features.flatMap((feature: unknown) => (isObject(feature) && typeof feature.key === 'string' ? [{ key: feature.key, level: feature.level }] : []));
  const keys = new Set(features.map((feature) => feature.key));
  const rows = data.levels.map((row: unknown) => (isObject(row) && Array.isArray(row.features) ? { ...row, features: row.features.filter((key: unknown) => typeof key === 'string' && keys.has(key)) } : row));
  const listed = (key: string) => rows.filter((row) => isObject(row) && Array.isArray(row.features) && row.features.includes(key)).map((row) => (isObject(row) ? row.level : null));
  const levels = rows.map((row) => {
    if (!isObject(row) || !Array.isArray(row.features)) return row;
    // A feature moved to another level leaves its only row
    const kept = row.features.filter((key: unknown) => {
      const feature = features.find((entry) => entry.key === key);
      const at = listed(String(key));
      return !feature || at.includes(feature.level) || at.length > 1;
    });
    const added = features.filter((feature) => feature.level === row.level && !listed(feature.key).includes(row.level)).map((feature) => feature.key);
    return { ...row, features: [...kept, ...added] };
  });
  return { ...data, levels };
}

export interface DataReference {
  kind: ContentKind;
  ref: string;
}

/** What the picks of a choice's `from` are, where they are content */
const FROM_KINDS: Readonly<Record<string, ContentKind>> = { language: 'language', feat: 'feat', cantrip: 'spell', spell: 'spell', 'weapon-mastery': 'item' };

/** Every content reference inside data with effects (parsed data only) */
export function referencesOf(data: unknown): DataReference[] {
  const found = new Map<string, DataReference>();
  const add = (kind: ContentKind, value: unknown) => {
    if (typeof value === 'string') found.set(`${kind} ${value}`, { kind, ref: value });
  };
  const addAll = (kind: ContentKind, value: unknown) => {
    if (Array.isArray(value)) value.forEach((entry) => add(kind, entry));
  };
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!isObject(value)) return;
    if (value.type === 'proficiency') {
      addAll('item', value.tools);
      addAll('language', value.languages);
    }
    if (value.type === 'choice' && typeof value.choose === 'string') {
      const kind = FROM_KINDS[value.choose];
      if (kind) addAll(kind, value.from);
    }
    if (value.type === 'gift' && Array.isArray(value.items)) for (const item of value.items) if (isObject(item)) add('item', item.ref);
    add('class', value.class);
    add('class', value.spellList);
    add('spell', value.spell);
    add('item', value.item);
    add('feat', value.feat);
    addAll('feat', value.feats);
    addAll('item', value.fixed);
    Object.values(value).forEach(walk);
  };
  walk(data);
  return [...found.values()];
}

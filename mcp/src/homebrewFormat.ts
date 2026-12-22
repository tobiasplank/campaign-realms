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

export const FORMAT_KINDS = ['background', 'feat', 'species', 'language', 'spell', 'item', 'creature'] as const;
export type FormatKind = (typeof FORMAT_KINDS)[number];

const REFS = `References inside data name SRD entries by slug (srd_search) and the campaign's own by the reference homebrew_list and homebrew_create show, e.g. "campaign:<id>@1". Create what an entry needs first (the feat before its background). Texts inside data are objects by language with the language of the call, e.g. {"en": "..."}. Keys are short slugs in small letters with hyphens, unique within their list. Distances are feet, weights pounds, prices copper pieces.`;

const GRANTS = `Effects ("grants", lists of objects; every effect may carry "at": {"from": level, "to": level}):
- {"type":"proficiency","skills":["stealth"],"tools":["herbalism-kit"],"armor":["light"],"weapons":["martial"],"languages":["elvish"]} (only the lists that apply)
- {"type":"ability-bonus","abilities":{"dex":2,"int":1}} fixed ability score increases; on a species they replace the background's increases. Optional "maximum" (default 20)
- {"type":"hit-points","perLevel":2} or {"type":"hit-points","amount":5}
- {"type":"initiative-proficiency"}, {"type":"resistance","damageTypes":["fire"]}, {"type":"save-proficiency","abilities":["wis"]}
- {"type":"armor-class","bonus":1,"requiresArmor":false}, {"type":"unarmored-defense","abilities":["con"],"allowShield":true}
- {"type":"speed","bonus":10,"equalModes":["climb"],"noHeavyArmor":false}, {"type":"sense","sense":"darkvision","range":60}
- {"type":"roll-mode","mode":"advantage","on":"save","against":["charmed"]}; "on" is check, skill (with "skills"), save (with "abilities" or "against"), attack or initiative
- {"type":"cast-spells","spells":[{"level":1,"spell":"misty-step","free":1}]} spells the character may cast; "free" counts casts without a slot per Long Rest or is "proficiency". {"type":"prepared-spells", ...} the same, always prepared
- {"type":"uses","key":"second-chance","name":{"en":"Second Chance"},"amount":"proficiency","recharge":"long"}; recharge is short, short-one or long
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
} as const satisfies Record<Exclude<FormatKind, 'item' | 'creature'>, object>;

/** Example data per kind, for the tests as well */
export const FORMAT_EXAMPLES: Readonly<Partial<Record<FormatKind, object>>> = EXAMPLES;

const NOTES: Record<FormatKind, string> = {
  background: 'A background names three abilities it may increase, one feat ("feat") or a choice ("featChoice": {"feats": [...], "category": "origin"}), its skills, tools (fixed ones and choices of groups such as artisan-tools, musical-instrument, gaming-set) and starting equipment options with coins in copper.',
  feat: `A feat has a "category" (origin, general, fighting-style, epic-boon), "repeatable", optional "prerequisite" ({"level","abilities","minimumScore"}), "benefits" (${FEATURE}) and "grants" for the whole feat.`,
  species: `A species has "traits" (${FEATURE}). Lineages or ancestries are "options" of a trait: trait key to at least two options, each with key, name and optionally description, resistance, darkvision, speed, spells and grants. When the species brings increases the player chooses (a choice of ability-increase), set "ownAbilityIncreases": true so the background's increases do not come on top.`,
  language: 'A language has a "rarity" (standard or rare) and optionally "script" and "dialects".',
  spell: 'A spell has rules texts for casting time, range and duration, flags and components ("material" as a text when M is listed). "classes" are the spell lists it belongs to. "facts" are the numbers of the spell card: attack (melee, ranged), save, damage, heal ({"dice","modifier"}), conditions, higher (more dice per slot level).',
  item: 'Items differ a lot by type: read a similar SRD item with srd_entry (for example longsword, chain-mail or a magic item) and use it as "template".',
  creature: 'Creatures are stat blocks: read a similar SRD monster with srd_entry and use it as "template".',
};

/** The format of one kind as the model reads it */
export function formatText(kind: FormatKind): string {
  const example = FORMAT_EXAMPLES[kind];
  const effects = kind === 'background' || kind === 'feat' || kind === 'species' ? GRANTS : null;
  return [`# Data of a ${kind}`, NOTES[kind], REFS, example ? `Example (invented):\n${JSON.stringify(example)}` : null, effects].filter((part) => part !== null).join('\n\n');
}

const KEYS: Partial<Record<FormatKind, readonly string[]>> = {
  background: ['abilityScores', 'feat', 'featChoice', 'skills', 'tools', 'startingEquipment', 'grants'],
  feat: ['category', 'repeatable', 'prerequisite', 'variants', 'benefits', 'grants', 'levelUpSwaps'],
  species: ['edition', 'creatureType', 'sizes', 'height', 'speed', 'darkvision', 'traits', 'options', 'restOptions', 'spellcastingAbilities', 'ownAbilityIncreases'],
};
const FEATURE_KEYS = ['key', 'level', 'name', 'description', 'grants'];

/** Fields of the entry and its traits or benefits that mean nothing */
export function unknownKeys(kind: FormatKind, data: PlainObject): string[] {
  const allowed = KEYS[kind];
  if (!allowed) return [];
  const found = Object.keys(data).filter((key) => !allowed.includes(key));
  for (const list of ['traits', 'benefits']) {
    const features = data[list];
    if (!Array.isArray(features)) continue;
    features.forEach((feature: unknown, index) => {
      if (isObject(feature)) found.push(...Object.keys(feature).filter((key) => !FEATURE_KEYS.includes(key)).map((key) => `${list}[${index}].${key}`));
    });
  }
  return found;
}

export interface DataReference {
  kind: ContentKind;
  ref: string;
}

/** What the picks of a choice's `from` are, where they are content */
const FROM_KINDS: Readonly<Record<string, ContentKind>> = { language: 'language', feat: 'feat', cantrip: 'spell', spell: 'spell', 'weapon-mastery': 'item' };

/** Every content reference inside the data of a background, feat or species (parsed data only) */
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

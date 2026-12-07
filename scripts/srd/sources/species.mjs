// @ts-check
/**
 * Species of SRD 5.2.1 (chapter "Character Origins", EN pages 84 to 86).
 *
 * Trait descriptions are extracted by build.mjs from the run-in paragraphs
 * ("**Darkvision.** ..." / "**Dunkelsicht:** ..."). The German PDF sorts
 * traits alphabetically, so traits are matched by name. Options that appear
 * as run-in paragraphs (gnomish lineages, giant ancestries) get their
 * descriptions the same way; options from tables (draconic ancestors, elven
 * lineages, fiendish legacies) carry the Level 1 table text here.
 */
import { t } from './common.mjs';

/** @typedef {import('./common.mjs').Text} Text */
/**
 * @typedef {object} TraitSource
 * @property {string} key
 * @property {Text} name
 * @property {number} [level]  character level the trait starts at (default 1)
 */
/**
 * @typedef {object} OptionSource
 * @property {string} key
 * @property {Text} name
 * @property {Text} [runIn]       run-in heading in the PDF if it differs from the name
 * @property {Text} [description] for options from tables
 * @property {Record<string, unknown>} [data]
 */
/**
 * @typedef {object} SpeciesSource
 * @property {string} slug
 * @property {Text} name
 * @property {TraitSource[]} traits
 * @property {Record<string, OptionSource[]>} [options]
 * @property {Record<string, unknown>} data
 */

const darkvision = { key: 'darkvision', name: t('Darkvision', 'Dunkelsicht') };
const castingAbilities = ['int', 'wis', 'cha'];

/**
 * Lineage and legacy spells: a cantrip at level 1, then spells at levels 3
 * and 5 that are cast once per Long Rest without a spell slot
 * @param {string} l1 @param {string} l3 @param {string} l5
 */
const spells = (l1, l3, l5) => [
  { level: 1, spell: l1 },
  { level: 3, spell: l3, free: 1 },
  { level: 5, spell: l5, free: 1 },
];

/** Draconic Ancestors table: EN, DE, damage type */
const DRAGONS = /** @type {const} */ ([
  ['Black', 'Schwarz', 'acid'],
  ['Blue', 'Blau', 'lightning'],
  ['Brass', 'Messing', 'fire'],
  ['Bronze', 'Bronze', 'lightning'],
  ['Copper', 'Kupfer', 'acid'],
  ['Gold', 'Gold', 'fire'],
  ['Green', 'Grün', 'poison'],
  ['Red', 'Rot', 'fire'],
  ['Silver', 'Silber', 'cold'],
  ['White', 'Weiß', 'cold'],
]);

/** @type {SpeciesSource[]} */
export const SPECIES = [
  {
    slug: 'dragonborn',
    name: t('Dragonborn', 'Drachenblütiger'),
    data: {
      creatureType: 'humanoid',
      sizes: ['medium'],
      height: t('about 5–7 feet tall', '150–210 cm'),
      speed: 30,
      darkvision: 60,
    },
    traits: [
      { key: 'draconic-ancestry', name: t('Draconic Ancestry', 'Drakonische Abstammung') },
      { key: 'breath-weapon', name: t('Breath Weapon', 'Odemwaffe') },
      { key: 'damage-resistance', name: t('Damage Resistance', 'Schadensresistenz') },
      darkvision,
      { key: 'draconic-flight', name: t('Draconic Flight', 'Drakonischer Flug'), level: 5 },
    ],
    options: {
      'draconic-ancestry': DRAGONS.map(([en, de, damageType]) => ({
        key: en.toLowerCase(),
        name: t(en, de),
        data: { damageType, resistance: damageType },
      })),
    },
  },
  {
    slug: 'dwarf',
    name: t('Dwarf', 'Zwerg'),
    data: {
      creatureType: 'humanoid',
      sizes: ['medium'],
      height: t('about 4–5 feet tall', '120–150 cm'),
      speed: 30,
      darkvision: 120,
    },
    traits: [
      darkvision,
      { key: 'dwarven-resilience', name: t('Dwarven Resilience', 'Zwergische Unverwüstlichkeit') },
      { key: 'dwarven-toughness', name: t('Dwarven Toughness', 'Zwergische Zähigkeit') },
      { key: 'stonecunning', name: t('Stonecunning', 'Steingespür') },
    ],
  },
  {
    slug: 'elf',
    name: t('Elf', 'Elf'),
    data: {
      creatureType: 'humanoid',
      sizes: ['medium'],
      height: t('about 5–6 feet tall', '150–180 cm'),
      speed: 30,
      darkvision: 60,
      spellcastingAbilities: castingAbilities,
    },
    traits: [
      darkvision,
      { key: 'elven-lineage', name: t('Elven Lineage', 'Elfische Abstammung') },
      { key: 'fey-ancestry', name: t('Fey Ancestry', 'Feenblut') },
      { key: 'keen-senses', name: t('Keen Senses', 'Scharfe Sinne') },
      { key: 'trance', name: t('Trance', 'Trance') },
    ],
    options: {
      'elven-lineage': [
        {
          key: 'drow',
          name: t('Drow', 'Drow'),
          description: t(
            'The range of your Darkvision increases to 120 feet. You also know the *Dancing Lights* cantrip.',
            'Die Reichweite deiner Dunkelsicht ist auf 36 Meter erhöht. Außerdem kennst du den Zaubertrick *Tanzende Lichter*.',
          ),
          data: { darkvision: 120, spells: spells('dancing-lights', 'faerie-fire', 'darkness') },
        },
        {
          key: 'high-elf',
          name: t('High Elf', 'Hochelf'),
          description: t(
            'You know the *Prestidigitation* cantrip. Whenever you finish a Long Rest, you can replace that cantrip with a different cantrip from the Wizard spell list.',
            'Du kennst den Zaubertrick *Taschenspielerei*. Wann immer du eine lange Rast beendest, kannst du diesen Zaubertrick durch einen anderen Zaubertrick von der Zauberliste des Magiers ersetzen.',
          ),
          data: { spells: [{ level: 1, spell: 'prestidigitation', restSwap: 'wizard' }, ...spells('prestidigitation', 'detect-magic', 'misty-step').slice(1)] },
        },
        {
          key: 'wood-elf',
          name: t('Wood Elf', 'Waldelf'),
          description: t(
            'Your Speed increases to 35 feet. You also know the *Druidcraft* cantrip.',
            'Deine Bewegungsrate ist auf zehn Meter erhöht. Außerdem kennst du den Zaubertrick *Druidenkunst*.',
          ),
          data: { speed: 35, spells: spells('druidcraft', 'longstrider', 'pass-without-trace') },
        },
      ],
    },
  },
  {
    slug: 'gnome',
    name: t('Gnome', 'Gnom'),
    data: {
      creatureType: 'humanoid',
      sizes: ['small'],
      height: t('about 3–4 feet tall', '90–120 cm'),
      speed: 30,
      darkvision: 60,
      spellcastingAbilities: castingAbilities,
    },
    traits: [
      darkvision,
      { key: 'gnomish-cunning', name: t('Gnomish Cunning', 'Gnomische Gerissenheit') },
      { key: 'gnomish-lineage', name: t('Gnomish Lineage', 'Gnomische Abstammung') },
    ],
    options: {
      'gnomish-lineage': [
        {
          key: 'forest-gnome',
          name: t('Forest Gnome', 'Waldgnom'),
          data: { spells: [{ level: 1, spell: 'minor-illusion' }, { level: 1, spell: 'speak-with-animals', free: 'proficiency' }] },
        },
        {
          key: 'rock-gnome',
          name: t('Rock Gnome', 'Felsengnom'),
          data: { spells: [{ level: 1, spell: 'mending' }, { level: 1, spell: 'prestidigitation' }] },
        },
      ],
    },
  },
  {
    slug: 'goliath',
    name: t('Goliath', 'Goliath'),
    data: {
      creatureType: 'humanoid',
      sizes: ['medium'],
      height: t('about 7–8 feet tall', '210–240 cm'),
      speed: 35,
    },
    traits: [
      { key: 'giant-ancestry', name: t('Giant Ancestry', 'Riesische Abstammung') },
      { key: 'large-form', name: t('Large Form', 'Große Gestalt'), level: 5 },
      { key: 'powerful-build', name: t('Powerful Build', 'Kräftiger Körperbau') },
    ],
    options: {
      'giant-ancestry': [
        {
          key: 'clouds-jaunt',
          name: t('Cloud’s Jaunt', 'Wolkensprung'),
          runIn: t('Cloud’s Jaunt (Cloud Giant)', 'Wolkensprung (Wolkenriese)'),
        },
        {
          key: 'fires-burn',
          name: t('Fire’s Burn', 'Feuersbrunst'),
          runIn: t('Fire’s Burn (Fire Giant)', 'Feuersbrunst (Feuerriese)'),
        },
        {
          key: 'frosts-chill',
          name: t('Frost’s Chill', 'Eiseskälte'),
          runIn: t('Frost’s Chill (Frost Giant)', 'Eiseskälte (Frostriese)'),
        },
        {
          key: 'hills-tumble',
          name: t('Hill’s Tumble', 'Hügelsturz'),
          runIn: t('Hill’s Tumble (Hill Giant)', 'Hügelsturz (Hügelriese)'),
        },
        {
          key: 'stones-endurance',
          name: t('Stone’s Endurance', 'Felsenfestigkeit'),
          runIn: t('Stone’s Endurance (Stone Giant)', 'Felsenfestigkeit (Steinriese)'),
        },
        {
          key: 'storms-thunder',
          name: t('Storm’s Thunder', 'Sturmdonner'),
          runIn: t('Storm’s Thunder (Storm Giant)', 'Sturmdonner (Sturmriese)'),
        },
      ],
    },
  },
  {
    slug: 'halfling',
    name: t('Halfling', 'Halbling'),
    data: {
      creatureType: 'humanoid',
      sizes: ['small'],
      height: t('about 2–3 feet tall', '60–90 cm'),
      speed: 30,
    },
    traits: [
      { key: 'brave', name: t('Brave', 'Tapferkeit') },
      { key: 'halfling-nimbleness', name: t('Halfling Nimbleness', 'Halblingsgewandtheit') },
      { key: 'luck', name: t('Luck', 'Halblingsglück') },
      { key: 'naturally-stealthy', name: t('Naturally Stealthy', 'Angeborene Verstohlenheit') },
    ],
  },
  {
    slug: 'human',
    name: t('Human', 'Mensch'),
    data: {
      creatureType: 'humanoid',
      sizes: ['medium', 'small'],
      height: t('Medium (about 4–7 feet tall) or Small (about 2–4 feet tall)', 'Mittelgroß (120–210 cm) oder klein (60–120 cm)'),
      speed: 30,
    },
    traits: [
      { key: 'resourceful', name: t('Resourceful', 'Einfallsreich') },
      { key: 'skillful', name: t('Skillful', 'Geschickt') },
      { key: 'versatile', name: t('Versatile', 'Vielseitig') },
    ],
  },
  {
    slug: 'orc',
    name: t('Orc', 'Ork'),
    data: {
      creatureType: 'humanoid',
      sizes: ['medium'],
      height: t('about 6–7 feet tall', '180–210 cm'),
      speed: 30,
      darkvision: 120,
    },
    traits: [
      { key: 'adrenaline-rush', name: t('Adrenaline Rush', 'Adrenalinrausch') },
      darkvision,
      { key: 'relentless-endurance', name: t('Relentless Endurance', 'Durchhaltevermögen') },
    ],
  },
  {
    slug: 'tiefling',
    name: t('Tiefling', 'Tiefling'),
    data: {
      creatureType: 'humanoid',
      sizes: ['medium', 'small'],
      height: t('Medium (about 4–7 feet tall) or Small (about 3–4 feet tall)', 'Mittelgroß (120–210 cm) oder klein (90–120 cm)'),
      speed: 30,
      darkvision: 60,
      spellcastingAbilities: castingAbilities,
    },
    traits: [
      darkvision,
      { key: 'fiendish-legacy', name: t('Fiendish Legacy', 'Unholdisches Erbe') },
      { key: 'otherworldly-presence', name: t('Otherworldly Presence', 'Außerweltliche Präsenz') },
    ],
    options: {
      'fiendish-legacy': [
        {
          key: 'abyssal',
          name: t('Abyssal', 'Abyssisch'),
          description: t(
            'You have Resistance to Poison damage. You also know the *Poison Spray* cantrip.',
            'Du bist gegen Giftschaden resistent. Außerdem kennst du den Zaubertrick *Gift versprühen*.',
          ),
          data: { resistance: 'poison', spells: spells('poison-spray', 'ray-of-sickness', 'hold-person') },
        },
        {
          key: 'chthonic',
          name: t('Chthonic', 'Chthonisch'),
          description: t(
            'You have Resistance to Necrotic damage. You also know the *Chill Touch* cantrip.',
            'Du bist gegen nekrotischen Schaden resistent. Außerdem kennst du den Zaubertrick *Kalte Hand*.',
          ),
          data: { resistance: 'necrotic', spells: spells('chill-touch', 'false-life', 'ray-of-enfeeblement') },
        },
        {
          key: 'infernal',
          name: t('Infernal', 'Infernalisch'),
          description: t(
            'You have Resistance to Fire damage. You also know the *Fire Bolt* cantrip.',
            'Du bist gegen Feuerschaden resistent. Außerdem kennst du den Zaubertrick *Feuerpfeil*.',
          ),
          data: { resistance: 'fire', spells: spells('fire-bolt', 'hellish-rebuke', 'darkness') },
        },
      ],
    },
  },
];

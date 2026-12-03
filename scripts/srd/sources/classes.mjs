// @ts-check
/**
 * Classes of SRD 5.2.1 up to level 3 (subclasses follow in phase 9).
 *
 * Mechanics come from the "Core <Class> Traits" and "<Class> Features" tables
 * (EN pages 28 to 79). Feature descriptions are extracted from the PDFs by
 * build.mjs from the h5 headings "Level N: <name>" / "N. Stufe: <name>"; the
 * German PDF sorts features within a level alphabetically, so features are
 * matched by name, never by position.
 */
import { gp, proficiencyBonus, t } from './common.mjs';

/** @typedef {import('./common.mjs').Text} Text */

/**
 * @typedef {object} FeatureSource
 * @property {string} key
 * @property {number} level
 * @property {Text} name
 */

/**
 * @typedef {object} ClassSource
 * @property {string} slug
 * @property {Text} name
 * @property {FeatureSource[]} features
 * @property {Record<string, unknown>} data  everything but `features` and `levels`
 * @property {Record<number, Record<string, unknown>>} levels  per level: counters, spell progression
 */

/** @param {string} item @param {number} [quantity] @param {Text} [note] */
const item = (item, quantity = 1, note) => ({ item, quantity, ...(note ? { note } : {}) });
/** @param {string[]} groups @param {boolean} [matchesToolChoice] */
const anyOf = (groups, matchesToolChoice) => ({ groups, quantity: 1, ...(matchesToolChoice ? { matchesToolChoice } : {}) });
/** @param {string} key @param {number} coins */
const goldOnly = (key, coins) => ({ key, items: [], coins });
/** @param {Record<string, number>} values */
const array = ({ str, dex, con, int, wis, cha }) => ({ str, dex, con, int, wis, cha });
const noTools = { fixed: [], choices: [] };

/** @type {ClassSource[]} */
export const CLASSES = [
  {
    slug: 'barbarian',
    name: t('Barbarian', 'Barbar'),
    data: {
      hitDie: 12,
      primaryAbilities: { mode: 'all', abilities: ['str'] },
      savingThrows: ['str', 'con'],
      skills: { count: 2, from: ['animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'] },
      weapons: { categories: ['simple', 'martial'] },
      armor: ['light', 'medium', 'shield'],
      tools: noTools,
      startingEquipment: [
        { key: 'a', items: [item('greataxe'), item('handaxe', 4), item('explorers-pack')], coins: gp(15) },
        goldOnly('b', gp(75)),
      ],
      standardArray: array({ str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 }),
      subclassLevel: 3,
      counters: [
        { key: 'rages', name: t('Rages', 'Kampfrausch-Anzahl') },
        { key: 'rage-damage', name: t('Rage Damage', 'Kampfrausch-Schaden') },
        { key: 'weapon-mastery', name: t('Weapon Mastery', 'Waffenbeherrschung') },
      ],
    },
    features: [
      { key: 'rage', level: 1, name: t('Rage', 'Kampfrausch') },
      { key: 'unarmored-defense', level: 1, name: t('Unarmored Defense', 'Ungerüstete Verteidigung') },
      { key: 'weapon-mastery', level: 1, name: t('Weapon Mastery', 'Waffenbeherrschung') },
      { key: 'danger-sense', level: 2, name: t('Danger Sense', 'Gefahrengespür') },
      { key: 'reckless-attack', level: 2, name: t('Reckless Attack', 'Rücksichtsloser Angriff') },
      { key: 'barbarian-subclass', level: 3, name: t('Barbarian Subclass', 'Barbaren-Unterklasse') },
      { key: 'primal-knowledge', level: 3, name: t('Primal Knowledge', 'Urwissen') },
    ],
    levels: {
      1: { counters: { rages: 2, 'rage-damage': 2, 'weapon-mastery': 2 } },
      2: { counters: { rages: 2, 'rage-damage': 2, 'weapon-mastery': 2 } },
      3: { counters: { rages: 3, 'rage-damage': 2, 'weapon-mastery': 2 } },
    },
  },
  {
    slug: 'bard',
    name: t('Bard', 'Barde'),
    data: {
      hitDie: 8,
      primaryAbilities: { mode: 'all', abilities: ['cha'] },
      savingThrows: ['dex', 'cha'],
      skills: {
        count: 3,
        from: [
          'acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation',
          'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion',
          'sleight-of-hand', 'stealth', 'survival',
        ],
      },
      weapons: { categories: ['simple'] },
      armor: ['light'],
      tools: { fixed: [], choices: [{ count: 3, groups: ['musical-instrument'] }] },
      startingEquipment: [
        {
          key: 'a',
          items: [item('leather-armor'), item('dagger', 2), anyOf(['musical-instrument']), item('entertainers-pack')],
          coins: gp(19),
        },
        goldOnly('b', gp(90)),
      ],
      standardArray: array({ str: 8, dex: 14, con: 12, int: 13, wis: 10, cha: 15 }),
      spellcasting: { ability: 'cha', kind: 'prepared', focus: 'musical-instrument' },
      subclassLevel: 3,
      counters: [{ key: 'bardic-die', name: t('Bardic Die', 'Bardenwürfel') }],
    },
    features: [
      { key: 'bardic-inspiration', level: 1, name: t('Bardic Inspiration', 'Bardische Inspiration') },
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'expertise', level: 2, name: t('Expertise', 'Expertise') },
      { key: 'jack-of-all-trades', level: 2, name: t('Jack of All Trades', 'Alleskönner') },
      { key: 'bard-subclass', level: 3, name: t('Bard Subclass', 'Barden-Unterklasse') },
    ],
    levels: {
      1: { counters: { 'bardic-die': 'd6' }, cantrips: 2, preparedSpells: 4, spellSlots: [2] },
      2: { counters: { 'bardic-die': 'd6' }, cantrips: 2, preparedSpells: 5, spellSlots: [3] },
      3: { counters: { 'bardic-die': 'd6' }, cantrips: 2, preparedSpells: 6, spellSlots: [4, 2] },
    },
  },
  {
    slug: 'cleric',
    name: t('Cleric', 'Kleriker'),
    data: {
      hitDie: 8,
      primaryAbilities: { mode: 'all', abilities: ['wis'] },
      savingThrows: ['wis', 'cha'],
      skills: { count: 2, from: ['history', 'insight', 'medicine', 'persuasion', 'religion'] },
      weapons: { categories: ['simple'] },
      armor: ['light', 'medium', 'shield'],
      tools: noTools,
      startingEquipment: [
        {
          key: 'a',
          items: [item('chain-shirt'), item('shield'), item('mace'), anyOf(['holy-symbol']), item('priests-pack')],
          coins: gp(7),
        },
        goldOnly('b', gp(110)),
      ],
      standardArray: array({ str: 14, dex: 8, con: 13, int: 10, wis: 15, cha: 12 }),
      spellcasting: { ability: 'wis', kind: 'prepared', focus: 'holy-symbol' },
      subclassLevel: 3,
      counters: [{ key: 'channel-divinity', name: t('Channel Divinity', 'Göttliche Macht fokussieren') }],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'divine-order', level: 1, name: t('Divine Order', 'Göttliche Ordnung') },
      { key: 'channel-divinity', level: 2, name: t('Channel Divinity', 'Göttliche Macht fokussieren') },
      { key: 'cleric-subclass', level: 3, name: t('Cleric Subclass', 'Kleriker-Unterklasse') },
    ],
    levels: {
      1: { cantrips: 3, preparedSpells: 4, spellSlots: [2] },
      2: { counters: { 'channel-divinity': 2 }, cantrips: 3, preparedSpells: 5, spellSlots: [3] },
      3: { counters: { 'channel-divinity': 2 }, cantrips: 3, preparedSpells: 6, spellSlots: [4, 2] },
    },
  },
  {
    slug: 'druid',
    name: t('Druid', 'Druide'),
    data: {
      hitDie: 8,
      primaryAbilities: { mode: 'all', abilities: ['wis'] },
      savingThrows: ['int', 'wis'],
      skills: {
        count: 2,
        from: ['animal-handling', 'arcana', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival'],
      },
      weapons: { categories: ['simple'] },
      armor: ['light', 'shield'],
      tools: { fixed: ['herbalism-kit'], choices: [] },
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('leather-armor'),
            item('shield'),
            item('sickle'),
            item('wooden-staff'),
            item('explorers-pack'),
            item('herbalism-kit'),
          ],
          coins: gp(9),
        },
        goldOnly('b', gp(50)),
      ],
      standardArray: array({ str: 8, dex: 12, con: 14, int: 13, wis: 15, cha: 10 }),
      spellcasting: { ability: 'wis', kind: 'prepared', focus: 'druidic-focus' },
      subclassLevel: 3,
      counters: [{ key: 'wild-shape', name: t('Wild Shape', 'Tiergestalt') }],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'druidic', level: 1, name: t('Druidic', 'Druidisch') },
      { key: 'primal-order', level: 1, name: t('Primal Order', 'Urtümliche Ordnung') },
      { key: 'wild-shape', level: 2, name: t('Wild Shape', 'Tiergestalt') },
      { key: 'wild-companion', level: 2, name: t('Wild Companion', 'Wilder Gefährte') },
      { key: 'druid-subclass', level: 3, name: t('Druid Subclass', 'Druiden-Unterklasse') },
    ],
    levels: {
      1: { cantrips: 2, preparedSpells: 4, spellSlots: [2] },
      2: { counters: { 'wild-shape': 2 }, cantrips: 2, preparedSpells: 5, spellSlots: [3] },
      3: { counters: { 'wild-shape': 2 }, cantrips: 2, preparedSpells: 6, spellSlots: [4, 2] },
    },
  },
  {
    slug: 'fighter',
    name: t('Fighter', 'Kämpfer'),
    data: {
      hitDie: 10,
      primaryAbilities: { mode: 'any', abilities: ['str', 'dex'] },
      savingThrows: ['str', 'con'],
      skills: {
        count: 2,
        from: [
          'acrobatics', 'animal-handling', 'athletics', 'history', 'insight', 'intimidation', 'persuasion',
          'perception', 'survival',
        ],
      },
      weapons: { categories: ['simple', 'martial'] },
      armor: ['light', 'medium', 'heavy', 'shield'],
      tools: noTools,
      startingEquipment: [
        {
          key: 'a',
          items: [item('chain-mail'), item('greatsword'), item('flail'), item('javelin', 8), item('dungeoneers-pack')],
          coins: gp(4),
        },
        {
          key: 'b',
          items: [
            item('studded-leather-armor'),
            item('scimitar'),
            item('shortsword'),
            item('longbow'),
            item('arrows'),
            item('quiver'),
            item('dungeoneers-pack'),
          ],
          coins: gp(11),
        },
        goldOnly('c', gp(155)),
      ],
      standardArray: array({ str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 }),
      subclassLevel: 3,
      counters: [
        { key: 'second-wind', name: t('Second Wind', 'Durchschnaufen') },
        { key: 'weapon-mastery', name: t('Weapon Mastery', 'Waffenbeherrschung') },
      ],
    },
    features: [
      { key: 'fighting-style', level: 1, name: t('Fighting Style', 'Kampfstil') },
      { key: 'second-wind', level: 1, name: t('Second Wind', 'Durchschnaufen') },
      { key: 'weapon-mastery', level: 1, name: t('Weapon Mastery', 'Waffenbeherrschung') },
      { key: 'action-surge', level: 2, name: t('Action Surge', 'Tatendrang') },
      { key: 'tactical-mind', level: 2, name: t('Tactical Mind', 'Taktisches Verständnis') },
      { key: 'fighter-subclass', level: 3, name: t('Fighter Subclass', 'Kämpfer-Unterklasse') },
    ],
    levels: {
      1: { counters: { 'second-wind': 2, 'weapon-mastery': 3 } },
      2: { counters: { 'second-wind': 2, 'weapon-mastery': 3 } },
      3: { counters: { 'second-wind': 2, 'weapon-mastery': 3 } },
    },
  },
  {
    slug: 'monk',
    name: t('Monk', 'Mönch'),
    data: {
      hitDie: 8,
      primaryAbilities: { mode: 'all', abilities: ['dex', 'wis'] },
      savingThrows: ['str', 'dex'],
      skills: { count: 2, from: ['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth'] },
      weapons: { categories: ['simple'], martialWithAnyProperty: ['light'] },
      armor: [],
      tools: { fixed: [], choices: [{ count: 1, groups: ['artisan-tools', 'musical-instrument'] }] },
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('spear'),
            item('dagger', 5),
            anyOf(['artisan-tools', 'musical-instrument'], true),
            item('explorers-pack'),
          ],
          coins: gp(11),
        },
        goldOnly('b', gp(50)),
      ],
      standardArray: array({ str: 12, dex: 15, con: 13, int: 10, wis: 14, cha: 8 }),
      subclassLevel: 3,
      counters: [
        { key: 'martial-arts', name: t('Martial Arts', 'Kampfkünste') },
        { key: 'focus-points', name: t('Focus Points', 'Fokuspunkte') },
        { key: 'unarmored-movement', name: t('Unarmored Movement', 'Ungerüstete Bewegung') },
      ],
    },
    features: [
      { key: 'martial-arts', level: 1, name: t('Martial Arts', 'Kampfkünste') },
      { key: 'unarmored-defense', level: 1, name: t('Unarmored Defense', 'Ungerüstete Verteidigung') },
      { key: 'monks-focus', level: 2, name: t('Monk’s Focus', 'Mönchsfokus') },
      { key: 'unarmored-movement', level: 2, name: t('Unarmored Movement', 'Ungerüstete Bewegung') },
      { key: 'uncanny-metabolism', level: 2, name: t('Uncanny Metabolism', 'Unglaublicher Stoffwechsel') },
      { key: 'deflect-attacks', level: 3, name: t('Deflect Attacks', 'Angriffe umleiten') },
      { key: 'monk-subclass', level: 3, name: t('Monk Subclass', 'Mönch-Unterklasse') },
    ],
    levels: {
      1: { counters: { 'martial-arts': '1d6' } },
      2: { counters: { 'martial-arts': '1d6', 'focus-points': 2, 'unarmored-movement': 10 } },
      3: { counters: { 'martial-arts': '1d6', 'focus-points': 3, 'unarmored-movement': 10 } },
    },
  },
  {
    slug: 'paladin',
    name: t('Paladin', 'Paladin'),
    data: {
      hitDie: 10,
      primaryAbilities: { mode: 'all', abilities: ['str', 'cha'] },
      savingThrows: ['wis', 'cha'],
      skills: { count: 2, from: ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion'] },
      weapons: { categories: ['simple', 'martial'] },
      armor: ['light', 'medium', 'heavy', 'shield'],
      tools: noTools,
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('chain-mail'),
            item('shield'),
            item('longsword'),
            item('javelin', 6),
            anyOf(['holy-symbol']),
            item('priests-pack'),
          ],
          coins: gp(9),
        },
        goldOnly('b', gp(150)),
      ],
      standardArray: array({ str: 15, dex: 10, con: 13, int: 8, wis: 12, cha: 14 }),
      spellcasting: { ability: 'cha', kind: 'prepared', focus: 'holy-symbol' },
      subclassLevel: 3,
      counters: [{ key: 'channel-divinity', name: t('Channel Divinity', 'Göttliche Macht fokussieren') }],
    },
    features: [
      { key: 'lay-on-hands', level: 1, name: t('Lay On Hands', 'Handauflegen') },
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'weapon-mastery', level: 1, name: t('Weapon Mastery', 'Waffenbeherrschung') },
      { key: 'fighting-style', level: 2, name: t('Fighting Style', 'Kampfstil') },
      { key: 'paladins-smite', level: 2, name: t('Paladin’s Smite', 'Paladin-Niederstrecken') },
      { key: 'channel-divinity', level: 3, name: t('Channel Divinity', 'Göttliche Macht fokussieren') },
      { key: 'paladin-subclass', level: 3, name: t('Paladin Subclass', 'Paladin-Unterklasse') },
    ],
    levels: {
      1: { preparedSpells: 2, spellSlots: [2] },
      2: { preparedSpells: 3, spellSlots: [2] },
      3: { counters: { 'channel-divinity': 2 }, preparedSpells: 4, spellSlots: [3] },
    },
  },
  {
    slug: 'ranger',
    name: t('Ranger', 'Waldläufer'),
    data: {
      hitDie: 10,
      primaryAbilities: { mode: 'all', abilities: ['dex', 'wis'] },
      savingThrows: ['str', 'dex'],
      skills: {
        count: 3,
        from: ['animal-handling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival'],
      },
      weapons: { categories: ['simple', 'martial'] },
      armor: ['light', 'medium', 'shield'],
      tools: noTools,
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('studded-leather-armor'),
            item('scimitar'),
            item('shortsword'),
            item('longbow'),
            item('arrows'),
            item('quiver'),
            item('sprig-of-mistletoe'),
            item('explorers-pack'),
          ],
          coins: gp(7),
        },
        goldOnly('b', gp(150)),
      ],
      standardArray: array({ str: 12, dex: 15, con: 13, int: 8, wis: 14, cha: 10 }),
      spellcasting: { ability: 'wis', kind: 'prepared', focus: 'druidic-focus' },
      subclassLevel: 3,
      counters: [{ key: 'favored-enemy', name: t('Favored Enemy', 'Erzfeind') }],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'favored-enemy', level: 1, name: t('Favored Enemy', 'Erzfeind') },
      { key: 'weapon-mastery', level: 1, name: t('Weapon Mastery', 'Waffenbeherrschung') },
      { key: 'deft-explorer', level: 2, name: t('Deft Explorer', 'Geschickte Erkundung') },
      { key: 'fighting-style', level: 2, name: t('Fighting Style', 'Kampfstil') },
      { key: 'ranger-subclass', level: 3, name: t('Ranger Subclass', 'Waldläufer-Unterklasse') },
    ],
    levels: {
      1: { counters: { 'favored-enemy': 2 }, preparedSpells: 2, spellSlots: [2] },
      2: { counters: { 'favored-enemy': 2 }, preparedSpells: 3, spellSlots: [2] },
      3: { counters: { 'favored-enemy': 2 }, preparedSpells: 4, spellSlots: [3] },
    },
  },
  {
    slug: 'rogue',
    name: t('Rogue', 'Schurke'),
    data: {
      hitDie: 8,
      primaryAbilities: { mode: 'all', abilities: ['dex'] },
      savingThrows: ['dex', 'int'],
      skills: {
        count: 4,
        from: [
          'acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception',
          'persuasion', 'sleight-of-hand', 'stealth',
        ],
      },
      weapons: { categories: ['simple'], martialWithAnyProperty: ['finesse', 'light'] },
      armor: ['light'],
      tools: { fixed: ['thieves-tools'], choices: [] },
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('leather-armor'),
            item('dagger', 2),
            item('shortsword'),
            item('shortbow'),
            item('arrows'),
            item('quiver'),
            item('thieves-tools'),
            item('burglars-pack'),
          ],
          coins: gp(8),
        },
        goldOnly('b', gp(100)),
      ],
      standardArray: array({ str: 12, dex: 15, con: 13, int: 14, wis: 10, cha: 8 }),
      subclassLevel: 3,
      counters: [{ key: 'sneak-attack', name: t('Sneak Attack', 'Hinterhältiger Angriff') }],
    },
    features: [
      { key: 'expertise', level: 1, name: t('Expertise', 'Expertise') },
      { key: 'sneak-attack', level: 1, name: t('Sneak Attack', 'Hinterhältiger Angriff') },
      { key: 'thieves-cant', level: 1, name: t('Thieves’ Cant', 'Diebessprache') },
      { key: 'weapon-mastery', level: 1, name: t('Weapon Mastery', 'Waffenbeherrschung') },
      { key: 'cunning-action', level: 2, name: t('Cunning Action', 'Raffinierte Aktion') },
      { key: 'rogue-subclass', level: 3, name: t('Rogue Subclass', 'Schurken-Unterklasse') },
      { key: 'steady-aim', level: 3, name: t('Steady Aim', 'Zielsicher') },
    ],
    levels: {
      1: { counters: { 'sneak-attack': '1d6' } },
      2: { counters: { 'sneak-attack': '1d6' } },
      3: { counters: { 'sneak-attack': '2d6' } },
    },
  },
  {
    slug: 'sorcerer',
    name: t('Sorcerer', 'Zauberer'),
    data: {
      hitDie: 6,
      primaryAbilities: { mode: 'all', abilities: ['cha'] },
      savingThrows: ['con', 'cha'],
      skills: { count: 2, from: ['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion'] },
      weapons: { categories: ['simple'] },
      armor: [],
      tools: noTools,
      startingEquipment: [
        { key: 'a', items: [item('spear'), item('dagger', 2), item('crystal'), item('dungeoneers-pack')], coins: gp(28) },
        goldOnly('b', gp(50)),
      ],
      standardArray: array({ str: 10, dex: 13, con: 14, int: 8, wis: 12, cha: 15 }),
      spellcasting: { ability: 'cha', kind: 'prepared', focus: 'arcane-focus' },
      subclassLevel: 3,
      counters: [{ key: 'sorcery-points', name: t('Sorcery Points', 'Zaubereipunkte') }],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'innate-sorcery', level: 1, name: t('Innate Sorcery', 'Intuitive Zauberei') },
      { key: 'font-of-magic', level: 2, name: t('Font of Magic', 'Quelle der Magie') },
      { key: 'metamagic', level: 2, name: t('Metamagic', 'Metamagie') },
      { key: 'sorcerer-subclass', level: 3, name: t('Sorcerer Subclass', 'Zauberer-Unterklasse') },
    ],
    levels: {
      1: { cantrips: 4, preparedSpells: 2, spellSlots: [2] },
      2: { counters: { 'sorcery-points': 2 }, cantrips: 4, preparedSpells: 4, spellSlots: [3] },
      3: { counters: { 'sorcery-points': 3 }, cantrips: 4, preparedSpells: 6, spellSlots: [4, 2] },
    },
  },
  {
    slug: 'warlock',
    name: t('Warlock', 'Hexenmeister'),
    data: {
      hitDie: 8,
      primaryAbilities: { mode: 'all', abilities: ['cha'] },
      savingThrows: ['wis', 'cha'],
      skills: {
        count: 2,
        from: ['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion'],
      },
      weapons: { categories: ['simple'] },
      armor: ['light'],
      tools: noTools,
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('leather-armor'),
            item('sickle'),
            item('dagger', 2),
            item('orb'),
            item('book', 1, t('occult lore', 'okkulte Überlieferungen')),
            item('scholars-pack'),
          ],
          coins: gp(15),
        },
        goldOnly('b', gp(100)),
      ],
      standardArray: array({ str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 }),
      spellcasting: { ability: 'cha', kind: 'pact', focus: 'arcane-focus' },
      subclassLevel: 3,
      counters: [{ key: 'eldritch-invocations', name: t('Eldritch Invocations', 'Schauerliche Anrufungen') }],
    },
    features: [
      { key: 'eldritch-invocations', level: 1, name: t('Eldritch Invocations', 'Schauerliche Anrufungen') },
      { key: 'pact-magic', level: 1, name: t('Pact Magic', 'Paktmagie') },
      { key: 'magical-cunning', level: 2, name: t('Magical Cunning', 'Magische Raffinesse') },
      { key: 'warlock-subclass', level: 3, name: t('Warlock Subclass', 'Hexenmeister-Unterklasse') },
    ],
    levels: {
      1: { counters: { 'eldritch-invocations': 1 }, cantrips: 2, preparedSpells: 2, pactSlots: { count: 1, level: 1 } },
      2: { counters: { 'eldritch-invocations': 3 }, cantrips: 2, preparedSpells: 3, pactSlots: { count: 2, level: 1 } },
      3: { counters: { 'eldritch-invocations': 3 }, cantrips: 2, preparedSpells: 4, pactSlots: { count: 2, level: 2 } },
    },
  },
  {
    slug: 'wizard',
    name: t('Wizard', 'Magier'),
    data: {
      hitDie: 6,
      primaryAbilities: { mode: 'all', abilities: ['int'] },
      savingThrows: ['int', 'wis'],
      skills: { count: 2, from: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'nature', 'religion'] },
      weapons: { categories: ['simple'] },
      armor: [],
      tools: noTools,
      startingEquipment: [
        {
          key: 'a',
          items: [item('dagger', 2), item('staff'), item('robe'), item('spellbook'), item('scholars-pack')],
          coins: gp(5),
        },
        goldOnly('b', gp(55)),
      ],
      standardArray: array({ str: 8, dex: 12, con: 13, int: 15, wis: 14, cha: 10 }),
      spellcasting: { ability: 'int', kind: 'prepared', focus: 'arcane-focus' },
      subclassLevel: 3,
      counters: [],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'ritual-adept', level: 1, name: t('Ritual Adept', 'Ritual-Adept') },
      { key: 'arcane-recovery', level: 1, name: t('Arcane Recovery', 'Arkane Erholung') },
      { key: 'scholar', level: 2, name: t('Scholar', 'Gelehrter') },
      { key: 'wizard-subclass', level: 3, name: t('Wizard Subclass', 'Magier-Unterklasse') },
    ],
    levels: {
      1: { cantrips: 3, preparedSpells: 4, spellSlots: [2] },
      2: { cantrips: 3, preparedSpells: 5, spellSlots: [3] },
      3: { cantrips: 3, preparedSpells: 6, spellSlots: [4, 2] },
    },
  },
];

/** Highest class level covered by this import */
export const MAX_LEVEL = 3;

/**
 * Builds the `levels` array of a class: proficiency bonus and feature keys
 * per level, merged with the per-level values of the source.
 * @param {ClassSource} source
 */
export function classLevels(source) {
  return Array.from({ length: MAX_LEVEL }, (_, i) => {
    const level = i + 1;
    return {
      level,
      proficiencyBonus: proficiencyBonus(level),
      features: source.features.filter((f) => f.level === level).map((f) => f.key),
      ...source.levels[level],
    };
  });
}

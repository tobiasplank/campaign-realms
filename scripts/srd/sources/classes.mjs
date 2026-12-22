// @ts-check
/**
 * Classes of SRD 5.2.1, levels 1 to 20.
 *
 * Traits come from the "Core <Class> Traits" tables (EN pages 28 to 79);
 * `multiclass` lists what the "As a Multiclass Character" box grants besides
 * the Hit Point Die (phase 14), `spellcasting.progression` how class levels
 * count toward the Multiclass Spellcaster table (EN page 26). The
 * per-level values (proficiency bonus, features, counters, spell slots) are
 * read from the "<Class> Features" tables by scripts/srd/lib/classtable.mjs;
 * `table` names their value columns. Feature descriptions are extracted from the PDFs by
 * build.mjs from the h5 headings "Level N: <name>" / "N. Stufe: <name>"; the
 * German PDF sorts features within a level alphabetically, so features are
 * matched by name, never by position.
 */
import { gp, t } from './common.mjs';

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
 * @property {import('../lib/classtable.mjs').TableColumns} table  value columns of the class table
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
const RANGER_SKILLS = ['animal-handling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival'];
const ROGUE_SKILLS = [
  'acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception',
  'persuasion', 'sleight-of-hand', 'stealth',
];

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
      multiclass: { armor: ['shield'], weapons: ['martial'], tools: noTools },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable whenever the character finishes a Long Rest
      restSwaps: [{ slot: 'feature.weapon-mastery.weapons', count: 1 }],
      counters: [
        { key: 'rages', name: t('Rages', 'Kampfrausch-Anzahl'), recharge: 'short-one' },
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
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'extra-attack', level: 5, name: t('Extra Attack', 'Zusätzlicher Angriff') },
      { key: 'fast-movement', level: 5, name: t('Fast Movement', 'Schnelle Bewegung') },
      { key: 'feral-instinct', level: 7, name: t('Feral Instinct', 'Wilder Instinkt') },
      { key: 'instinctive-pounce', level: 7, name: t('Instinctive Pounce', 'Instinktiver Sprung') },
      { key: 'brutal-strike', level: 9, name: t('Brutal Strike', 'Brutaler Hieb') },
      { key: 'relentless-rage', level: 11, name: t('Relentless Rage', 'Unerbittlicher Kampfrausch') },
      { key: 'improved-brutal-strike', level: 13, name: t('Improved Brutal Strike', 'Verbesserter Brutaler Hieb') },
      { key: 'persistent-rage', level: 15, name: t('Persistent Rage', 'Anhaltender Kampfrausch') },
      { key: 'improved-brutal-strike-17', level: 17, name: t('Improved Brutal Strike', 'Verbesserter Brutaler Hieb') },
      { key: 'indomitable-might', level: 18, name: t('Indomitable Might', 'Unbändige Stärke') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'primal-champion', level: 20, name: t('Primal Champion', 'Meister der Wildnis') },
    ],
    table: ['rages', 'rage-damage', 'weapon-mastery'],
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
      spellcasting: { ability: 'cha', kind: 'prepared', progression: 'full', focus: 'musical-instrument' },
      multiclass: { armor: ['light'], weapons: [], tools: { fixed: [], choices: [{ count: 1, groups: ['musical-instrument'] }] }, skills: { count: 1 } },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable when the character gains a level of this class
      levelUpSwaps: [{ slot: 'cantrips' }, { slot: 'spells' }],
      counters: [{ key: 'bardic-die', name: t('Bardic Die', 'Bardenwürfel') }],
    },
    features: [
      { key: 'bardic-inspiration', level: 1, name: t('Bardic Inspiration', 'Bardische Inspiration') },
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'expertise', level: 2, name: t('Expertise', 'Expertise') },
      { key: 'jack-of-all-trades', level: 2, name: t('Jack of All Trades', 'Alleskönner') },
      { key: 'bard-subclass', level: 3, name: t('Bard Subclass', 'Barden-Unterklasse') },
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'font-of-inspiration', level: 5, name: t('Font of Inspiration', 'Quelle der Inspiration') },
      { key: 'countercharm', level: 7, name: t('Countercharm', 'Bannlied') },
      { key: 'magical-secrets', level: 10, name: t('Magical Secrets', 'Magische Geheimnisse') },
      { key: 'superior-inspiration', level: 18, name: t('Superior Inspiration', 'Überlegene Inspiration') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'words-of-creation', level: 20, name: t('Words of Creation', 'Worte der Schöpfung') },
    ],
    table: ['bardic-die', 'cantrips', 'preparedSpells', 'slots'],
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
      spellcasting: { ability: 'wis', kind: 'prepared', progression: 'full', focus: 'holy-symbol' },
      multiclass: { armor: ['light', 'medium', 'shield'], weapons: [], tools: noTools },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable whenever the character finishes a Long Rest
      restSwaps: [{ slot: 'spells' }],
      // SRD 5.2.1: replaceable when the character gains a level of this class
      levelUpSwaps: [{ slot: 'cantrips' }],
      counters: [{ key: 'channel-divinity', name: t('Channel Divinity', 'Göttliche Macht fokussieren'), recharge: 'short-one' }],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'divine-order', level: 1, name: t('Divine Order', 'Göttliche Ordnung') },
      { key: 'channel-divinity', level: 2, name: t('Channel Divinity', 'Göttliche Macht fokussieren') },
      { key: 'cleric-subclass', level: 3, name: t('Cleric Subclass', 'Kleriker-Unterklasse') },
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'sear-undead', level: 5, name: t('Sear Undead', 'Untote versengen') },
      { key: 'blessed-strikes', level: 7, name: t('Blessed Strikes', 'Gesegnete Schläge') },
      { key: 'divine-intervention', level: 10, name: t('Divine Intervention', 'Göttliche Intervention') },
      { key: 'improved-blessed-strikes', level: 14, name: t('Improved Blessed Strikes', 'Verbesserte Gesegnete Schläge') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'greater-divine-intervention', level: 20, name: t('Greater Divine Intervention', 'Mächtige Göttliche Intervention') },
    ],
    table: ['channel-divinity', 'cantrips', 'preparedSpells', 'slots'],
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
      spellcasting: { ability: 'wis', kind: 'prepared', progression: 'full', focus: 'druidic-focus' },
      multiclass: { armor: ['light', 'shield'], weapons: [], tools: noTools },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable whenever the character finishes a Long Rest
      restSwaps: [{ slot: 'spells' }],
      // SRD 5.2.1: replaceable when the character gains a level of this class
      levelUpSwaps: [{ slot: 'cantrips' }],
      counters: [{ key: 'wild-shape', name: t('Wild Shape', 'Tiergestalt'), recharge: 'short-one' }],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'druidic', level: 1, name: t('Druidic', 'Druidisch') },
      { key: 'primal-order', level: 1, name: t('Primal Order', 'Urtümliche Ordnung') },
      { key: 'wild-shape', level: 2, name: t('Wild Shape', 'Tiergestalt') },
      { key: 'wild-companion', level: 2, name: t('Wild Companion', 'Wilder Gefährte') },
      { key: 'druid-subclass', level: 3, name: t('Druid Subclass', 'Druiden-Unterklasse') },
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'wild-resurgence', level: 5, name: t('Wild Resurgence', 'Wilde Wiederkehr') },
      { key: 'elemental-fury', level: 7, name: t('Elemental Fury', 'Elementare Wut') },
      { key: 'improved-elemental-fury', level: 15, name: t('Improved Elemental Fury', 'Verbesserte Elementare Wut') },
      { key: 'beast-spells', level: 18, name: t('Beast Spells', 'In Tiergestalt zaubern') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'archdruid', level: 20, name: t('Archdruid', 'Erzdruide') },
    ],
    table: ['wild-shape', 'cantrips', 'preparedSpells', 'slots'],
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
      multiclass: { armor: ['light', 'medium', 'shield'], weapons: ['martial'], tools: noTools },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable whenever the character finishes a Long Rest
      restSwaps: [{ slot: 'feature.weapon-mastery.weapons', count: 1 }],
      // SRD 5.2.1: replaceable when the character gains a level of this class
      levelUpSwaps: [{ slot: 'feature.fighting-style.feat' }],
      counters: [
        { key: 'second-wind', name: t('Second Wind', 'Durchschnaufen'), recharge: 'short-one' },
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
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'extra-attack', level: 5, name: t('Extra Attack', 'Zusätzlicher Angriff') },
      { key: 'tactical-shift', level: 5, name: t('Tactical Shift', 'Taktikwechsel') },
      { key: 'indomitable', level: 9, name: t('Indomitable', 'Unbeugsamkeit') },
      { key: 'tactical-master', level: 9, name: t('Tactical Master', 'Taktischer Meister') },
      { key: 'two-extra-attacks', level: 11, name: t('Two Extra Attacks', 'Zwei zusätzliche Angriffe') },
      { key: 'studied-attacks', level: 13, name: t('Studied Attacks', 'Angriffsstudien') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'three-extra-attacks', level: 20, name: t('Three Extra Attacks', 'Drei zusätzliche Angriffe') },
    ],
    table: ['second-wind', 'weapon-mastery'],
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
      multiclass: { armor: [], weapons: [], tools: noTools },
      subclassLevel: 3,
      counters: [
        { key: 'martial-arts', name: t('Martial Arts', 'Kampfkünste') },
        { key: 'focus-points', name: t('Focus Points', 'Fokuspunkte'), recharge: 'short' },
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
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'slow-fall', level: 4, name: t('Slow Fall', 'Sturz abfedern') },
      { key: 'extra-attack', level: 5, name: t('Extra Attack', 'Zusätzlicher Angriff') },
      { key: 'stunning-strike', level: 5, name: t('Stunning Strike', 'Betäubender Schlag') },
      { key: 'empowered-strikes', level: 6, name: t('Empowered Strikes', 'Mächtige Schläge') },
      { key: 'evasion', level: 7, name: t('Evasion', 'Entrinnen') },
      { key: 'acrobatic-movement', level: 9, name: t('Acrobatic Movement', 'Akrobatische Bewegung') },
      { key: 'heightened-focus', level: 10, name: t('Heightened Focus', 'Erhöhter Fokus') },
      { key: 'self-restoration', level: 10, name: t('Self-Restoration', 'Selbstwiederherstellung') },
      { key: 'deflect-energy', level: 13, name: t('Deflect Energy', 'Energie umleiten') },
      { key: 'disciplined-survivor', level: 14, name: t('Disciplined Survivor', 'Der disziplinierte Überlebende') },
      { key: 'perfect-focus', level: 15, name: t('Perfect Focus', 'Perfekter Fokus') },
      { key: 'superior-defense', level: 18, name: t('Superior Defense', 'Überlegene Verteidigung') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'body-and-mind', level: 20, name: t('Body and Mind', 'Körper und Geist') },
    ],
    table: ['martial-arts', 'focus-points', 'unarmored-movement'],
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
      spellcasting: { ability: 'cha', kind: 'prepared', progression: 'half', focus: 'holy-symbol' },
      multiclass: { armor: ['light', 'medium', 'shield'], weapons: ['martial'], tools: noTools },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable whenever the character finishes a Long Rest
      restSwaps: [{ slot: 'spells', count: 1 }, { slot: 'feature.weapon-mastery.weapons' }],
      // SRD 5.2.1: replaceable when the character gains a level of this class
      levelUpSwaps: [{ slot: 'feature.fighting-style.style.blessed-warrior.cantrips' }],
      counters: [{ key: 'channel-divinity', name: t('Channel Divinity', 'Göttliche Macht fokussieren'), recharge: 'short-one' }],
    },
    features: [
      { key: 'lay-on-hands', level: 1, name: t('Lay On Hands', 'Handauflegen') },
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'weapon-mastery', level: 1, name: t('Weapon Mastery', 'Waffenbeherrschung') },
      { key: 'fighting-style', level: 2, name: t('Fighting Style', 'Kampfstil') },
      { key: 'paladins-smite', level: 2, name: t('Paladin’s Smite', 'Paladin-Niederstrecken') },
      { key: 'channel-divinity', level: 3, name: t('Channel Divinity', 'Göttliche Macht fokussieren') },
      { key: 'paladin-subclass', level: 3, name: t('Paladin Subclass', 'Paladin-Unterklasse') },
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'extra-attack', level: 5, name: t('Extra Attack', 'Zusätzlicher Angriff') },
      { key: 'faithful-steed', level: 5, name: t('Faithful Steed', 'Treues Reittier') },
      { key: 'aura-of-protection', level: 6, name: t('Aura of Protection', 'Aura des Schutzes') },
      { key: 'abjure-foes', level: 9, name: t('Abjure Foes', 'Gegner verdammen') },
      { key: 'aura-of-courage', level: 10, name: t('Aura of Courage', 'Aura der Tapferkeit') },
      { key: 'radiant-strikes', level: 11, name: t('Radiant Strikes', 'Gleißende Schläge') },
      { key: 'restoring-touch', level: 14, name: t('Restoring Touch', 'Erquickende Berührung') },
      { key: 'aura-expansion', level: 18, name: t('Aura Expansion', 'Aura-Ausdehnung') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
    ],
    table: ['channel-divinity', 'preparedSpells', 'slots'],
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
        from: RANGER_SKILLS,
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
      spellcasting: { ability: 'wis', kind: 'prepared', progression: 'half', focus: 'druidic-focus' },
      multiclass: { armor: ['light', 'medium', 'shield'], weapons: ['martial'], tools: noTools, skills: { count: 1, from: RANGER_SKILLS } },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable whenever the character finishes a Long Rest
      restSwaps: [{ slot: 'spells', count: 1 }, { slot: 'feature.weapon-mastery.weapons' }],
      // SRD 5.2.1: replaceable when the character gains a level of this class
      levelUpSwaps: [{ slot: 'feature.fighting-style.style.druidic-warrior.cantrips' }],
      counters: [{ key: 'favored-enemy', name: t('Favored Enemy', 'Erzfeind'), recharge: 'long' }],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'favored-enemy', level: 1, name: t('Favored Enemy', 'Erzfeind') },
      { key: 'weapon-mastery', level: 1, name: t('Weapon Mastery', 'Waffenbeherrschung') },
      { key: 'deft-explorer', level: 2, name: t('Deft Explorer', 'Geschickte Erkundung') },
      { key: 'fighting-style', level: 2, name: t('Fighting Style', 'Kampfstil') },
      { key: 'ranger-subclass', level: 3, name: t('Ranger Subclass', 'Waldläufer-Unterklasse') },
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'extra-attack', level: 5, name: t('Extra Attack', 'Zusätzlicher Angriff') },
      { key: 'roving', level: 6, name: t('Roving', 'Vagabund') },
      { key: 'expertise', level: 9, name: t('Expertise', 'Expertise') },
      { key: 'tireless', level: 10, name: t('Tireless', 'Unermüdlichkeit') },
      { key: 'relentless-hunter', level: 13, name: t('Relentless Hunter', 'Unermüdlicher Jäger') },
      { key: 'natures-veil', level: 14, name: t('Nature’s Veil', 'Naturschleier') },
      { key: 'precise-hunter', level: 17, name: t('Precise Hunter', 'Präziser Jäger') },
      { key: 'feral-senses', level: 18, name: t('Feral Senses', 'Wildes Gespür') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'foe-slayer', level: 20, name: t('Foe Slayer', 'Feindestöter') },
    ],
    table: ['favored-enemy', 'preparedSpells', 'slots'],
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
        from: ROGUE_SKILLS,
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
      multiclass: { armor: ['light'], weapons: [], tools: { fixed: ['thieves-tools'], choices: [] }, skills: { count: 1, from: ROGUE_SKILLS } },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable whenever the character finishes a Long Rest
      restSwaps: [{ slot: 'feature.weapon-mastery.weapons' }],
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
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'cunning-strike', level: 5, name: t('Cunning Strike', 'Raffinierter Schlag') },
      { key: 'uncanny-dodge', level: 5, name: t('Uncanny Dodge', 'Unglaubliches Ausweichen') },
      { key: 'evasion', level: 7, name: t('Evasion', 'Entrinnen') },
      { key: 'reliable-talent', level: 7, name: t('Reliable Talent', 'Verlässliches Talent') },
      { key: 'improved-cunning-strike', level: 11, name: t('Improved Cunning Strike', 'Verbesserter Raffinierter Schlag') },
      { key: 'devious-strikes', level: 14, name: t('Devious Strikes', 'Hinterhältige Schläge') },
      { key: 'slippery-mind', level: 15, name: t('Slippery Mind', 'Entschlüpfender Geist') },
      { key: 'elusive', level: 18, name: t('Elusive', 'Schwer zu fassen') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'stroke-of-luck', level: 20, name: t('Stroke of Luck', 'Glückstreffer') },
    ],
    table: ['sneak-attack'],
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
      spellcasting: { ability: 'cha', kind: 'prepared', progression: 'full', focus: 'arcane-focus' },
      multiclass: { armor: [], weapons: [], tools: noTools },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable when the character gains a level of this class
      levelUpSwaps: [{ slot: 'cantrips' }, { slot: 'spells' }, { slot: 'options.metamagic' }],
      counters: [{ key: 'sorcery-points', name: t('Sorcery Points', 'Zaubereipunkte'), recharge: 'long' }],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'innate-sorcery', level: 1, name: t('Innate Sorcery', 'Intuitive Zauberei') },
      { key: 'font-of-magic', level: 2, name: t('Font of Magic', 'Quelle der Magie') },
      { key: 'metamagic', level: 2, name: t('Metamagic', 'Metamagie') },
      { key: 'sorcerer-subclass', level: 3, name: t('Sorcerer Subclass', 'Zauberer-Unterklasse') },
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'sorcerous-restoration', level: 5, name: t('Sorcerous Restoration', 'Zaubereiauffrischung') },
      { key: 'sorcery-incarnate', level: 7, name: t('Sorcery Incarnate', 'Zauberei-Inkarnat') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'arcane-apotheosis', level: 20, name: t('Arcane Apotheosis', 'Arkane Vergöttlichung') },
    ],
    table: ['sorcery-points', 'cantrips', 'preparedSpells', 'slots'],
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
      multiclass: { armor: ['light'], weapons: [], tools: noTools },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable when the character gains a level of this class
      levelUpSwaps: [{ slot: 'options.eldritch-invocations' }, { slot: 'cantrips' }, { slot: 'spells' }],
      counters: [{ key: 'eldritch-invocations', name: t('Eldritch Invocations', 'Schauerliche Anrufungen') }],
    },
    features: [
      { key: 'eldritch-invocations', level: 1, name: t('Eldritch Invocations', 'Schauerliche Anrufungen') },
      { key: 'pact-magic', level: 1, name: t('Pact Magic', 'Paktmagie') },
      { key: 'magical-cunning', level: 2, name: t('Magical Cunning', 'Magische Raffinesse') },
      { key: 'warlock-subclass', level: 3, name: t('Warlock Subclass', 'Hexenmeister-Unterklasse') },
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'contact-patron', level: 9, name: t('Contact Patron', 'Schutzherrn kontaktieren') },
      { key: 'mystic-arcanum', level: 11, name: t('Mystic Arcanum', 'Mystisches Arkanum') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'eldritch-master', level: 20, name: t('Eldritch Master', 'Mystischer Meister') },
    ],
    table: ['eldritch-invocations', 'cantrips', 'preparedSpells', 'pact-count', 'pact-level'],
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
      // SRD 5.2.1: six level 1 Wizard spells in the spellbook, two more with every Wizard level
      spellcasting: { ability: 'int', kind: 'prepared', progression: 'full', focus: 'arcane-focus', spellbook: { initial: 6, perLevel: 2 } },
      multiclass: { armor: [], weapons: [], tools: noTools },
      subclassLevel: 3,
      // SRD 5.2.1: replaceable whenever the character finishes a Long Rest; Memorize Spell (level 5): one prepared spell after a Short Rest
      restSwaps: [{ slot: 'spells' }, { slot: 'cantrips', count: 1 }, { slot: 'spells', count: 1, rest: 'short', level: 5 }],
      counters: [],
    },
    features: [
      { key: 'spellcasting', level: 1, name: t('Spellcasting', 'Zauberwirken') },
      { key: 'ritual-adept', level: 1, name: t('Ritual Adept', 'Ritual-Adept') },
      { key: 'arcane-recovery', level: 1, name: t('Arcane Recovery', 'Arkane Erholung') },
      { key: 'scholar', level: 2, name: t('Scholar', 'Gelehrter') },
      { key: 'wizard-subclass', level: 3, name: t('Wizard Subclass', 'Magier-Unterklasse') },
      { key: 'ability-score-improvement', level: 4, name: t('Ability Score Improvement', 'Attributswerterhöhung') },
      { key: 'memorize-spell', level: 5, name: t('Memorize Spell', 'Zauber auswendig lernen') },
      { key: 'spell-mastery', level: 18, name: t('Spell Mastery', 'Zaubermeisterschaft') },
      { key: 'epic-boon', level: 19, name: t('Epic Boon', 'Epische Gabe') },
      { key: 'signature-spells', level: 20, name: t('Signature Spells', 'Lieblingszauber') },
    ],
    table: ['cantrips', 'preparedSpells', 'slots'],
  },
];

/**
 * Feature key for a feature name of the class table at a level: the feature
 * of that name gained at the highest level up to `level`. Parenthesized
 * notes ("Action Surge (two uses)", "Mystic Arcanum (level 7 spell)") mark
 * improvements of an earlier feature.
 * @param {ClassSource} source
 * @param {string} printed
 * @param {number} level
 */
export function featureKeyAt(source, printed, level) {
  const name = printed.replace(/\s*\([^)]*\)$/, '');
  const candidates = source.features.filter((f) => f.name.en === name && f.level <= level);
  if (!candidates.length) throw new Error(`${source.slug} level ${level}: no feature "${printed}"`);
  return candidates.reduce((a, b) => (b.level > a.level ? b : a)).key;
}

/**
 * Limited uses of class features the class tables don't list (SRD 5.2.1
 * feature texts): counters with a value per class level, like the columns of
 * the table. `steps`: from this class level on, this many uses; `perLevel`:
 * a pool that grows with every class level (Lay On Hands). Uses that depend
 * on an ability modifier are `uses` grants in grants.mjs. Class slug -> uses.
 * @type {Record<string, { key: string, name: import('./common.mjs').Text, recharge: 'short' | 'long', steps?: [number, number][], perLevel?: number }[]>}
 */
export const CLASS_USES = {
  barbarian: [{ key: 'persistent-rage', name: t('Persistent Rage', 'Anhaltender Kampfrausch'), recharge: 'long', steps: [[15, 1]] }],
  cleric: [{ key: 'divine-intervention', name: t('Divine Intervention', 'Göttliche Intervention'), recharge: 'long', steps: [[10, 1]] }],
  druid: [
    // One use of Wild Shape into a level 1 spell slot
    { key: 'wild-resurgence', name: t('Wild Resurgence (spell slot)', 'Wilde Wiederkehr (Zauberplatz)'), recharge: 'long', steps: [[5, 1]] },
    { key: 'archdruid', name: t('Nature Magician', 'Naturmagier'), recharge: 'long', steps: [[20, 1]] },
  ],
  fighter: [
    { key: 'action-surge', name: t('Action Surge', 'Tatendrang'), recharge: 'short', steps: [[2, 1], [17, 2]] },
    { key: 'indomitable', name: t('Indomitable', 'Unbeugsamkeit'), recharge: 'long', steps: [[9, 1], [13, 2], [17, 3]] },
  ],
  monk: [{ key: 'uncanny-metabolism', name: t('Uncanny Metabolism', 'Unglaublicher Stoffwechsel'), recharge: 'long', steps: [[2, 1]] }],
  paladin: [{ key: 'lay-on-hands', name: t('Lay On Hands', 'Handauflegen'), recharge: 'long', perLevel: 5 }],
  rogue: [{ key: 'stroke-of-luck', name: t('Stroke of Luck', 'Glückstreffer'), recharge: 'short', steps: [[20, 1]] }],
  sorcerer: [
    { key: 'innate-sorcery', name: t('Innate Sorcery', 'Intuitive Zauberei'), recharge: 'long', steps: [[1, 2]] },
    { key: 'sorcerous-restoration', name: t('Sorcerous Restoration', 'Zaubereiauffrischung'), recharge: 'long', steps: [[5, 1]] },
  ],
  warlock: [
    { key: 'magical-cunning', name: t('Magical Cunning', 'Magische Raffinesse'), recharge: 'long', steps: [[2, 1]] },
    { key: 'mystic-arcanum-6', name: t('Mystic Arcanum (level 6)', 'Mystisches Arkanum (Grad 6)'), recharge: 'long', steps: [[11, 1]] },
    { key: 'mystic-arcanum-7', name: t('Mystic Arcanum (level 7)', 'Mystisches Arkanum (Grad 7)'), recharge: 'long', steps: [[13, 1]] },
    { key: 'mystic-arcanum-8', name: t('Mystic Arcanum (level 8)', 'Mystisches Arkanum (Grad 8)'), recharge: 'long', steps: [[15, 1]] },
    { key: 'mystic-arcanum-9', name: t('Mystic Arcanum (level 9)', 'Mystisches Arkanum (Grad 9)'), recharge: 'long', steps: [[17, 1]] },
  ],
  wizard: [
    { key: 'arcane-recovery', name: t('Arcane Recovery', 'Arkane Erholung'), recharge: 'long', steps: [[1, 1]] },
    // Each of the two spells once
    { key: 'signature-spells', name: t('Signature Spells', 'Lieblingszauber'), recharge: 'short', steps: [[20, 2]] },
  ],
};

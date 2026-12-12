// @ts-check
/**
 * Backgrounds, feats and languages of SRD 5.2.1.
 *
 * - Backgrounds: chapter "Character Origins", stat boxes (EN page 83).
 * - Feats: chapter "Feats" (EN pages 87 to 89). Descriptions and benefits are
 *   extracted by build.mjs; benefits keep the order of the PDF, which is the
 *   same in both languages.
 * - Languages: tables "Standard Languages" and "Rare Languages" (EN page 20).
 */
import { gp, t } from './common.mjs';

/** @typedef {import('./common.mjs').Text} Text */

/** @param {string} item @param {number} [quantity] @param {Text} [note] */
const item = (item, quantity = 1, note) => ({ item, quantity, ...(note ? { note } : {}) });

/**
 * @typedef {object} BackgroundSource
 * @property {string} slug
 * @property {Text} name
 * @property {Record<string, unknown>} data
 */

/** @type {BackgroundSource[]} */
export const BACKGROUNDS = [
  {
    slug: 'acolyte',
    name: t('Acolyte', 'Akolyth'),
    data: {
      abilityScores: ['int', 'wis', 'cha'],
      feat: { feat: 'magic-initiate', variant: 'cleric' },
      skills: ['insight', 'religion'],
      tools: { fixed: ['calligraphers-supplies'], choices: [] },
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('calligraphers-supplies'),
            item('book', 1, t('prayers', 'Gebete')),
            { groups: ['holy-symbol'], quantity: 1 },
            item('parchment', 10),
            item('robe'),
          ],
          coins: gp(8),
        },
        { key: 'b', items: [], coins: gp(50) },
      ],
    },
  },
  {
    slug: 'criminal',
    name: t('Criminal', 'Krimineller'),
    data: {
      abilityScores: ['dex', 'con', 'int'],
      feat: { feat: 'alert' },
      skills: ['sleight-of-hand', 'stealth'],
      tools: { fixed: ['thieves-tools'], choices: [] },
      startingEquipment: [
        {
          key: 'a',
          items: [item('dagger', 2), item('thieves-tools'), item('crowbar'), item('pouch', 2), item('travelers-clothes')],
          coins: gp(16),
        },
        { key: 'b', items: [], coins: gp(50) },
      ],
    },
  },
  {
    slug: 'sage',
    name: t('Sage', 'Weiser'),
    data: {
      abilityScores: ['con', 'int', 'wis'],
      feat: { feat: 'magic-initiate', variant: 'wizard' },
      skills: ['arcana', 'history'],
      tools: { fixed: ['calligraphers-supplies'], choices: [] },
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('quarterstaff'),
            item('calligraphers-supplies'),
            item('book', 1, t('history', 'Geschichte')),
            item('parchment', 8),
            item('robe'),
          ],
          coins: gp(8),
        },
        { key: 'b', items: [], coins: gp(50) },
      ],
    },
  },
  {
    slug: 'soldier',
    name: t('Soldier', 'Soldat'),
    data: {
      abilityScores: ['str', 'dex', 'con'],
      feat: { feat: 'savage-attacker' },
      skills: ['athletics', 'intimidation'],
      tools: { fixed: [], choices: [{ count: 1, groups: ['gaming-set'] }] },
      startingEquipment: [
        {
          key: 'a',
          items: [
            item('spear'),
            item('shortbow'),
            item('arrows'),
            { groups: ['gaming-set'], quantity: 1, matchesToolChoice: true },
            item('healers-kit'),
            item('quiver'),
            item('travelers-clothes'),
          ],
          coins: gp(14),
        },
        { key: 'b', items: [], coins: gp(50) },
      ],
    },
  },
];

/**
 * @typedef {object} FeatSource
 * @property {string} slug
 * @property {Text} name
 * @property {'origin'|'general'|'fighting_style'|'epic_boon'} category
 * @property {Record<string, unknown>} data  everything but `benefits`
 */

const boon = { repeatable: false, prerequisite: { level: 19 } };
const fightingStyle = { repeatable: false, prerequisite: { feature: 'fighting-style' } };

/** @type {FeatSource[]} */
export const FEATS = [
  { slug: 'alert', name: t('Alert', 'Wachsam'), category: 'origin', data: { repeatable: false } },
  {
    slug: 'magic-initiate',
    name: t('Magic Initiate', 'Eingeweihter der Magie'),
    category: 'origin',
    data: {
      repeatable: true,
      variants: [
        { key: 'cleric', name: t('Cleric', 'Kleriker') },
        { key: 'druid', name: t('Druid', 'Druide') },
        { key: 'wizard', name: t('Wizard', 'Magier') },
      ],
      // Spell Change: one of the feat's spells, whenever the character gains a level
      levelUpSwaps: [
        { slot: 'cantrips', group: 'spells' },
        { slot: 'spell', group: 'spells' },
      ],
    },
  },
  { slug: 'savage-attacker', name: t('Savage Attacker', 'Wilder Angreifer'), category: 'origin', data: { repeatable: false } },
  { slug: 'skilled', name: t('Skilled', 'Begabt'), category: 'origin', data: { repeatable: true } },
  {
    slug: 'ability-score-improvement',
    name: t('Ability Score Improvement', 'Attributswerterhöhung'),
    category: 'general',
    data: { repeatable: true, prerequisite: { level: 4 } },
  },
  {
    slug: 'grappler',
    name: t('Grappler', 'Ringer'),
    category: 'general',
    data: { repeatable: false, prerequisite: { level: 4, abilities: ['str', 'dex'], minimumScore: 13 } },
  },
  { slug: 'archery', name: t('Archery', 'Bogenschießen'), category: 'fighting_style', data: fightingStyle },
  { slug: 'defense', name: t('Defense', 'Verteidigung'), category: 'fighting_style', data: fightingStyle },
  {
    slug: 'great-weapon-fighting',
    name: t('Great Weapon Fighting', 'Kampf mit großen Waffen'),
    category: 'fighting_style',
    data: fightingStyle,
  },
  {
    slug: 'two-weapon-fighting',
    name: t('Two-Weapon Fighting', 'Zwei-Waffen-Kampf'),
    category: 'fighting_style',
    data: fightingStyle,
  },
  {
    slug: 'boon-of-combat-prowess',
    name: t('Boon of Combat Prowess', 'Gabe der Kampffertigkeit'),
    category: 'epic_boon',
    data: boon,
  },
  {
    slug: 'boon-of-dimensional-travel',
    name: t('Boon of Dimensional Travel', 'Gabe des Dimensionsreisens'),
    category: 'epic_boon',
    data: boon,
  },
  { slug: 'boon-of-fate', name: t('Boon of Fate', 'Gabe des Schicksals'), category: 'epic_boon', data: boon },
  {
    slug: 'boon-of-irresistible-offense',
    name: t('Boon of Irresistible Offense', 'Gabe des Unwiderstehlichen Angriffs'),
    category: 'epic_boon',
    data: boon,
  },
  {
    slug: 'boon-of-spell-recall',
    name: t('Boon of Spell Recall', 'Gabe der Zaubererinnerung'),
    category: 'epic_boon',
    data: { repeatable: false, prerequisite: { level: 19, feature: 'spellcasting' } },
  },
  {
    slug: 'boon-of-the-night-spirit',
    name: t('Boon of the Night Spirit', 'Gabe des Nachtgeists'),
    category: 'epic_boon',
    data: boon,
  },
  { slug: 'boon-of-truesight', name: t('Boon of Truesight', 'Gabe des Wahren Blicks'), category: 'epic_boon', data: boon },
];

/**
 * @typedef {object} LanguageSource
 * @property {string} slug
 * @property {Text} name
 * @property {Text} [description]
 * @property {Record<string, unknown>} data
 */

/** @type {LanguageSource[]} */
export const LANGUAGES = [
  { slug: 'common', name: t('Common', 'Gemeinsprache'), data: { rarity: 'standard' } },
  { slug: 'common-sign-language', name: t('Common Sign Language', 'Gebärden-Gemeinsprache'), data: { rarity: 'standard', roll: [1, 1] } },
  { slug: 'draconic', name: t('Draconic', 'Drakonisch'), data: { rarity: 'standard', roll: [2, 2] } },
  { slug: 'dwarvish', name: t('Dwarvish', 'Zwergisch'), data: { rarity: 'standard', roll: [3, 4] } },
  { slug: 'elvish', name: t('Elvish', 'Elfisch'), data: { rarity: 'standard', roll: [5, 6] } },
  { slug: 'giant', name: t('Giant', 'Riesisch'), data: { rarity: 'standard', roll: [7, 7] } },
  { slug: 'gnomish', name: t('Gnomish', 'Gnomisch'), data: { rarity: 'standard', roll: [8, 8] } },
  { slug: 'goblin', name: t('Goblin', 'Goblinisch'), data: { rarity: 'standard', roll: [9, 9] } },
  { slug: 'halfling', name: t('Halfling', 'Halblingisch'), data: { rarity: 'standard', roll: [10, 11] } },
  { slug: 'orc', name: t('Orc', 'Orkisch'), data: { rarity: 'standard', roll: [12, 12] } },
  { slug: 'abyssal', name: t('Abyssal', 'Abyssisch'), data: { rarity: 'rare' } },
  { slug: 'celestial', name: t('Celestial', 'Celestisch'), data: { rarity: 'rare' } },
  { slug: 'deep-speech', name: t('Deep Speech', 'Tiefensprache'), data: { rarity: 'rare' } },
  { slug: 'druidic', name: t('Druidic', 'Druidisch'), data: { rarity: 'rare' } },
  { slug: 'infernal', name: t('Infernal', 'Infernalisch'), data: { rarity: 'rare' } },
  {
    slug: 'primordial',
    name: t('Primordial', 'Urtümlich'),
    description: t(
      'Primordial includes the Aquan, Auran, Ignan, and Terran dialects. Creatures that know one of these dialects can communicate with those that know a different one.',
      'Urtümlich umfasst die Dialekte Aqual, Aural, Ignal und Terral. Kreaturen, die einen dieser Dialekte sprechen, können mit Kreaturen kommunizieren, die einen anderen sprechen.',
    ),
    data: {
      rarity: 'rare',
      dialects: [t('Aquan', 'Aqual'), t('Auran', 'Aural'), t('Ignan', 'Ignal'), t('Terran', 'Terral')],
    },
  },
  { slug: 'sylvan', name: t('Sylvan', 'Sylvanisch'), data: { rarity: 'rare' } },
  { slug: 'thieves-cant', name: t('Thieves’ Cant', 'Diebessprache'), data: { rarity: 'rare' } },
  { slug: 'undercommon', name: t('Undercommon', 'Gemeinsprache der Unterreiche'), data: { rarity: 'rare' } },
];

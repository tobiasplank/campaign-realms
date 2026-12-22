// @ts-check
/**
 * Mechanics of class features, species traits and feats as grants (see
 * `Grant` in src/lib/srd/schema.ts). Only features with mechanics the rules
 * engine applies or choices the player makes are listed; everything else is
 * rules text the player applies at the table.
 *
 * Spell choices refer to spell lists by class slug. Spells are imported in
 * phase 9; until then the engine marks these choices as pending.
 */
import { t } from './common.mjs';

/** @typedef {Record<string, unknown>} Grant */

/** @param {number} count @param {Record<string, unknown>} [extra] */
const weaponMastery = (count, extra = {}) => ({ type: 'choice', key: 'weapons', choose: 'weapon-mastery', count, ...extra });
/** @param {number} count @param {string[]} [from] */
const expertise = (count, from) => ({ type: 'choice', key: 'expertise', choose: 'expertise', count, ...(from ? { from } : {}) });
/** @param {string} spellList @param {number} count */
const cantrips = (spellList, count) => ({ type: 'choice', key: 'cantrips', choose: 'cantrip', count, spellList });
const fightingStyleFeat = { type: 'choice', key: 'feat', choose: 'feat', count: 1, featCategory: 'fighting_style' };

/** @param {string} spellList @param {{ key: string, name: import('./common.mjs').Text }} alternative */
const fightingStyleWithAlternative = (spellList, alternative) => ({
  type: 'choice',
  key: 'style',
  choose: 'option',
  count: 1,
  options: [
    { key: 'feat', name: t('Fighting Style Feat', 'Kampfstil-Talent'), grants: [fightingStyleFeat] },
    { ...alternative, grants: [cantrips(spellList, 2)] },
  ],
});

/**
 * Limited uses a feature or trait has beyond the class counters (CLASS_USES in classes.mjs)
 * @param {string} key @param {import('./common.mjs').Text} name
 * @param {number | 'proficiency' | { ability: string }} amount an ability modifier counts at least 1
 * @param {'short' | 'long'} recharge @param {{ from?: number, to?: number }} [at] levels the entry counts at
 */
const uses = (key, name, amount, recharge, at) => ({ type: 'uses', key, name, amount, recharge, ...(at ? { at } : {}) });
/**
 * An action of a feature that spends one of its uses (`ActionGrant`)
 * @param {string} use @param {import('./common.mjs').Text} name @param {'action' | 'bonus' | 'reaction'} cost @param {string} does @param {Record<string, unknown>} [extra]
 */
const action = (use, name, cost, does, extra = {}) => ({ type: 'action', name, cost, does, use, ...extra });
const bardicInspiration = t('Bardic Inspiration', 'Bardische Inspiration');

/**
 * Spells a class feature keeps prepared, from a class level on; the third
 * value is how often the feature casts it without a spell slot per Long
 * Rest (a number, `'proficiency'` or a class counter).
 * @param {...[number, string, (number | 'proficiency' | { counter: string })?]} entries
 */
const preparedSpells = (...entries) => ({
  type: 'prepared-spells',
  spells: entries.map(([level, spell, free]) => ({ level, spell, ...(free !== undefined ? { free } : {}) })),
});

/** Class slug -> feature key -> grants */
export const CLASS_GRANTS = {
  barbarian: {
    'unarmored-defense': [{ type: 'unarmored-defense', abilities: ['con'], allowShield: true }],
    'weapon-mastery': [weaponMastery(2, { countFromCounter: 'weapon-mastery', weaponRange: 'melee' })],
    'primal-knowledge': [
      {
        type: 'choice',
        key: 'skill',
        choose: 'skill',
        count: 1,
        from: ['animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'],
      },
    ],
    'fast-movement': [{ type: 'speed', bonus: 10, equalModes: [], noHeavyArmor: true }],
  },
  bard: {
    // Font of Inspiration brings the uses back on Short Rests from Bard level 5 on
    'bardic-inspiration': [uses('bardic-inspiration', bardicInspiration, { ability: 'cha' }, 'long', { to: 4 })],
    'font-of-inspiration': [uses('bardic-inspiration', bardicInspiration, { ability: 'cha' }, 'short', { from: 5 })],
    expertise: [expertise(2)],
    'words-of-creation': [preparedSpells([20, 'power-word-heal'], [20, 'power-word-kill'])],
    'jack-of-all-trades': [{ type: 'jack-of-all-trades' }],
  },
  cleric: {
    'divine-order': [
      {
        type: 'choice',
        key: 'order',
        choose: 'option',
        count: 1,
        options: [
          {
            key: 'protector',
            name: t('Protector', 'Beschützer'),
            grants: [{ type: 'proficiency', weapons: ['martial'], armor: ['heavy'] }],
          },
          {
            key: 'thaumaturge',
            name: t('Thaumaturge', 'Thaumaturg'),
            grants: [
              cantrips('cleric', 1),
              { type: 'skill-bonus', skills: ['arcana', 'religion'], ability: 'wis', minimum: 1 },
            ],
          },
        ],
      },
    ],
  },
  druid: {
    druidic: [{ type: 'proficiency', languages: ['druidic'] }, preparedSpells([1, 'speak-with-animals'])],
    // Find Familiar with a spell slot or a use of Wild Shape, without preparing it
    'wild-companion': [{ type: 'cast-spells', spells: [{ level: 2, spell: 'find-familiar', free: { counter: 'wild-shape' } }] }],
    'primal-order': [
      {
        type: 'choice',
        key: 'order',
        choose: 'option',
        count: 1,
        options: [
          {
            key: 'magician',
            name: t('Magician', 'Magier'),
            grants: [
              cantrips('druid', 1),
              { type: 'skill-bonus', skills: ['arcana', 'nature'], ability: 'wis', minimum: 1 },
            ],
          },
          {
            key: 'warden',
            name: t('Warden', 'Wächter'),
            grants: [{ type: 'proficiency', weapons: ['martial'], armor: ['medium'] }],
          },
        ],
      },
    ],
  },
  fighter: {
    'fighting-style': [fightingStyleFeat],
    'weapon-mastery': [weaponMastery(3, { countFromCounter: 'weapon-mastery' })],
  },
  monk: {
    'unarmored-defense': [{ type: 'unarmored-defense', abilities: ['wis'], allowShield: false }],
    'unarmored-movement': [{ type: 'unarmored-speed', counter: 'unarmored-movement' }],
  },
  paladin: {
    'weapon-mastery': [weaponMastery(2, { proficientOnly: true })],
    'paladins-smite': [preparedSpells([2, 'divine-smite', 1])],
    'faithful-steed': [preparedSpells([5, 'find-steed', 1])],
    'fighting-style': [
      fightingStyleWithAlternative('cleric', { key: 'blessed-warrior', name: t('Blessed Warrior', 'Gesegneter Krieger') }),
    ],
  },
  ranger: {
    'weapon-mastery': [weaponMastery(2, { proficientOnly: true })],
    'favored-enemy': [preparedSpells([1, 'hunters-mark', { counter: 'favored-enemy' }])],
    'deft-explorer': [expertise(1), { type: 'choice', key: 'languages', choose: 'language', count: 2 }],
    tireless: [uses('tireless', t('Tireless (Temporary Hit Points)', 'Unermüdlichkeit (temporäre Trefferpunkte)'), { ability: 'wis' }, 'long')],
    'natures-veil': [uses('natures-veil', t('Nature’s Veil', 'Naturschleier'), { ability: 'wis' }, 'long')],
    roving: [{ type: 'speed', bonus: 10, equalModes: ['climb', 'swim'], noHeavyArmor: true }],
    'fighting-style': [
      fightingStyleWithAlternative('druid', { key: 'druidic-warrior', name: t('Druidic Warrior', 'Druidischer Krieger') }),
    ],
  },
  rogue: {
    expertise: [expertise(2)],
    'thieves-cant': [
      { type: 'proficiency', languages: ['thieves-cant'] },
      { type: 'choice', key: 'language', choose: 'language', count: 1 },
    ],
    'weapon-mastery': [weaponMastery(2, { proficientOnly: true })],
  },
  warlock: {
    'contact-patron': [preparedSpells([9, 'contact-other-plane', 1])],
  },
  wizard: {
    scholar: [expertise(1, ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion'])],
  },
};

/**
 * Feat choices every class gains: Ability Score Improvement (level 4, again
 * at the levels of the class table) and Epic Boon (level 19). The engine
 * offers the recommended category; the description allows other feats the
 * character qualifies for.
 */
const featChoice = (/** @type {string} */ featCategory) => [{ type: 'choice', key: 'feat', choose: 'feat', count: 1, featCategory }];
for (const slug of ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard']) {
  const grants = /** @type {Record<string, Record<string, unknown[]>>} */ (CLASS_GRANTS);
  grants[slug] = { ...grants[slug], 'ability-score-improvement': featChoice('general'), 'epic-boon': featChoice('epic_boon') };
}
/** @type {Record<string, unknown[]>} */ (CLASS_GRANTS.ranger).expertise = [expertise(2)];

/** Subclass slug -> feature key -> grants (subclass spell lists come from the PDF tables) */
export const SUBCLASS_GRANTS = {
  'path-of-the-berserker': {
    'intimidating-presence': [uses('intimidating-presence', t('Intimidating Presence', 'Einschüchternde Präsenz'), 1, 'long')],
  },
  'circle-of-the-land': {
    'natural-recovery': [
      uses('natural-recovery-cast', t('Natural Recovery (free cast)', 'Natürliche Erholung (kostenloses Wirken)'), 1, 'long'),
      uses('natural-recovery-slots', t('Natural Recovery (spell slots)', 'Natürliche Erholung (Zauberplätze)'), 1, 'long'),
    ],
  },
  'warrior-of-the-open-hand': {
    'wholeness-of-body': [uses('wholeness-of-body', t('Wholeness of Body', 'Unversehrtheit des Körpers'), { ability: 'wis' }, 'long')],
  },
  'oath-of-devotion': {
    'holy-nimbus': [uses('holy-nimbus', t('Holy Nimbus', 'Heiliger Nimbus'), 1, 'long')],
  },
  'fiend-patron': {
    'dark-ones-own-luck': [uses('dark-ones-own-luck', t('Dark One’s Own Luck', 'Schicksal des Dunklen Meisters'), { ability: 'cha' }, 'long')],
    'hurl-through-hell': [uses('hurl-through-hell', t('Hurl Through Hell', 'Schlund des Wahnsinns'), 1, 'long')],
  },
  'college-of-lore': {
    'bonus-proficiencies': [{ type: 'choice', key: 'skills', choose: 'skill', count: 3 }],
  },
  champion: {
    'additional-fighting-style': [fightingStyleFeat],
  },
  thief: {
    'second-story-work': [{ type: 'speed', bonus: 0, equalModes: ['climb'], noHeavyArmor: false }],
  },
  'draconic-sorcery': {
    'draconic-resilience': [
      // +3 at Sorcerer level 3 and +1 per further level: one per level
      { type: 'hit-points', perLevel: 1 },
      { type: 'unarmored-defense', abilities: ['cha'], allowShield: true },
    ],
    'dragon-wings': [uses('dragon-wings', t('Dragon Wings', 'Drachenflügel'), 1, 'long')],
    'dragon-companion': [{ type: 'cast-spells', spells: [{ level: 18, spell: 'summon-dragon', free: 1 }] }],
  },
};

/** Species slug -> trait key -> grants */
export const SPECIES_GRANTS = {
  dragonborn: {
    'breath-weapon': [
      uses('breath-weapon', t('Breath Weapon', 'Odemwaffe'), 'proficiency', 'long'),
      action('breath-weapon', t('Breath Weapon', 'Odemwaffe'), 'action', 'save', {
        dice: '1d10',
        higher: [{ level: 5, dice: '2d10' }, { level: 11, dice: '3d10' }, { level: 17, dice: '4d10' }],
        save: { ability: 'dex', dc: 'con', half: true },
      }),
    ],
    'draconic-flight': [uses('draconic-flight', t('Draconic Flight', 'Drakonischer Flug'), 1, 'long'), action('draconic-flight', t('Draconic Flight', 'Drakonischer Flug'), 'bonus', 'self', { at: { from: 5 } })],
  },
  goliath: {
    'giant-ancestry': [uses('giant-ancestry', t('Giant Ancestry', 'Riesische Abstammung'), 'proficiency', 'long')],
    'large-form': [uses('large-form', t('Large Form', 'Große Gestalt'), 1, 'long'), action('large-form', t('Large Form', 'Große Gestalt'), 'bonus', 'self', { at: { from: 5 } })],
  },
  orc: {
    'adrenaline-rush': [uses('adrenaline-rush', t('Adrenaline Rush', 'Adrenalinrausch'), 'proficiency', 'short'), action('adrenaline-rush', t('Adrenaline Rush', 'Adrenalinrausch'), 'bonus', 'acts', { acts: ['dash'] })],
    'relentless-endurance': [uses('relentless-endurance', t('Relentless Endurance', 'Durchhaltevermögen'), 1, 'long')],
  },
  dwarf: {
    stonecunning: [uses('stonecunning', t('Stonecunning', 'Steingespür'), 'proficiency', 'long'), action('stonecunning', t('Stonecunning', 'Steingespür'), 'bonus', 'self')],
    'dwarven-resilience': [{ type: 'resistance', damageTypes: ['poison'] }],
    'dwarven-toughness': [{ type: 'hit-points', perLevel: 1 }],
  },
  elf: {
    'keen-senses': [{ type: 'choice', key: 'skill', choose: 'skill', count: 1, from: ['insight', 'perception', 'survival'] }],
  },
  tiefling: {
    'otherworldly-presence': [{ type: 'cast-spells', spells: [{ level: 1, spell: 'thaumaturgy' }] }],
  },
  human: {
    skillful: [{ type: 'choice', key: 'skill', choose: 'skill', count: 1 }],
    versatile: [{ type: 'choice', key: 'feat', choose: 'feat', count: 1, featCategory: 'origin' }],
  },
};

/**
 * Ability score increases of feats: `count` points, at most `perAbility` on
 * one ability, up to `maximum` (20 for general feats, 30 for Epic Boons).
 * @param {number} count @param {number} perAbility @param {number} maximum @param {string[]} [from]
 */
const abilityIncrease = (count, perAbility, maximum, from) => ({
  type: 'choice',
  key: 'abilities',
  choose: 'ability-increase',
  count,
  perAbility,
  maximum,
  ...(from ? { from } : {}),
});
const anyBoon = [abilityIncrease(1, 1, 30)];

/** Feat slug -> grants */
export const FEAT_GRANTS = {
  alert: [{ type: 'initiative-proficiency' }],
  'magic-initiate': [
    { type: 'choice', key: 'ability', choose: 'ability', count: 1, from: ['int', 'wis', 'cha'] },
    { type: 'choice', key: 'cantrips', choose: 'cantrip', count: 2, spellListFromVariant: true },
    { type: 'choice', key: 'spell', choose: 'spell', count: 1, spellLevel: 1, spellListFromVariant: true, freeCasts: 1 },
  ],
  skilled: [{ type: 'choice', key: 'proficiencies', choose: 'skill-or-tool', count: 3 }],
  defense: [{ type: 'armor-class', bonus: 1, requiresArmor: true }],
  'ability-score-improvement': [abilityIncrease(2, 2, 20)],
  grappler: [abilityIncrease(1, 1, 20, ['str', 'dex'])],
  'boon-of-combat-prowess': anyBoon,
  'boon-of-dimensional-travel': anyBoon,
  'boon-of-fate': anyBoon,
  'boon-of-irresistible-offense': [abilityIncrease(1, 1, 30, ['str', 'dex'])],
  'boon-of-spell-recall': [abilityIncrease(1, 1, 30, ['int', 'wis', 'cha'])],
  'boon-of-the-night-spirit': anyBoon,
  'boon-of-truesight': anyBoon,
};

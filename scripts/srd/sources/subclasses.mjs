// @ts-check
/**
 * The twelve subclasses of SRD 5.2.1, one per class.
 *
 * Names and descriptions are extracted by build.mjs from the h4 headings
 * "<Class> Subclass: <name>" / "<Klasse>-Unterklasse: <Name>" and the h5
 * headings of their features. As with class features, the German PDF sorts
 * features within a level alphabetically, so they are matched by name.
 * The levels must match the "Subclass feature" entries of the class table.
 */
import { t } from './common.mjs';

/** @typedef {import('./classes.mjs').FeatureSource} FeatureSource */

/**
 * @typedef {object} SubclassSource
 * @property {string} slug
 * @property {string} class   class slug
 * @property {import('./common.mjs').Text} name
 * @property {FeatureSource[]} features
 * @property {{ slot: string, count?: number, rest?: 'short' | 'long', level?: number }[]} [restSwaps]  replaceable after a rest
 */

/** @param {number} level @param {string} en @param {string} de */
const f = (level, en, de) => ({
  key: en.toLowerCase().replace(/’/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  level,
  name: t(en, de),
});

/** @type {SubclassSource[]} */
export const SUBCLASSES = [
  {
    slug: 'path-of-the-berserker',
    class: 'barbarian',
    name: t('Path of the Berserker', 'Pfad des Berserkers'),
    features: [
      f(3, 'Frenzy', 'Raserei'),
      f(6, 'Mindless Rage', 'Geistloser Kampfrausch'),
      f(10, 'Retaliation', 'Vergeltung'),
      f(14, 'Intimidating Presence', 'Einschüchternde Präsenz'),
    ],
  },
  {
    slug: 'college-of-lore',
    class: 'bard',
    name: t('College of Lore', 'Schule des Wissens'),
    features: [
      f(3, 'Bonus Proficiencies', 'Zusätzliches Wissen'),
      f(3, 'Cutting Words', 'Schneidende Worte'),
      f(6, 'Magical Discoveries', 'Magische Entdeckungen'),
      f(14, 'Peerless Skill', 'Grenzenlose Begabung'),
    ],
  },
  {
    slug: 'life-domain',
    class: 'cleric',
    name: t('Life Domain', 'Domäne des Lebens'),
    features: [
      f(3, 'Disciple of Life', 'Jünger des Lebens'),
      f(3, 'Life Domain Spells', 'Domänenzauber des Lebens'),
      f(3, 'Preserve Life', 'Leben erhalten'),
      f(6, 'Blessed Healer', 'Gesegneter Heiler'),
      f(17, 'Supreme Healing', 'Höchste Heilung'),
    ],
  },
  {
    slug: 'circle-of-the-land',
    class: 'druid',
    // SRD 5.2.1: the type of land is chosen again after every Long Rest
    restSwaps: [{ slot: 'feature.circle-of-the-land-spells.spells' }],
    name: t('Circle of the Land', 'Zirkel des Landes'),
    features: [
      f(3, 'Circle of the Land Spells', 'Zirkelzauber des Landes'),
      f(3, 'Land’s Aid', 'Beistand des Landes'),
      f(6, 'Natural Recovery', 'Natürliche Erholung'),
      f(10, 'Nature’s Ward', 'Schutz der Natur'),
      f(14, 'Nature’s Sanctuary', 'Heiligtum der Natur'),
    ],
  },
  {
    slug: 'champion',
    class: 'fighter',
    name: t('Champion', 'Champion'),
    features: [
      f(3, 'Improved Critical', 'Verbesserter kritischer Treffer'),
      f(3, 'Remarkable Athlete', 'Bemerkenswerter Athlet'),
      f(7, 'Additional Fighting Style', 'Weiterer Kampfstil'),
      f(10, 'Heroic Warrior', 'Heldenhafter Krieger'),
      f(15, 'Superior Critical', 'Überlegener kritischer Treffer'),
      f(18, 'Survivor', 'Der Überlebende'),
    ],
  },
  {
    slug: 'warrior-of-the-open-hand',
    class: 'monk',
    name: t('Warrior of the Open Hand', 'Krieger der Offenen Hand'),
    features: [
      f(3, 'Open Hand Technique', 'Technik der Offenen Hand'),
      f(6, 'Wholeness of Body', 'Unversehrtheit des Körpers'),
      f(11, 'Fleet Step', 'Flinker Schritt'),
      f(17, 'Quivering Palm', 'Vibrierende Handfläche'),
    ],
  },
  {
    slug: 'oath-of-devotion',
    class: 'paladin',
    name: t('Oath of Devotion', 'Schwur der Hingabe'),
    features: [
      f(3, 'Oath of Devotion Spells', 'Schwurzauber der Hingabe'),
      f(3, 'Sacred Weapon', 'Heilige Waffe'),
      f(7, 'Aura of Devotion', 'Aura der Hingabe'),
      f(15, 'Smite of Protection', 'Schützendes Niederstrecken'),
      f(20, 'Holy Nimbus', 'Heiliger Nimbus'),
    ],
  },
  {
    slug: 'hunter',
    class: 'ranger',
    name: t('Hunter', 'Jäger'),
    features: [
      f(3, 'Hunter’s Lore', 'Jägerkunde'),
      f(3, 'Hunter’s Prey', 'Beute des Jägers'),
      f(7, 'Defensive Tactics', 'Defensive Taktiken'),
      f(11, 'Superior Hunter’s Prey', 'Beute des überlegenen Jägers'),
      f(15, 'Superior Hunter’s Defense', 'Verteidigung des überlegenen Jägers'),
    ],
  },
  {
    slug: 'thief',
    class: 'rogue',
    name: t('Thief', 'Dieb'),
    features: [
      f(3, 'Fast Hands', 'Flinke Finger'),
      f(3, 'Second-Story Work', 'Kletteraffe'),
      f(9, 'Supreme Sneak', 'Außerordentliches Schleichen'),
      f(13, 'Use Magic Device', 'Magischen Gegenstand verwenden'),
      f(17, 'Thief’s Reflexes', 'Reflexe eines Diebes'),
    ],
  },
  {
    slug: 'draconic-sorcery',
    class: 'sorcerer',
    name: t('Draconic Sorcery', 'Drakonische Zauberei'),
    features: [
      f(3, 'Draconic Resilience', 'Drakonische Widerstandskraft'),
      f(3, 'Draconic Spells', 'Drakonische Zauber'),
      f(6, 'Elemental Affinity', 'Elementare Affinität'),
      f(14, 'Dragon Wings', 'Drachenflügel'),
      f(18, 'Dragon Companion', 'Drachengefährte'),
    ],
  },
  {
    slug: 'fiend-patron',
    class: 'warlock',
    name: t('Fiend Patron', 'Unhold-Schutzherr'),
    features: [
      f(3, 'Dark One’s Blessing', 'Segen des Dunklen Meisters'),
      f(3, 'Fiend Spells', 'Unhold-Zauber'),
      f(6, 'Dark One’s Own Luck', 'Schicksal des Dunklen Meisters'),
      f(10, 'Fiendish Resilience', 'Widerstandskraft des Unholds'),
      f(14, 'Hurl Through Hell', 'Schlund des Wahnsinns'),
    ],
  },
  {
    slug: 'evoker',
    class: 'wizard',
    name: t('Evoker', 'Hervorrufer'),
    features: [
      f(3, 'Evocation Savant', 'Gelehrter der Hervorrufungsmagie'),
      f(3, 'Potent Cantrip', 'Kraftvoller Zaubertrick'),
      f(6, 'Sculpt Spells', 'Zauber formen'),
      f(10, 'Empowered Evocation', 'Mächtige Hervorrufung'),
      f(14, 'Overchannel', 'Überladen'),
    ],
  },
];

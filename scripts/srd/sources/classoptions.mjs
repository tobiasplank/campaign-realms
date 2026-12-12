// @ts-check
/**
 * Option lists of class features: Eldritch Invocations (Warlock) and
 * Metamagic (Sorcerer). Descriptions are extracted from the h5 headings
 * below the h4 "<...> Options" section; the German PDF sorts the options
 * alphabetically, so they are paired by name.
 *
 * The first paragraph may hold a prerequisite ("*Prerequisite: Level 5+
 * Warlock, Pact of the Blade Invocation*") or a cost ("*Cost: 2 Sorcery
 * Points*"); build.mjs moves both into data and checks that both languages
 * agree.
 */
import { t } from './common.mjs';

/**
 * @typedef {object} OptionListSource
 * @property {string} key       option list key, also the class counter or feature it belongs to
 * @property {string} feature   class feature key that grants the options
 * @property {number} [count]   options gained each time the feature appears in the class table (no class counter)
 * @property {import('./common.mjs').Text} heading  h4 heading
 * @property {[string, string][]} options  English and German names
 */

/** @type {Record<string, OptionListSource[]>} */
export const CLASS_OPTIONS = {
  warlock: [
    {
      key: 'eldritch-invocations',
      feature: 'eldritch-invocations',
      heading: t('Eldritch Invocation Options', 'Schauerliche-Anrufung-Optionen'),
      options: [
        ['Agonizing Blast', 'Qualvoller Strahl'],
        ['Armor of Shadows', 'Schattenrüstung'],
        ['Ascendant Step', 'Aufsteigender Schritt'],
        ['Devil’s Sight', 'Teufelssicht'],
        ['Devouring Blade', 'Verschlingende Klinge'],
        ['Eldritch Mind', 'Schauerlicher Verstand'],
        ['Eldritch Smite', 'Schauerliches Niederstrecken'],
        ['Eldritch Spear', 'Unheimlicher Speer'],
        ['Fiendish Vigor', 'Unholdische Vitalität'],
        ['Gaze of Two Minds', 'Gedankenblick'],
        ['Gift of the Depths', 'Gabe der Tiefen'],
        ['Gift of the Protectors', 'Gabe der Beschützer'],
        ['Investment of the Chain Master', 'Gabe des Kettenmeisters'],
        ['Lessons of the First Ones', 'Lektionen der Ältesten'],
        ['Lifedrinker', 'Lebenstrinker'],
        ['Mask of Many Faces', 'Maske der vielen Gesichter'],
        ['Master of Myriad Forms', 'Meister der myriaden Formen'],
        ['Misty Visions', 'Neblige Visionen'],
        ['One with Shadows', 'Mit den Schatten verschmelzen'],
        ['Otherworldly Leap', 'Außerweltlicher Sprung'],
        ['Pact of the Blade', 'Pakt der Klinge'],
        ['Pact of the Chain', 'Pakt der Kette'],
        ['Pact of the Tome', 'Pakt des Buches'],
        ['Repelling Blast', 'Zurückdrängender Strahl'],
        ['Thirsting Blade', 'Dürstende Klinge'],
        ['Visions of Distant Realms', 'Visionen von fernen Gefilden'],
        ['Whispers of the Grave', 'Grabesflüstern'],
        ['Witch Sight', 'Hexensicht'],
      ],
    },
  ],
  sorcerer: [
    {
      key: 'metamagic',
      feature: 'metamagic',
      count: 2,
      heading: t('Metamagic Options', 'Metamagie-Optionen'),
      options: [
        ['Careful Spell', 'Bedachter Zauber'],
        ['Distant Spell', 'Weitreichender Zauber'],
        ['Empowered Spell', 'Mächtiger Zauber'],
        ['Extended Spell', 'Verlängerter Zauber'],
        ['Heightened Spell', 'Konzentrierter Zauber'],
        ['Quickened Spell', 'Beschleunigter Zauber'],
        ['Seeking Spell', 'Zielsuchzauber'],
        ['Subtle Spell', 'Subtiler Zauber'],
        ['Transmuted Spell', 'Verwandelter Zauber'],
        ['Twinned Spell', 'Gespiegelter Zauber'],
      ],
    },
  ],
};

/** Grants of single options (option list key -> option key -> grants) */
export const OPTION_GRANTS = {
  'eldritch-invocations': {
    'lessons-of-the-first-ones': [{ type: 'choice', key: 'feat', choose: 'feat', count: 1, featCategory: 'origin' }],
  },
};

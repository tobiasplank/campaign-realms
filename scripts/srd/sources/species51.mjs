// @ts-check
/**
 * SRD 5.1 species that the SRD 5.2.1 lacks: Half-Elf and Half-Orc (plan
 * documentation/20261217_plan_srd_magic_items.md, M4; user decision
 * 2026-12-17: traits only, without the ability score increases).
 *
 * English: the trait texts of the English System Reference Document 5.1 by
 * Wizards of the Coast LLC (CC-BY-4.0, "Races", page 6 and 7). German: our
 * own translation of the English text with the terms of the German SRD 5.2.1;
 * never taken from the German SRD 5.1, whose pages carry a private-use note.
 *
 * Left out on purpose: Ability Score Increase (under the 5.2.1 rules the
 * background gives the increases, and the rules engine computes only those),
 * Age and Alignment (description only, no rules), and Languages (under the
 * 5.2.1 rules every character knows Common and two standard languages, which
 * covers the 5.1 languages of both species). The species description says so.
 * Fey Ancestry, Relentless Endurance and Savage Attacks are texts, as the
 * traits of the 5.2.1 species are; Skill Versatility and Menacing carry
 * grants. Slugs carry the prefix `srd51-`.
 */
import { t } from './common.mjs';

/** @typedef {import('./common.mjs').Text} Text */

/**
 * @param {string} key
 * @param {Text} name
 * @param {Text} description
 * @param {unknown[]} [grants]
 */
const trait = (key, name, description, grants) => ({ key, level: 1, name, description, ...(grants ? { grants } : {}) });

/** @param {string} en @param {string} de */
const darkvision = (en, de) =>
  trait(
    'darkvision',
    t('Darkvision', 'Dunkelsicht'),
    t(
      `Thanks to your ${en} blood, you have superior vision in dark and dim conditions. You can see in dim light within 60 feet of you as if it were bright light, and in darkness as if it were dim light. You can’t discern color in darkness, only shades of gray.`,
      `Dank deines ${de} Bluts siehst du in Dunkelheit und dämmrigem Licht besser als andere. Im Abstand von bis zu 18 Metern siehst du dämmriges Licht, als wäre es helles Licht, und Dunkelheit, als wäre es dämmriges Licht. In der Dunkelheit kannst du keine Farben unterscheiden, nur Grautöne.`,
    ),
  );

/** Our note below the SRD 5.1 lead sentence: what the 5.2.1 rules do instead */
const NOTE = t(
  'Under these rules (SRD 5.2.1) your background gives the ability score increases, and every character knows Common and two standard languages; the increases and languages of the SRD 5.1 don’t apply.',
  'Nach diesen Regeln (SRD 5.2.1) erhöht dein Hintergrund deine Attributswerte, und jeder Charakter beherrscht die Gemeinsprache und zwei Standardsprachen; die Erhöhungen und Sprachen des SRD 5.1 entfallen.',
);

/** @param {string} en @param {string} de @returns {Text} */
const lead = (en, de) => t(`${en}\n\n${NOTE.en}`, `${de}\n\n${NOTE.de}`);

export const SPECIES_51 = [
  {
    slug: 'srd51-half-elf',
    name: t('Half-Elf', 'Halbelf'),
    description: lead(
      'Your half-elf character has some qualities in common with elves and some that are unique to half-elves.',
      'Dein halbelfischer Charakter hat einige Eigenschaften mit Elfen gemeinsam und einige, die nur Halbelfen eigen sind.',
    ),
    data: {
      edition: '5.1',
      creatureType: 'humanoid',
      sizes: ['medium'],
      height: t('5 to 6 feet tall', '150–180 cm'),
      speed: 30,
      darkvision: 60,
      traits: [
        darkvision('elf', 'elfischen'),
        trait(
          'fey-ancestry',
          t('Fey Ancestry', 'Feenblut'),
          t(
            'You have advantage on saving throws against being charmed, and magic can’t put you to sleep.',
            'Du bist bei Rettungswürfen gegen den Zustand Bezaubert im Vorteil, und Magie kann dich nicht einschlafen lassen.',
          ),
        ),
        trait(
          'skill-versatility',
          t('Skill Versatility', 'Vielseitigkeit'),
          t('You gain proficiency in two skills of your choice.', 'Du bist in zwei Fertigkeiten deiner Wahl geübt.'),
          [{ type: 'choice', key: 'skills', choose: 'skill', count: 2 }],
        ),
      ],
    },
  },
  {
    slug: 'srd51-half-orc',
    name: t('Half-Orc', 'Halbork'),
    description: lead(
      'Your half-orc character has certain traits deriving from your orc ancestry.',
      'Dein halborkischer Charakter hat einige Merkmale, die von seinen orkischen Vorfahren stammen.',
    ),
    data: {
      edition: '5.1',
      creatureType: 'humanoid',
      sizes: ['medium'],
      height: t('5 to well over 6 feet tall', '150 bis deutlich über 180 cm'),
      speed: 30,
      darkvision: 60,
      traits: [
        darkvision('orc', 'orkischen'),
        trait(
          'menacing',
          t('Menacing', 'Bedrohlich'),
          t('You gain proficiency in the Intimidation skill.', 'Du bist in der Fertigkeit Einschüchtern geübt.'),
          [{ type: 'proficiency', skills: ['intimidation'] }],
        ),
        trait(
          'relentless-endurance',
          t('Relentless Endurance', 'Durchhaltevermögen'),
          t(
            'When you are reduced to 0 hit points but not killed outright, you can drop to 1 hit point instead. You can’t use this feature again until you finish a long rest.',
            'Wenn deine Trefferpunkte auf 0 sinken, du aber nicht direkt stirbst, kannst du stattdessen auf 1 Trefferpunkt fallen. Du kannst dieses Merkmal erst nach einer langen Rast erneut verwenden.',
          ),
          [{ type: 'uses', key: 'relentless-endurance', name: t('Relentless Endurance', 'Durchhaltevermögen'), amount: 1, recharge: 'long' }],
        ),
        trait(
          'savage-attacks',
          t('Savage Attacks', 'Wilde Angriffe'),
          t(
            'When you score a critical hit with a melee weapon attack, you can roll one of the weapon’s damage dice one additional time and add it to the extra damage of the critical hit.',
            'Wenn du mit einem Nahkampfwaffenangriff einen kritischen Treffer erzielst, kannst du einen der Schadenswürfel der Waffe ein weiteres Mal würfeln und das Ergebnis zum zusätzlichen Schaden des kritischen Treffers addieren.',
          ),
        ),
      ],
    },
  },
];

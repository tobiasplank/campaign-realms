// @ts-check
/**
 * SRD 5.1 creatures that are missing from the SRD 5.2.1, and the 5.1
 * classics that 5.2.1 reworked under another name (Goblin, Veteran, ...; plan
 * documentation/20261215_plan_session_one_feedback.md, S6; user decisions
 * 2026-12-16: creatures only, first a few, then the rest). Left out: Succubus/
 * Incubus and the Sea Horse (5.2.1 has them under the same name), the Giant
 * Fly (no challenge rating) and the Avatar of Death (Deck of Many Things).
 *
 * English: the text of the English System Reference Document 5.1 by Wizards
 * of the Coast LLC (CC-BY-4.0), with the layout of the 5.2.1 entries (run-in
 * labels in italics, detail lines capitalized, ";" before Passive Perception).
 * German: our own translation of the English text (CC-BY-4.0 allows
 * adaptations), using the terms of the German SRD 5.2.1 (spell, item,
 * language, skill and condition names, attack and damage wording). It is
 * never taken from the German SRD 5.1, whose pages carry a private-use note.
 *
 * Numbers follow the 5.1 stat block; 5.1 prints no initiative, so it is the
 * Dexterity modifier, and saves are the ability modifiers unless the block
 * lists saving throws. Slugs carry the prefix `srd51-`.
 */

/** @typedef {{ en: string; de: string }} Text */

/** @param {string} en @param {string} de @returns {Text} */
const t = (en, de) => ({ en, de });

/** @param {number[]} scores @param {Record<string, number>} [saves] printed saving throws */
const abilities = (scores, saves = {}) =>
  Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((key, i) => [key, { score: scores[i], save: saves[key] ?? Math.floor((scores[i] - 10) / 2) }]));

/** @param {string} name @param {string} en @param {string} de */
const entry = (name, en, de) => {
  const [nameEn, nameDe] = name.split(' | ');
  return { name: t(nameEn, nameDe), text: t(en, de) };
};

/** @param {string} who */
const SUNLIGHT_EN = (who) => `While in sunlight, the ${who} has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.`;
/** @param {string} who */
const SUNLIGHT_DE = (who) => `Im Sonnenlicht ist ${who} bei Angriffswürfen sowie bei Weisheitswürfen (Wahrnehmung), die auf Sicht beruhen, im Nachteil.`;

/** @param {string} who @param {string} whose */
const PACK_TACTICS_EN = (who, whose) =>
  `The ${who} has advantage on an attack roll against a creature if at least one of the ${whose} allies is within 5 feet of the creature and the ally isn’t incapacitated.`;
/** @param {string} who */
const PACK_TACTICS_DE = (who) =>
  `${who} ist beim Angriffswurf gegen eine Kreatur im Vorteil, wenn sich mindestens einer seiner Verbündeten, der nicht kampfunfähig ist, im Abstand von bis zu 1,5 Metern von der Kreatur befindet.`;
const PACK_TACTICS = 'Pack Tactics | Rudeltaktik';

/** @param {string} who */
const WATER_BREATHING_EN = (who) => `The ${who} can breathe only underwater.`;
/** @param {string} who */
const WATER_BREATHING_DE = (who) => `${who} kann nur unter Wasser atmen.`;
const WATER_BREATHING = 'Water Breathing | Wasser atmen';

/** @param {string} who */
const BLOOD_FRENZY_EN = (who) => `The ${who} has advantage on melee attack rolls against any creature that doesn’t have all its hit points.`;
/** @param {string} who */
const BLOOD_FRENZY_DE = (who) => `${who} ist bei Nahkampfangriffswürfen gegen jede Kreatur im Vorteil, deren Trefferpunkte nicht vollständig sind.`;
const BLOOD_FRENZY = 'Blood Frenzy | Blutrausch';

/** @param {string} what */
const SWARM_EN = (what) =>
  `The swarm can occupy another creature’s space and vice versa, and the swarm can move through any opening large enough for a Tiny ${what}. The swarm can’t regain hit points or gain temporary hit points.`;
/** @param {string} whatDe */
const SWARM_DE = (whatDe) =>
  `Der Schwarm kann den Bereich einer anderen Kreatur besetzen und umgekehrt. Er kann sich durch jede Öffnung bewegen, die groß genug für ${whatDe} von winziger Größe ist. Der Schwarm kann weder Trefferpunkte zurückerhalten noch temporäre Trefferpunkte erhalten.`;

/** @param {string} who @param {string} whoDe @param {string} pronounDe */
const ANTIMAGIC = (who, whoDe, pronounDe) =>
  entry(
    'Antimagic Susceptibility | Anfällig für Antimagie',
    `The ${who} is incapacitated while in the area of an *antimagic field*. If targeted by *dispel magic*, the ${who} must succeed on a Constitution saving throw against the caster’s spell save DC or fall unconscious for 1 minute.`,
    `${whoDe} ist kampfunfähig, solange ${pronounDe} sich im Bereich eines *Antimagischen Feldes* befindet. Ist ${pronounDe} das Ziel von *Magie bannen*, muss ${pronounDe} einen Konstitutionsrettungswurf gegen den Zauberrettungswurf-SG des Zaubernden bestehen, sonst ist ${pronounDe} eine Minute lang bewusstlos.`,
  );

/** @type {Array<{ slug: string; challenge_rating: number; name: Text; description: Text; data: Record<string, unknown> }>} */
export const MONSTERS_51 = [
  {
    slug: 'srd51-orc',
    challenge_rating: 0.5,
    name: t('Orc', 'Ork'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'chaotic-evil',
      typeLine: t('Medium Humanoid (Orc), Chaotic Evil', 'Mittelgroßer Humanoide (Ork), chaotisch böse'),
      armorClass: 13,
      initiative: 1,
      hitPoints: { average: 15, formula: '2d8+6' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([16, 12, 16, 7, 11, 10]),
      details: {
        skills: t('Intimidation +2', 'Einschüchtern +2'),
        gear: t('Greataxe, Hide Armor, Javelin', 'Fellrüstung, Wurfspeer, Zweihandaxt'),
        senses: t('Darkvision 60 ft.; Passive Perception 10', 'Dunkelsicht 18 m; Passive Wahrnehmung 10'),
        languages: t('Common, Orc', 'Gemeinsprache, Orkisch'),
      },
      passivePerception: 10,
      challengeRating: 0.5,
      xp: 100,
      proficiencyBonus: 2,
      sections: {
        actions: {
          entries: [
            entry(
              'Greataxe | Zweihandaxt',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 9 (1d12 + 3) slashing damage.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, ein Ziel. *Treffer:* 9 (1W12+3) Hiebschaden.',
            ),
            entry(
              'Javelin | Wurfspeer',
              '*Melee or Ranged Weapon Attack:* +5 to hit, reach 5 ft. or range 30/120 ft., one target. *Hit:* 6 (1d6 + 3) piercing damage.',
              '*Nah- oder Fernkampfangriffswurf:* +5, Reichweite 1,5 m oder Reichweite 9/36 m, ein Ziel. *Treffer:* 6 (1W6+3) Stichschaden.',
            ),
          ],
        },
        bonusActions: {
          entries: [
            entry(
              'Aggressive | Aggressiv',
              'The orc can move up to its speed toward a hostile creature that it can see.',
              'Der Ork kann sich bis zu seiner Bewegungsrate auf eine feindselige Kreatur zubewegen, die er sehen kann.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-lizardfolk',
    challenge_rating: 0.5,
    name: t('Lizardfolk', 'Echsenmensch'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'neutral',
      typeLine: t('Medium Humanoid (Lizardfolk), Neutral', 'Mittelgroßer Humanoide (Echsenmensch), neutral'),
      armorClass: 15,
      initiative: 0,
      hitPoints: { average: 22, formula: '4d8+4' },
      speed: { walk: 30, swim: 30 },
      speedText: t('30 ft., Swim 30 ft.', '9 m, Schwimmen 9 m'),
      abilities: abilities([15, 10, 13, 7, 12, 7]),
      details: {
        skills: t('Perception +3, Stealth +4, Survival +5', 'Heimlichkeit +4, Überlebenskunst +5, Wahrnehmung +3'),
        gear: t('Javelin, Shield', 'Schild, Wurfspeer'),
        senses: t('Passive Perception 13', 'Passive Wahrnehmung 13'),
        languages: t('Draconic', 'Drakonisch'),
      },
      passivePerception: 13,
      challengeRating: 0.5,
      xp: 100,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [entry('Hold Breath | Atem anhalten', 'The lizardfolk can hold its breath for 15 minutes.', 'Der Echsenmensch kann 15 Minuten lang den Atem anhalten.')],
        },
        actions: {
          entries: [
            entry(
              'Multiattack | Mehrfachangriff',
              'The lizardfolk makes two melee attacks, each one with a different weapon.',
              'Der Echsenmensch führt zwei Nahkampfangriffe aus, jeden mit einer anderen Waffe.',
            ),
            entry(
              'Bite | Biss',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 5 (1W6+2) Stichschaden.',
            ),
            entry(
              'Heavy Club | Schwerer Knüppel',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 5 (1d6 + 2) bludgeoning damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 5 (1W6+2) Wuchtschaden.',
            ),
            entry(
              'Javelin | Wurfspeer',
              '*Melee or Ranged Weapon Attack:* +4 to hit, reach 5 ft. or range 30/120 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage.',
              '*Nah- oder Fernkampfangriffswurf:* +4, Reichweite 1,5 m oder Reichweite 9/36 m, ein Ziel. *Treffer:* 5 (1W6+2) Stichschaden.',
            ),
            entry(
              'Spiked Shield | Stachelschild',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 5 (1W6+2) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-duergar',
    challenge_rating: 1,
    name: t('Duergar', 'Duergar'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'lawful-evil',
      typeLine: t('Medium Humanoid (Dwarf), Lawful Evil', 'Mittelgroßer Humanoide (Zwerg), rechtschaffen böse'),
      armorClass: 16,
      initiative: 0,
      hitPoints: { average: 26, formula: '4d8+8' },
      speed: { walk: 25 },
      speedText: t('25 ft.', '7,5 m'),
      abilities: abilities([14, 11, 14, 11, 10, 9]),
      details: {
        resistances: t('Poison', 'Gift'),
        gear: t('Javelin, Scale Mail, Shield, War Pick', 'Kriegspicke, Schild, Schuppenpanzer, Wurfspeer'),
        senses: t('Darkvision 120 ft.; Passive Perception 10', 'Dunkelsicht 36 m; Passive Wahrnehmung 10'),
        languages: t('Dwarvish, Undercommon', 'Zwergisch, Gemeinsprache der Unterreiche'),
      },
      passivePerception: 10,
      challengeRating: 1,
      xp: 200,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Duergar Resilience | Duergar-Widerstandskraft',
              'The duergar has advantage on saving throws against poison, spells, and illusions, as well as to resist being charmed or paralyzed.',
              'Der Duergar ist bei Rettungswürfen gegen Gift, Zauber und Illusionen sowie bei Rettungswürfen, um nicht bezaubert oder gelähmt zu werden, im Vorteil.',
            ),
            entry('Sunlight Sensitivity | Empfindlich gegenüber Sonnenlicht', SUNLIGHT_EN('duergar'), SUNLIGHT_DE('der Duergar')),
          ],
        },
        actions: {
          entries: [
            entry(
              'Enlarge (Recharges after a Short or Long Rest) | Vergrößern (Aufladung nach einer kurzen oder langen Rast)',
              'For 1 minute, the duergar magically increases in size, along with anything it is wearing or carrying. While enlarged, the duergar is Large, doubles its damage dice on Strength-based weapon attacks (included in the attacks), and makes Strength checks and Strength saving throws with advantage. If the duergar lacks the room to become Large, it attains the maximum size possible in the space available.',
              'Eine Minute lang wird der Duergar auf magische Weise größer, zusammen mit allem, was er trägt oder mitführt. Solange er vergrößert ist, ist er groß, verdoppelt die Schadenswürfel seiner auf Stärke beruhenden Waffenangriffe (in den Angriffen berücksichtigt) und ist bei Stärkewürfen und Stärkerettungswürfen im Vorteil. Fehlt ihm der Platz, um groß zu werden, erreicht er die größte Größe, die der verfügbare Raum zulässt.',
            ),
            entry(
              'War Pick | Kriegspicke',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 6 (1d8 + 2) piercing damage, or 11 (2d8 + 2) piercing damage while enlarged.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 6 (1W8+2) Stichschaden oder, solange er vergrößert ist, 11 (2W8+2) Stichschaden.',
            ),
            entry(
              'Javelin | Wurfspeer',
              '*Melee or Ranged Weapon Attack:* +4 to hit, reach 5 ft. or range 30/120 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage, or 9 (2d6 + 2) piercing damage while enlarged.',
              '*Nah- oder Fernkampfangriffswurf:* +4, Reichweite 1,5 m oder Reichweite 9/36 m, ein Ziel. *Treffer:* 5 (1W6+2) Stichschaden oder, solange er vergrößert ist, 9 (2W6+2) Stichschaden.',
            ),
            entry(
              'Invisibility (Recharges after a Short or Long Rest) | Unsichtbarkeit (Aufladung nach einer kurzen oder langen Rast)',
              'The duergar magically turns invisible until it attacks, casts a spell, or uses its Enlarge, or until its concentration is broken, up to 1 hour (as if concentrating on a spell). Any equipment the duergar wears or carries is invisible with it.',
              'Der Duergar wird auf magische Weise unsichtbar, bis er angreift, einen Zauber wirkt oder Vergrößern einsetzt oder bis seine Konzentration unterbrochen wird, höchstens eine Stunde lang (als würde er sich auf einen Zauber konzentrieren). Alle Ausrüstung, die er trägt oder mitführt, ist mit ihm unsichtbar.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-drow',
    challenge_rating: 0.25,
    name: t('Drow', 'Drow'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'neutral-evil',
      typeLine: t('Medium Humanoid (Elf), Neutral Evil', 'Mittelgroßer Humanoide (Elf), neutral böse'),
      armorClass: 15,
      initiative: 2,
      hitPoints: { average: 13, formula: '3d8' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([10, 14, 10, 11, 11, 12]),
      details: {
        skills: t('Perception +2, Stealth +4', 'Heimlichkeit +4, Wahrnehmung +2'),
        gear: t('Chain Shirt, Hand Crossbow, Shortsword', 'Handarmbrust, Kettenhemd, Kurzschwert'),
        senses: t('Darkvision 120 ft.; Passive Perception 12', 'Dunkelsicht 36 m; Passive Wahrnehmung 12'),
        languages: t('Elvish, Undercommon', 'Elfisch, Gemeinsprache der Unterreiche'),
      },
      passivePerception: 12,
      challengeRating: 0.25,
      xp: 50,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Fey Ancestry | Feenblut',
              'The drow has advantage on saving throws against being charmed, and magic can’t put the drow to sleep.',
              'Der Drow ist bei Rettungswürfen, um nicht bezaubert zu werden, im Vorteil, und Magie kann ihn nicht in Schlaf versetzen.',
            ),
            entry(
              'Innate Spellcasting | Angeborenes Zauberwirken',
              'The drow’s spellcasting ability is Charisma (spell save DC 11). It can innately cast the following spells, requiring no material components:\n\n**At Will:** *Dancing Lights*\n\n**1/Day Each:** *Darkness*, *Faerie Fire*',
              'Das Attribut zum Zauberwirken des Drow ist Charisma (Zauberrettungswurf-SG 11). Er kann die folgenden Zauber angeboren wirken, ohne Materialkomponenten zu benötigen:\n\n**Beliebig oft:** *Tanzende Lichter*\n\n**Je 1-mal täglich:** *Dunkelheit*, *Feenfeuer*',
            ),
            entry('Sunlight Sensitivity | Empfindlich gegenüber Sonnenlicht', SUNLIGHT_EN('drow'), SUNLIGHT_DE('der Drow')),
          ],
        },
        actions: {
          entries: [
            entry(
              'Shortsword | Kurzschwert',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 5 (1W6+2) Stichschaden.',
            ),
            entry(
              'Hand Crossbow | Handarmbrust',
              '*Ranged Weapon Attack:* +4 to hit, range 30/120 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage, and the target must succeed on a DC 13 Constitution saving throw or be poisoned for 1 hour. If the saving throw fails by 5 or more, the target is also unconscious while poisoned in this way. The target wakes up if it takes damage or if another creature takes an action to shake it awake.',
              '*Fernkampfangriffswurf:* +4, Reichweite 9/36 m, ein Ziel. *Treffer:* 5 (1W6+2) Stichschaden, und das Ziel muss einen Konstitutionsrettungswurf gegen SG 13 bestehen, sonst ist es eine Stunde lang vergiftet. Scheitert der Rettungswurf um 5 oder mehr, ist das Ziel außerdem bewusstlos, solange es auf diese Weise vergiftet ist. Das Ziel wacht auf, wenn es Schaden erleidet oder wenn eine andere Kreatur eine Aktion nutzt, um es wachzurütteln.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-deep-gnome',
    challenge_rating: 0.5,
    name: t('Deep Gnome (Svirfneblin)', 'Tiefengnom (Svirfneblin)'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['small'],
      creatureType: 'humanoid',
      alignment: 'neutral-good',
      typeLine: t('Small Humanoid (Gnome), Neutral Good', 'Kleiner Humanoide (Gnom), neutral gut'),
      armorClass: 15,
      initiative: 2,
      hitPoints: { average: 16, formula: '3d6+6' },
      speed: { walk: 20 },
      speedText: t('20 ft.', '6 m'),
      abilities: abilities([15, 14, 14, 12, 10, 9]),
      details: {
        skills: t('Investigation +3, Perception +2, Stealth +4', 'Heimlichkeit +4, Nachforschungen +3, Wahrnehmung +2'),
        gear: t('Chain Shirt, War Pick', 'Kettenhemd, Kriegspicke'),
        senses: t('Darkvision 120 ft.; Passive Perception 12', 'Dunkelsicht 36 m; Passive Wahrnehmung 12'),
        languages: t('Gnomish, Terran, Undercommon', 'Gnomisch, Terral, Gemeinsprache der Unterreiche'),
      },
      passivePerception: 12,
      challengeRating: 0.5,
      xp: 100,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Stone Camouflage | Steintarnung',
              'The gnome has advantage on Dexterity (Stealth) checks made to hide in rocky terrain.',
              'Der Gnom ist bei Geschicklichkeitswürfen (Heimlichkeit), um sich in felsigem Gelände zu verstecken, im Vorteil.',
            ),
            entry(
              'Gnome Cunning | Gnomische Gerissenheit',
              'The gnome has advantage on Intelligence, Wisdom, and Charisma saving throws against magic.',
              'Der Gnom ist bei Intelligenz-, Weisheits- und Charismarettungswürfen gegen Magie im Vorteil.',
            ),
            entry(
              'Innate Spellcasting | Angeborenes Zauberwirken',
              'The gnome’s innate spellcasting ability is Intelligence (spell save DC 11). It can innately cast the following spells, requiring no material components:\n\n**At Will:** *Nondetection* (self only)\n\n**1/Day Each:** *Blindness/Deafness*, *Blur*, *Disguise Self*',
              'Das Attribut für das angeborene Zauberwirken des Gnoms ist Intelligenz (Zauberrettungswurf-SG 11). Er kann die folgenden Zauber angeboren wirken, ohne Materialkomponenten zu benötigen:\n\n**Beliebig oft:** *Unauffindbarkeit* (nur auf sich selbst)\n\n**Je 1-mal täglich:** *Blindheit/Taubheit*, *Selbstverkleidung*, *Verschwimmen*',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'War Pick | Kriegspicke',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 6 (1d8 + 2) piercing damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 6 (1W8+2) Stichschaden.',
            ),
            entry(
              'Poisoned Dart | Giftpfeil',
              '*Ranged Weapon Attack:* +4 to hit, range 30/120 ft., one creature. *Hit:* 4 (1d4 + 2) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or be poisoned for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.',
              '*Fernkampfangriffswurf:* +4, Reichweite 9/36 m, eine Kreatur. *Treffer:* 4 (1W4+2) Stichschaden, und das Ziel muss einen Konstitutionsrettungswurf gegen SG 12 bestehen, sonst ist es eine Minute lang vergiftet. Das Ziel kann den Rettungswurf am Ende jedes seiner Züge wiederholen und den Effekt bei einem Erfolg für sich beenden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-giant-sea-horse',
    challenge_rating: 0.5,
    name: t('Giant Sea Horse', 'Riesenseepferdchen'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['large'],
      creatureType: 'beast',
      alignment: 'unaligned',
      typeLine: t('Large Beast, Unaligned', 'Großes Tier, gesinnungslos'),
      armorClass: 13,
      initiative: 2,
      hitPoints: { average: 16, formula: '3d10' },
      speed: { walk: 0, swim: 40 },
      speedText: t('0 ft., Swim 40 ft.', '0 m, Schwimmen 12 m'),
      abilities: abilities([12, 15, 11, 2, 12, 5]),
      details: {
        senses: t('Passive Perception 11', 'Passive Wahrnehmung 11'),
        languages: t('None', '−'),
      },
      passivePerception: 11,
      challengeRating: 0.5,
      xp: 100,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Charge | Sturmangriff',
              'If the sea horse moves at least 20 feet straight toward a target and then hits it with a ram attack on the same turn, the target takes an extra 7 (2d6) bludgeoning damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.',
              'Bewegt sich das Seepferdchen mindestens sechs Meter geradlinig auf ein Ziel zu und trifft es dann im selben Zug mit einem Rammangriff, erleidet das Ziel zusätzlich 7 (2W6) Wuchtschaden. Ist das Ziel eine Kreatur, muss es einen Stärkerettungswurf gegen SG 11 bestehen, sonst wird es umgestoßen und ist liegend.',
            ),
            entry(WATER_BREATHING, WATER_BREATHING_EN('sea horse'), WATER_BREATHING_DE('Das Seepferdchen')),
          ],
        },
        actions: {
          entries: [
            entry(
              'Ram | Rammen',
              '*Melee Weapon Attack:* +3 to hit, reach 5 ft., one target. *Hit:* 4 (1d6 + 1) bludgeoning damage.',
              '*Nahkampfangriffswurf:* +3, Reichweite 1,5 m, ein Ziel. *Treffer:* 4 (1W6+1) Wuchtschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-half-red-dragon-veteran',
    challenge_rating: 5,
    name: t('Half-Red Dragon Veteran', 'Halbdrachen-Veteran (rot)'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'any',
      typeLine: t('Medium Humanoid (Human), Any Alignment', 'Mittelgroßer Humanoide (Mensch), beliebige Gesinnung'),
      armorClass: 18,
      initiative: 1,
      hitPoints: { average: 65, formula: '10d8+20' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([16, 13, 14, 10, 11, 10]),
      details: {
        skills: t('Athletics +5, Perception +2', 'Athletik +5, Wahrnehmung +2'),
        resistances: t('Fire', 'Feuer'),
        gear: t('Heavy Crossbow, Longsword, Plate Armor, Shortsword', 'Kurzschwert, Langschwert, Ritterrüstung, Schwere Armbrust'),
        senses: t('Blindsight 10 ft., Darkvision 60 ft.; Passive Perception 12', 'Blindsicht 3 m, Dunkelsicht 18 m; Passive Wahrnehmung 12'),
        languages: t('Common, Draconic', 'Drakonisch, Gemeinsprache'),
      },
      passivePerception: 12,
      challengeRating: 5,
      xp: 1800,
      proficiencyBonus: 3,
      sections: {
        actions: {
          entries: [
            entry(
              'Multiattack | Mehrfachangriff',
              'The veteran makes two longsword attacks. If it has a shortsword drawn, it can also make a shortsword attack.',
              'Der Veteran führt zwei Langschwertangriffe aus. Hat er ein Kurzschwert gezogen, kann er außerdem einen Kurzschwertangriff ausführen.',
            ),
            entry(
              'Longsword | Langschwert',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, ein Ziel. *Treffer:* 7 (1W8+3) Hiebschaden oder, beidhändig geführt, 8 (1W10+3) Hiebschaden.',
            ),
            entry(
              'Shortsword | Kurzschwert',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 6 (1d6 + 3) piercing damage.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, ein Ziel. *Treffer:* 6 (1W6+3) Stichschaden.',
            ),
            entry(
              'Heavy Crossbow | Schwere Armbrust',
              '*Ranged Weapon Attack:* +3 to hit, range 100/400 ft., one target. *Hit:* 6 (1d10 + 1) piercing damage.',
              '*Fernkampfangriffswurf:* +3, Reichweite 30/120 m, ein Ziel. *Treffer:* 6 (1W10+1) Stichschaden.',
            ),
            entry(
              'Fire Breath (Recharge 5–6) | Feuerodem (Aufladung 5–6)',
              'The veteran exhales fire in a 15-foot cone. Each creature in that area must make a DC 15 Dexterity saving throw, taking 24 (7d6) fire damage on a failed save, or half as much damage on a successful one.',
              'Der Veteran atmet Feuer in einem 4,5 Meter langen Kegel aus. Jede Kreatur in diesem Bereich muss einen Geschicklichkeitsrettungswurf gegen SG 15 ablegen. Bei einem Misserfolg erleidet sie 24 (7W6) Feuerschaden, bei einem Erfolg die Hälfte.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-goblin',
    challenge_rating: 0.25,
    name: t('Goblin', 'Goblin'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['small'],
      creatureType: 'humanoid',
      alignment: 'neutral-evil',
      typeLine: t('Small Humanoid (Goblinoid), Neutral Evil', 'Kleiner Humanoide (Goblinoid), neutral böse'),
      armorClass: 15,
      initiative: 2,
      hitPoints: { average: 7, formula: '2d6' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([8, 14, 10, 10, 8, 8]),
      details: {
        skills: t('Stealth +6', 'Heimlichkeit +6'),
        gear: t('Leather Armor, Scimitar, Shield, Shortbow', 'Krummsäbel, Kurzbogen, Lederrüstung, Schild'),
        senses: t('Darkvision 60 ft.; Passive Perception 9', 'Dunkelsicht 18 m; Passive Wahrnehmung 9'),
        languages: t('Common, Goblin', 'Gemeinsprache, Goblinisch'),
      },
      passivePerception: 9,
      challengeRating: 0.25,
      xp: 50,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Nimble Escape | Flinke Flucht',
              'The goblin can take the Disengage or Hide action as a bonus action on each of its turns.',
              'Der Goblin kann in jedem seiner Züge die Aktion Rückzug oder Verstecken als Bonusaktion ausführen.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Scimitar | Krummsäbel',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 5 (1d6 + 2) slashing damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 5 (1W6+2) Hiebschaden.',
            ),
            entry(
              'Shortbow | Kurzbogen',
              '*Ranged Weapon Attack:* +4 to hit, range 80/320 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage.',
              '*Fernkampfangriffswurf:* +4, Reichweite 24/96 m, ein Ziel. *Treffer:* 5 (1W6+2) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-hobgoblin',
    challenge_rating: 0.5,
    name: t('Hobgoblin', 'Hobgoblin'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'lawful-evil',
      typeLine: t('Medium Humanoid (Goblinoid), Lawful Evil', 'Mittelgroßer Humanoide (Goblinoid), rechtschaffen böse'),
      armorClass: 18,
      initiative: 1,
      hitPoints: { average: 11, formula: '2d8+2' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([13, 12, 12, 10, 10, 9]),
      details: {
        gear: t('Chain Mail, Longbow, Longsword, Shield', 'Kettenpanzer, Langbogen, Langschwert, Schild'),
        senses: t('Darkvision 60 ft.; Passive Perception 10', 'Dunkelsicht 18 m; Passive Wahrnehmung 10'),
        languages: t('Common, Goblin', 'Gemeinsprache, Goblinisch'),
      },
      passivePerception: 10,
      challengeRating: 0.5,
      xp: 100,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Martial Advantage | Kampfvorteil',
              'Once per turn, the hobgoblin can deal an extra 7 (2d6) damage to a creature it hits with a weapon attack if that creature is within 5 feet of an ally of the hobgoblin that isn’t incapacitated.',
              'Einmal pro Zug kann der Hobgoblin einer Kreatur, die er mit einem Waffenangriff trifft, zusätzlich 7 (2W6) Schaden zufügen, wenn sich diese Kreatur im Abstand von bis zu 1,5 Metern von einem Verbündeten des Hobgoblins befindet, der nicht kampfunfähig ist.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Longsword | Langschwert',
              '*Melee Weapon Attack:* +3 to hit, reach 5 ft., one target. *Hit:* 5 (1d8 + 1) slashing damage, or 6 (1d10 + 1) slashing damage if used with two hands.',
              '*Nahkampfangriffswurf:* +3, Reichweite 1,5 m, ein Ziel. *Treffer:* 5 (1W8+1) Hiebschaden oder, beidhändig geführt, 6 (1W10+1) Hiebschaden.',
            ),
            entry(
              'Longbow | Langbogen',
              '*Ranged Weapon Attack:* +3 to hit, range 150/600 ft., one target. *Hit:* 5 (1d8 + 1) piercing damage.',
              '*Fernkampfangriffswurf:* +3, Reichweite 45/180 m, ein Ziel. *Treffer:* 5 (1W8+1) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-bugbear',
    challenge_rating: 1,
    name: t('Bugbear', 'Grottenschrat'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'chaotic-evil',
      typeLine: t('Medium Humanoid (Goblinoid), Chaotic Evil', 'Mittelgroßer Humanoide (Goblinoid), chaotisch böse'),
      armorClass: 16,
      initiative: 2,
      hitPoints: { average: 27, formula: '5d8+5' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([15, 14, 13, 8, 11, 9]),
      details: {
        skills: t('Stealth +6, Survival +2', 'Heimlichkeit +6, Überlebenskunst +2'),
        gear: t('Hide Armor, Javelin, Morningstar, Shield', 'Fellrüstung, Morgenstern, Schild, Wurfspeer'),
        senses: t('Darkvision 60 ft.; Passive Perception 10', 'Dunkelsicht 18 m; Passive Wahrnehmung 10'),
        languages: t('Common, Goblin', 'Gemeinsprache, Goblinisch'),
      },
      passivePerception: 10,
      challengeRating: 1,
      xp: 200,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Brute | Rohling',
              'A melee weapon deals one extra die of its damage when the bugbear hits with it (included in the attack).',
              'Trifft der Grottenschrat mit einer Nahkampfwaffe, verursacht sie einen zusätzlichen Schadenswürfel (im Angriff berücksichtigt).',
            ),
            entry(
              'Surprise Attack | Überraschungsangriff',
              'If the bugbear surprises a creature and hits it with an attack during the first round of combat, the target takes an extra 7 (2d6) damage from the attack.',
              'Überrascht der Grottenschrat eine Kreatur und trifft sie in der ersten Kampfrunde mit einem Angriff, erleidet das Ziel durch den Angriff zusätzlich 7 (2W6) Schaden.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Morningstar | Morgenstern',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 11 (2d8 + 2) piercing damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 11 (2W8+2) Stichschaden.',
            ),
            entry(
              'Javelin | Wurfspeer',
              '*Melee or Ranged Weapon Attack:* +4 to hit, reach 5 ft. or range 30/120 ft., one target. *Hit:* 9 (2d6 + 2) piercing damage in melee or 5 (1d6 + 2) piercing damage at range.',
              '*Nah- oder Fernkampfangriffswurf:* +4, Reichweite 1,5 m oder Reichweite 9/36 m, ein Ziel. *Treffer:* 9 (2W6+2) Stichschaden im Nahkampf oder 5 (1W6+2) Stichschaden auf Entfernung.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-kobold',
    challenge_rating: 0.125,
    name: t('Kobold', 'Kobold'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['small'],
      creatureType: 'humanoid',
      alignment: 'lawful-evil',
      typeLine: t('Small Humanoid (Kobold), Lawful Evil', 'Kleiner Humanoide (Kobold), rechtschaffen böse'),
      armorClass: 12,
      initiative: 2,
      hitPoints: { average: 5, formula: '2d6-2' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([7, 15, 9, 8, 7, 8]),
      details: {
        gear: t('Dagger, Sling', 'Dolch, Schleuder'),
        senses: t('Darkvision 60 ft.; Passive Perception 8', 'Dunkelsicht 18 m; Passive Wahrnehmung 8'),
        languages: t('Common, Draconic', 'Drakonisch, Gemeinsprache'),
      },
      passivePerception: 8,
      challengeRating: 0.125,
      xp: 25,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry('Sunlight Sensitivity | Empfindlich gegenüber Sonnenlicht', SUNLIGHT_EN('kobold'), SUNLIGHT_DE('der Kobold')),
            entry(PACK_TACTICS, PACK_TACTICS_EN('kobold', 'kobold’s'), PACK_TACTICS_DE('Der Kobold')),
          ],
        },
        actions: {
          entries: [
            entry(
              'Dagger | Dolch',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 4 (1d4 + 2) piercing damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, ein Ziel. *Treffer:* 4 (1W4+2) Stichschaden.',
            ),
            entry(
              'Sling | Schleuder',
              '*Ranged Weapon Attack:* +4 to hit, range 30/120 ft., one target. *Hit:* 4 (1d4 + 2) bludgeoning damage.',
              '*Fernkampfangriffswurf:* +4, Reichweite 9/36 m, ein Ziel. *Treffer:* 4 (1W4+2) Wuchtschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-gnoll',
    challenge_rating: 0.5,
    name: t('Gnoll', 'Gnoll'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'chaotic-evil',
      typeLine: t('Medium Humanoid (Gnoll), Chaotic Evil', 'Mittelgroßer Humanoide (Gnoll), chaotisch böse'),
      armorClass: 15,
      initiative: 1,
      hitPoints: { average: 22, formula: '5d8' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([14, 12, 11, 6, 10, 7]),
      details: {
        gear: t('Hide Armor, Longbow, Shield, Spear', 'Fellrüstung, Langbogen, Schild, Speer'),
        senses: t('Darkvision 60 ft.; Passive Perception 10', 'Dunkelsicht 18 m; Passive Wahrnehmung 10'),
        languages: t('Gnoll', 'Gnollisch'),
      },
      passivePerception: 10,
      challengeRating: 0.5,
      xp: 100,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Rampage | Amoklauf',
              'When the gnoll reduces a creature to 0 hit points with a melee attack on its turn, the gnoll can take a bonus action to move up to half its speed and make a bite attack.',
              'Senkt der Gnoll in seinem Zug die Trefferpunkte einer Kreatur mit einem Nahkampfangriff auf 0, kann er als Bonusaktion bis zur Hälfte seiner Bewegungsrate zurücklegen und einen Bissangriff ausführen.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Bite | Biss',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one creature. *Hit:* 4 (1d4 + 2) piercing damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, eine Kreatur. *Treffer:* 4 (1W4+2) Stichschaden.',
            ),
            entry(
              'Spear | Speer',
              '*Melee or Ranged Weapon Attack:* +4 to hit, reach 5 ft. or range 20/60 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage if used with two hands to make a melee attack.',
              '*Nah- oder Fernkampfangriffswurf:* +4, Reichweite 1,5 m oder Reichweite 6/18 m, ein Ziel. *Treffer:* 5 (1W6+2) Stichschaden oder, beidhändig im Nahkampf geführt, 6 (1W8+2) Stichschaden.',
            ),
            entry(
              'Longbow | Langbogen',
              '*Ranged Weapon Attack:* +3 to hit, range 150/600 ft., one target. *Hit:* 5 (1d8 + 1) piercing damage.',
              '*Fernkampfangriffswurf:* +3, Reichweite 45/180 m, ein Ziel. *Treffer:* 5 (1W8+1) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-sahuagin',
    challenge_rating: 0.5,
    name: t('Sahuagin', 'Sahuagin'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'lawful-evil',
      typeLine: t('Medium Humanoid (Sahuagin), Lawful Evil', 'Mittelgroßer Humanoide (Sahuagin), rechtschaffen böse'),
      armorClass: 12,
      initiative: 0,
      hitPoints: { average: 22, formula: '4d8+4' },
      speed: { walk: 30, swim: 40 },
      speedText: t('30 ft., Swim 40 ft.', '9 m, Schwimmen 12 m'),
      abilities: abilities([13, 11, 12, 12, 13, 9]),
      details: {
        skills: t('Perception +5', 'Wahrnehmung +5'),
        gear: t('Spear', 'Speer'),
        senses: t('Darkvision 120 ft.; Passive Perception 15', 'Dunkelsicht 36 m; Passive Wahrnehmung 15'),
        languages: t('Sahuagin', 'Sahuaginisch'),
      },
      passivePerception: 15,
      challengeRating: 0.5,
      xp: 100,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(BLOOD_FRENZY, BLOOD_FRENZY_EN('sahuagin'), BLOOD_FRENZY_DE('Der Sahuagin')),
            entry(
              'Limited Amphibiousness | Begrenzt amphibisch',
              'The sahuagin can breathe air and water, but it needs to be submerged at least once every 4 hours to avoid suffocating.',
              'Der Sahuagin kann Luft und Wasser atmen, muss aber mindestens alle vier Stunden einmal untertauchen, um nicht zu ersticken.',
            ),
            entry(
              'Shark Telepathy | Haitelepathie',
              'The sahuagin can magically command any shark within 120 feet of it, using a limited telepathy.',
              'Der Sahuagin kann jedem Hai im Abstand von bis zu 36 Metern von ihm mit einer begrenzten Telepathie auf magische Weise Befehle erteilen.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Multiattack | Mehrfachangriff',
              'The sahuagin makes two melee attacks: one with its bite and one with its claws or spear.',
              'Der Sahuagin führt zwei Nahkampfangriffe aus: einen mit seinem Biss und einen mit seinen Klauen oder seinem Speer.',
            ),
            entry(
              'Bite | Biss',
              '*Melee Weapon Attack:* +3 to hit, reach 5 ft., one target. *Hit:* 3 (1d4 + 1) piercing damage.',
              '*Nahkampfangriffswurf:* +3, Reichweite 1,5 m, ein Ziel. *Treffer:* 3 (1W4+1) Stichschaden.',
            ),
            entry(
              'Claws | Klauen',
              '*Melee Weapon Attack:* +3 to hit, reach 5 ft., one target. *Hit:* 3 (1d4 + 1) slashing damage.',
              '*Nahkampfangriffswurf:* +3, Reichweite 1,5 m, ein Ziel. *Treffer:* 3 (1W4+1) Hiebschaden.',
            ),
            entry(
              'Spear | Speer',
              '*Melee or Ranged Weapon Attack:* +3 to hit, reach 5 ft. or range 20/60 ft., one target. *Hit:* 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) piercing damage if used with two hands to make a melee attack.',
              '*Nah- oder Fernkampfangriffswurf:* +3, Reichweite 1,5 m oder Reichweite 6/18 m, ein Ziel. *Treffer:* 4 (1W6+1) Stichschaden oder, beidhändig im Nahkampf geführt, 5 (1W8+1) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-merfolk',
    challenge_rating: 0.125,
    name: t('Merfolk', 'Meervolk'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'neutral',
      typeLine: t('Medium Humanoid (Merfolk), Neutral', 'Mittelgroßer Humanoide (Meervolk), neutral'),
      armorClass: 11,
      initiative: 1,
      hitPoints: { average: 11, formula: '2d8+2' },
      speed: { walk: 10, swim: 40 },
      speedText: t('10 ft., Swim 40 ft.', '3 m, Schwimmen 12 m'),
      abilities: abilities([10, 13, 12, 11, 11, 12]),
      details: {
        skills: t('Perception +2', 'Wahrnehmung +2'),
        gear: t('Spear', 'Speer'),
        senses: t('Passive Perception 12', 'Passive Wahrnehmung 12'),
        languages: t('Common, Primordial (Aquan)', 'Gemeinsprache, Urtümlich (Aqual)'),
      },
      passivePerception: 12,
      challengeRating: 0.125,
      xp: 25,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [entry('Amphibious | Amphibisch', 'The merfolk can breathe air and water.', 'Das Meervolk kann Luft und Wasser atmen.')],
        },
        actions: {
          entries: [
            entry(
              'Spear | Speer',
              '*Melee or Ranged Weapon Attack:* +2 to hit, reach 5 ft. or range 20/60 ft., one target. *Hit:* 3 (1d6) piercing damage, or 4 (1d8) piercing damage if used with two hands to make a melee attack.',
              '*Nah- oder Fernkampfangriffswurf:* +2, Reichweite 1,5 m oder Reichweite 6/18 m, ein Ziel. *Treffer:* 3 (1W6) Stichschaden oder, beidhändig im Nahkampf geführt, 4 (1W8) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-azer',
    challenge_rating: 2,
    name: t('Azer', 'Azer'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'elemental',
      alignment: 'lawful-neutral',
      typeLine: t('Medium Elemental, Lawful Neutral', 'Mittelgroßer Elementar, rechtschaffen neutral'),
      armorClass: 17,
      initiative: 1,
      hitPoints: { average: 39, formula: '6d8+12' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([17, 12, 15, 12, 13, 10], { con: 4 }),
      details: {
        immunities: t('Fire, Poison; Poisoned', 'Feuer, Gift; Vergiftet'),
        gear: t('Shield, Warhammer', 'Kriegshammer, Schild'),
        senses: t('Passive Perception 11', 'Passive Wahrnehmung 11'),
        languages: t('Primordial (Ignan)', 'Urtümlich (Ignal)'),
      },
      passivePerception: 11,
      challengeRating: 2,
      xp: 450,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Heated Body | Glühender Körper',
              'A creature that touches the azer or hits it with a melee attack while within 5 feet of it takes 5 (1d10) fire damage.',
              'Eine Kreatur, die den Azer berührt oder ihn mit einem Nahkampfangriff trifft, während sie sich im Abstand von bis zu 1,5 Metern von ihm befindet, erleidet 5 (1W10) Feuerschaden.',
            ),
            entry(
              'Heated Weapons | Glühende Waffen',
              'When the azer hits with a metal melee weapon, it deals an extra 3 (1d6) fire damage (included in the attack).',
              'Trifft der Azer mit einer Nahkampfwaffe aus Metall, verursacht er zusätzlich 3 (1W6) Feuerschaden (im Angriff berücksichtigt).',
            ),
            entry(
              'Illumination | Beleuchtung',
              'The azer sheds bright light in a 10-foot radius and dim light for an additional 10 feet.',
              'Der Azer spendet in einem Radius von drei Metern helles Licht und in einem Radius von weiteren drei Metern dämmriges Licht.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Warhammer | Kriegshammer',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 7 (1d8 + 3) bludgeoning damage, or 8 (1d10 + 3) bludgeoning damage if used with two hands to make a melee attack, plus 3 (1d6) fire damage.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, ein Ziel. *Treffer:* 7 (1W8+3) Wuchtschaden oder, beidhändig im Nahkampf geführt, 8 (1W10+3) Wuchtschaden, plus 3 (1W6) Feuerschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-centaur',
    challenge_rating: 2,
    name: t('Centaur', 'Zentaur'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['large'],
      creatureType: 'monstrosity',
      alignment: 'neutral-good',
      typeLine: t('Large Monstrosity, Neutral Good', 'Große Monstrosität, neutral gut'),
      armorClass: 12,
      initiative: 2,
      hitPoints: { average: 45, formula: '6d10+12' },
      speed: { walk: 50 },
      speedText: t('50 ft.', '15 m'),
      abilities: abilities([18, 14, 14, 9, 13, 11]),
      details: {
        skills: t('Athletics +6, Perception +3, Survival +3', 'Athletik +6, Überlebenskunst +3, Wahrnehmung +3'),
        gear: t('Longbow, Pike', 'Langbogen, Pike'),
        senses: t('Passive Perception 13', 'Passive Wahrnehmung 13'),
        languages: t('Elvish, Sylvan', 'Elfisch, Sylvanisch'),
      },
      passivePerception: 13,
      challengeRating: 2,
      xp: 450,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Charge | Sturmangriff',
              'If the centaur moves at least 30 feet straight toward a target and then hits it with a pike attack on the same turn, the target takes an extra 10 (3d6) piercing damage.',
              'Bewegt sich der Zentaur mindestens neun Meter geradlinig auf ein Ziel zu und trifft es dann im selben Zug mit einem Pikenangriff, erleidet das Ziel zusätzlich 10 (3W6) Stichschaden.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Multiattack | Mehrfachangriff',
              'The centaur makes two attacks: one with its pike and one with its hooves or two with its longbow.',
              'Der Zentaur führt zwei Angriffe aus: einen mit seiner Pike und einen mit seinen Hufen oder zwei mit seinem Langbogen.',
            ),
            entry(
              'Pike | Pike',
              '*Melee Weapon Attack:* +6 to hit, reach 10 ft., one target. *Hit:* 9 (1d10 + 4) piercing damage.',
              '*Nahkampfangriffswurf:* +6, Reichweite 3 m, ein Ziel. *Treffer:* 9 (1W10+4) Stichschaden.',
            ),
            entry(
              'Hooves | Hufe',
              '*Melee Weapon Attack:* +6 to hit, reach 5 ft., one target. *Hit:* 11 (2d6 + 4) bludgeoning damage.',
              '*Nahkampfangriffswurf:* +6, Reichweite 1,5 m, ein Ziel. *Treffer:* 11 (2W6+4) Wuchtschaden.',
            ),
            entry(
              'Longbow | Langbogen',
              '*Ranged Weapon Attack:* +4 to hit, range 150/600 ft., one target. *Hit:* 6 (1d8 + 2) piercing damage.',
              '*Fernkampfangriffswurf:* +4, Reichweite 45/180 m, ein Ziel. *Treffer:* 6 (1W8+2) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-minotaur',
    challenge_rating: 3,
    name: t('Minotaur', 'Minotaurus'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['large'],
      creatureType: 'monstrosity',
      alignment: 'chaotic-evil',
      typeLine: t('Large Monstrosity, Chaotic Evil', 'Große Monstrosität, chaotisch böse'),
      armorClass: 14,
      initiative: 0,
      hitPoints: { average: 76, formula: '9d10+27' },
      speed: { walk: 40 },
      speedText: t('40 ft.', '12 m'),
      abilities: abilities([18, 11, 16, 6, 16, 9]),
      details: {
        skills: t('Perception +7', 'Wahrnehmung +7'),
        gear: t('Greataxe', 'Zweihandaxt'),
        senses: t('Darkvision 60 ft.; Passive Perception 17', 'Dunkelsicht 18 m; Passive Wahrnehmung 17'),
        languages: t('Abyssal', 'Abyssisch'),
      },
      passivePerception: 17,
      challengeRating: 3,
      xp: 700,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Charge | Sturmangriff',
              'If the minotaur moves at least 10 feet straight toward a target and then hits it with a gore attack on the same turn, the target takes an extra 9 (2d8) piercing damage. If the target is a creature, it must succeed on a DC 14 Strength saving throw or be pushed up to 10 feet away and knocked prone.',
              'Bewegt sich der Minotaurus mindestens drei Meter geradlinig auf ein Ziel zu und trifft es dann im selben Zug mit einem Hornangriff, erleidet das Ziel zusätzlich 9 (2W8) Stichschaden. Ist das Ziel eine Kreatur, muss es einen Stärkerettungswurf gegen SG 14 bestehen, sonst wird es bis zu drei Meter weit weggestoßen und umgestoßen, sodass es liegend ist.',
            ),
            entry(
              'Labyrinthine Recall | Labyrinthgedächtnis',
              'The minotaur can perfectly recall any path it has traveled.',
              'Der Minotaurus kann sich an jeden Weg, den er je zurückgelegt hat, genau erinnern.',
            ),
            entry(
              'Reckless | Rücksichtslos',
              'At the start of its turn, the minotaur can gain advantage on all melee weapon attack rolls it makes during that turn, but attack rolls against it have advantage until the start of its next turn.',
              'Zu Beginn seines Zugs kann der Minotaurus beschließen, bei allen Nahkampfangriffswürfen mit Waffen in diesem Zug im Vorteil zu sein. Dann sind Angriffswürfe gegen ihn bis zum Beginn seines nächsten Zugs im Vorteil.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Greataxe | Zweihandaxt',
              '*Melee Weapon Attack:* +6 to hit, reach 5 ft., one target. *Hit:* 17 (2d12 + 4) slashing damage.',
              '*Nahkampfangriffswurf:* +6, Reichweite 1,5 m, ein Ziel. *Treffer:* 17 (2W12+4) Hiebschaden.',
            ),
            entry(
              'Gore | Aufspießen',
              '*Melee Weapon Attack:* +6 to hit, reach 5 ft., one target. *Hit:* 13 (2d8 + 4) piercing damage.',
              '*Nahkampfangriffswurf:* +6, Reichweite 1,5 m, ein Ziel. *Treffer:* 13 (2W8+4) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-androsphinx',
    challenge_rating: 17,
    name: t('Androsphinx', 'Androsphinx'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['large'],
      creatureType: 'monstrosity',
      alignment: 'lawful-neutral',
      typeLine: t('Large Monstrosity, Lawful Neutral', 'Große Monstrosität, rechtschaffen neutral'),
      armorClass: 17,
      initiative: 0,
      hitPoints: { average: 199, formula: '19d10+95' },
      speed: { walk: 40, fly: 60 },
      speedText: t('40 ft., Fly 60 ft.', '12 m, Fliegen 18 m'),
      abilities: abilities([22, 10, 20, 16, 18, 23], { dex: 6, con: 11, int: 9, wis: 10 }),
      details: {
        skills: t('Arcana +9, Perception +10, Religion +15', 'Arkane Kunde +9, Religion +15, Wahrnehmung +10'),
        immunities: t(
          'Psychic, Bludgeoning, Piercing, and Slashing from Nonmagical Attacks; Charmed, Frightened',
          'Psychisch, Hieb, Stich und Wucht durch nichtmagische Angriffe; Bezaubert, Verängstigt',
        ),
        senses: t('Truesight 120 ft.; Passive Perception 20', 'Wahrer Blick 36 m; Passive Wahrnehmung 20'),
        languages: t('Common, Sphinx', 'Gemeinsprache, Sphinxisch'),
      },
      passivePerception: 20,
      challengeRating: 17,
      xp: 18000,
      proficiencyBonus: 6,
      sections: {
        traits: {
          entries: [
            entry(
              'Inscrutable | Undurchschaubar',
              'The sphinx is immune to any effect that would sense its emotions or read its thoughts, as well as any divination spell that it refuses. Wisdom (Insight) checks made to ascertain the sphinx’s intentions or sincerity have disadvantage.',
              'Die Sphinx ist immun gegen jeden Effekt, der ihre Gefühle wahrnehmen oder ihre Gedanken lesen würde, sowie gegen jeden Erkenntniszauber, den sie ablehnt. Weisheitswürfe (Motiv erkennen) zum Ermitteln ihrer Absichten oder ihrer Aufrichtigkeit sind im Nachteil.',
            ),
            entry('Magic Weapons | Magische Waffen', 'The sphinx’s weapon attacks are magical.', 'Die Waffenangriffe der Sphinx sind magisch.'),
            entry(
              'Spellcasting | Zauberwirken',
              'The sphinx is a 12th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 18, +10 to hit with spell attacks). It requires no material components to cast its spells. The sphinx has the following cleric spells prepared:\n\n**Cantrips (at will):** *Sacred Flame*, *Spare the Dying*, *Thaumaturgy*\n\n**1st Level (4 slots):** *Command*, *Detect Evil and Good*, *Detect Magic*\n\n**2nd Level (3 slots):** *Lesser Restoration*, *Zone of Truth*\n\n**3rd Level (3 slots):** *Dispel Magic*, *Tongues*\n\n**4th Level (3 slots):** *Banishment*, *Freedom of Movement*\n\n**5th Level (2 slots):** *Flame Strike*, *Greater Restoration*\n\n**6th Level (1 slot):** *Heroes’ Feast*',
              'Die Sphinx ist eine Zauberwirkerin der 12. Stufe. Ihr Attribut zum Zauberwirken ist Weisheit (Zauberrettungswurf-SG 18, +10 auf Treffer mit Zauberangriffen). Sie benötigt keine Materialkomponenten, um ihre Zauber zu wirken. Die Sphinx hat die folgenden Klerikerzauber vorbereitet:\n\n**Zaubertricks (beliebig oft):** *Heilige Flamme*, *Thaumaturgie*, *Verschonung der Sterbenden*\n\n**1. Grad (4 Zauberplätze):** *Befehl*, *Gutes und Böses entdecken*, *Magie entdecken*\n\n**2. Grad (3 Zauberplätze):** *Schwache Genesung*, *Zone der Wahrheit*\n\n**3. Grad (3 Zauberplätze):** *Magie bannen*, *Zungen*\n\n**4. Grad (3 Zauberplätze):** *Bewegungsfreiheit*, *Verbannung*\n\n**5. Grad (2 Zauberplätze):** *Flammenschlag*, *Vollständige Genesung*\n\n**6. Grad (1 Zauberplatz):** *Heldenmahl*',
            ),
          ],
        },
        actions: {
          entries: [
            entry('Multiattack | Mehrfachangriff', 'The sphinx makes two claw attacks.', 'Die Sphinx führt zwei Klauenangriffe aus.'),
            entry(
              'Claw | Klauen',
              '*Melee Weapon Attack:* +12 to hit, reach 5 ft., one target. *Hit:* 17 (2d10 + 6) slashing damage.',
              '*Nahkampfangriffswurf:* +12, Reichweite 1,5 m, ein Ziel. *Treffer:* 17 (2W10+6) Hiebschaden.',
            ),
            entry(
              'Roar (3/Day) | Brüllen (3-mal täglich)',
              'The sphinx emits a magical roar. Each time it roars before finishing a long rest, the roar is louder and the effect is different, as detailed below. Each creature within 500 feet of the sphinx and able to hear the roar must make a saving throw.',
              'Die Sphinx stößt ein magisches Brüllen aus. Jedes Mal, wenn sie brüllt, bevor sie eine lange Rast beendet, ist das Brüllen lauter und hat einen anderen Effekt, wie unten beschrieben. Jede Kreatur im Abstand von bis zu 150 Metern von der Sphinx, die das Brüllen hören kann, muss einen Rettungswurf ablegen.',
            ),
            entry(
              'First Roar | Erstes Brüllen',
              'Each creature that fails a DC 18 Wisdom saving throw is frightened for 1 minute. A frightened creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.',
              'Jede Kreatur, der ein Weisheitsrettungswurf gegen SG 18 misslingt, ist eine Minute lang verängstigt. Eine verängstigte Kreatur kann den Rettungswurf am Ende jedes ihrer Züge wiederholen und den Effekt bei einem Erfolg für sich beenden.',
            ),
            entry(
              'Second Roar | Zweites Brüllen',
              'Each creature that fails a DC 18 Wisdom saving throw is deafened and frightened for 1 minute. A frightened creature is paralyzed and can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.',
              'Jede Kreatur, der ein Weisheitsrettungswurf gegen SG 18 misslingt, ist eine Minute lang taub und verängstigt. Eine verängstigte Kreatur ist gelähmt und kann den Rettungswurf am Ende jedes ihrer Züge wiederholen und den Effekt bei einem Erfolg für sich beenden.',
            ),
            entry(
              'Third Roar | Drittes Brüllen',
              'Each creature makes a DC 18 Constitution saving throw. On a failed save, a creature takes 44 (8d10) thunder damage and is knocked prone. On a successful save, the creature takes half as much damage and isn’t knocked prone.',
              'Jede Kreatur legt einen Konstitutionsrettungswurf gegen SG 18 ab. Bei einem Misserfolg erleidet sie 44 (8W10) Schallschaden und wird umgestoßen, sodass sie liegend ist. Bei einem Erfolg erleidet sie nur die Hälfte des Schadens und wird nicht umgestoßen.',
            ),
          ],
        },
        legendaryActions: {
          intro: t(
            '*The sphinx can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature’s turn. The sphinx regains spent legendary actions at the start of its turn.*',
            '*Die Sphinx kann drei legendäre Aktionen ausführen und wählt sie aus den unten stehenden Optionen. Sie kann jeweils nur eine Option nutzen, und nur am Ende des Zugs einer anderen Kreatur. Zu Beginn ihres Zugs stehen der Sphinx wieder alle verbrauchten legendären Aktionen zur Verfügung.*',
          ),
          entries: [
            entry('Claw Attack | Klauenangriff', 'The sphinx makes one claw attack.', 'Die Sphinx führt einen Klauenangriff aus.'),
            entry(
              'Teleport (Costs 2 Actions) | Teleportieren (kostet 2 Aktionen)',
              'The sphinx magically teleports, along with any equipment it is wearing or carrying, up to 120 feet to an unoccupied space it can see.',
              'Die Sphinx teleportiert sich auf magische Weise zusammen mit aller Ausrüstung, die sie trägt oder mitführt, bis zu 36 Meter weit in einen freien Bereich, den sie sehen kann.',
            ),
            entry(
              'Cast a Spell (Costs 3 Actions) | Zauber wirken (kostet 3 Aktionen)',
              'The sphinx casts a spell from its list of prepared spells, using a spell slot as normal.',
              'Die Sphinx wirkt einen Zauber aus ihrer Liste vorbereiteter Zauber und verbraucht dabei wie üblich einen Zauberplatz.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-gynosphinx',
    challenge_rating: 11,
    name: t('Gynosphinx', 'Gynosphinx'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['large'],
      creatureType: 'monstrosity',
      alignment: 'lawful-neutral',
      typeLine: t('Large Monstrosity, Lawful Neutral', 'Große Monstrosität, rechtschaffen neutral'),
      armorClass: 17,
      initiative: 2,
      hitPoints: { average: 136, formula: '16d10+48' },
      speed: { walk: 40, fly: 60 },
      speedText: t('40 ft., Fly 60 ft.', '12 m, Fliegen 18 m'),
      abilities: abilities([18, 15, 16, 18, 18, 18]),
      details: {
        skills: t('Arcana +12, History +12, Perception +8, Religion +8', 'Arkane Kunde +12, Geschichte +12, Religion +8, Wahrnehmung +8'),
        resistances: t('Bludgeoning, Piercing, and Slashing from Nonmagical Attacks', 'Hieb, Stich und Wucht durch nichtmagische Angriffe'),
        immunities: t('Psychic; Charmed, Frightened', 'Psychisch; Bezaubert, Verängstigt'),
        senses: t('Truesight 120 ft.; Passive Perception 18', 'Wahrer Blick 36 m; Passive Wahrnehmung 18'),
        languages: t('Common, Sphinx', 'Gemeinsprache, Sphinxisch'),
      },
      passivePerception: 18,
      challengeRating: 11,
      xp: 7200,
      proficiencyBonus: 4,
      sections: {
        traits: {
          entries: [
            entry(
              'Inscrutable | Undurchschaubar',
              'The sphinx is immune to any effect that would sense its emotions or read its thoughts, as well as any divination spell that it refuses. Wisdom (Insight) checks made to ascertain the sphinx’s intentions or sincerity have disadvantage.',
              'Die Sphinx ist immun gegen jeden Effekt, der ihre Gefühle wahrnehmen oder ihre Gedanken lesen würde, sowie gegen jeden Erkenntniszauber, den sie ablehnt. Weisheitswürfe (Motiv erkennen) zum Ermitteln ihrer Absichten oder ihrer Aufrichtigkeit sind im Nachteil.',
            ),
            entry('Magic Weapons | Magische Waffen', 'The sphinx’s weapon attacks are magical.', 'Die Waffenangriffe der Sphinx sind magisch.'),
            entry(
              'Spellcasting | Zauberwirken',
              'The sphinx is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 16, +8 to hit with spell attacks). It requires no material components to cast its spells. The sphinx has the following wizard spells prepared:\n\n**Cantrips (at will):** *Mage Hand*, *Minor Illusion*, *Prestidigitation*\n\n**1st Level (4 slots):** *Detect Magic*, *Identify*, *Shield*\n\n**2nd Level (3 slots):** *Darkness*, *Locate Object*, *Suggestion*\n\n**3rd Level (3 slots):** *Dispel Magic*, *Remove Curse*, *Tongues*\n\n**4th Level (3 slots):** *Banishment*, *Greater Invisibility*\n\n**5th Level (1 slot):** *Legend Lore*',
              'Die Sphinx ist eine Zauberwirkerin der 9. Stufe. Ihr Attribut zum Zauberwirken ist Intelligenz (Zauberrettungswurf-SG 16, +8 auf Treffer mit Zauberangriffen). Sie benötigt keine Materialkomponenten, um ihre Zauber zu wirken. Die Sphinx hat die folgenden Magierzauber vorbereitet:\n\n**Zaubertricks (beliebig oft):** *Einfache Illusion*, *Magierhand*, *Taschenspielerei*\n\n**1. Grad (4 Zauberplätze):** *Identifizieren*, *Magie entdecken*, *Schild*\n\n**2. Grad (3 Zauberplätze):** *Dunkelheit*, *Einflüsterung*, *Gegenstand aufspüren*\n\n**3. Grad (3 Zauberplätze):** *Fluch brechen*, *Magie bannen*, *Zungen*\n\n**4. Grad (3 Zauberplätze):** *Mächtige Unsichtbarkeit*, *Verbannung*\n\n**5. Grad (1 Zauberplatz):** *Sagenkunde*',
            ),
          ],
        },
        actions: {
          entries: [
            entry('Multiattack | Mehrfachangriff', 'The sphinx makes two claw attacks.', 'Die Sphinx führt zwei Klauenangriffe aus.'),
            entry(
              'Claw | Klauen',
              '*Melee Weapon Attack:* +8 to hit, reach 5 ft., one target. *Hit:* 13 (2d8 + 4) slashing damage.',
              '*Nahkampfangriffswurf:* +8, Reichweite 1,5 m, ein Ziel. *Treffer:* 13 (2W8+4) Hiebschaden.',
            ),
          ],
        },
        legendaryActions: {
          intro: t(
            '*The sphinx can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature’s turn. The sphinx regains spent legendary actions at the start of its turn.*',
            '*Die Sphinx kann drei legendäre Aktionen ausführen und wählt sie aus den unten stehenden Optionen. Sie kann jeweils nur eine Option nutzen, und nur am Ende des Zugs einer anderen Kreatur. Zu Beginn ihres Zugs stehen der Sphinx wieder alle verbrauchten legendären Aktionen zur Verfügung.*',
          ),
          entries: [
            entry('Claw Attack | Klauenangriff', 'The sphinx makes one claw attack.', 'Die Sphinx führt einen Klauenangriff aus.'),
            entry(
              'Teleport (Costs 2 Actions) | Teleportieren (kostet 2 Aktionen)',
              'The sphinx magically teleports, along with any equipment it is wearing or carrying, up to 120 feet to an unoccupied space it can see.',
              'Die Sphinx teleportiert sich auf magische Weise zusammen mit aller Ausrüstung, die sie trägt oder mitführt, bis zu 36 Meter weit in einen freien Bereich, den sie sehen kann.',
            ),
            entry(
              'Cast a Spell (Costs 3 Actions) | Zauber wirken (kostet 3 Aktionen)',
              'The sphinx casts a spell from its list of prepared spells, using a spell slot as normal.',
              'Die Sphinx wirkt einen Zauber aus ihrer Liste vorbereiteter Zauber und verbraucht dabei wie üblich einen Zauberplatz.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-flying-sword',
    challenge_rating: 0.25,
    name: t('Flying Sword', 'Fliegendes Schwert'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['small'],
      creatureType: 'construct',
      alignment: 'unaligned',
      typeLine: t('Small Construct, Unaligned', 'Kleines Konstrukt, gesinnungslos'),
      armorClass: 17,
      initiative: 2,
      hitPoints: { average: 17, formula: '5d6' },
      speed: { walk: 0, fly: 50, hover: true },
      speedText: t('0 ft., Fly 50 ft. (hover)', '0 m, Fliegen 15 m (Schweben)'),
      abilities: abilities([12, 15, 11, 1, 5, 1], { dex: 4 }),
      details: {
        immunities: t(
          'Poison, Psychic; Blinded, Charmed, Deafened, Frightened, Paralyzed, Petrified, Poisoned',
          'Gift, Psychisch; Bezaubert, Blind, Gelähmt, Taub, Verängstigt, Vergiftet, Versteinert',
        ),
        senses: t('Blindsight 60 ft. (blind beyond this radius); Passive Perception 7', 'Blindsicht 18 m (darüber hinaus blind); Passive Wahrnehmung 7'),
        languages: t('None', '−'),
      },
      passivePerception: 7,
      challengeRating: 0.25,
      xp: 50,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            ANTIMAGIC('sword', 'Das Schwert', 'es'),
            entry(
              'False Appearance | Falsches Erscheinungsbild',
              'While the sword remains motionless and isn’t flying, it is indistinguishable from a normal sword.',
              'Solange das Schwert sich nicht bewegt und nicht fliegt, ist es nicht von einem gewöhnlichen Schwert zu unterscheiden.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Longsword | Langschwert',
              '*Melee Weapon Attack:* +3 to hit, reach 5 ft., one target. *Hit:* 5 (1d8 + 1) slashing damage.',
              '*Nahkampfangriffswurf:* +3, Reichweite 1,5 m, ein Ziel. *Treffer:* 5 (1W8+1) Hiebschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-rug-of-smothering',
    challenge_rating: 2,
    name: t('Rug of Smothering', 'Teppich des Erstickens'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['large'],
      creatureType: 'construct',
      alignment: 'unaligned',
      typeLine: t('Large Construct, Unaligned', 'Großes Konstrukt, gesinnungslos'),
      armorClass: 12,
      initiative: 2,
      hitPoints: { average: 33, formula: '6d10' },
      speed: { walk: 10 },
      speedText: t('10 ft.', '3 m'),
      abilities: abilities([17, 14, 10, 1, 3, 1]),
      details: {
        immunities: t(
          'Poison, Psychic; Blinded, Charmed, Deafened, Frightened, Paralyzed, Petrified, Poisoned',
          'Gift, Psychisch; Bezaubert, Blind, Gelähmt, Taub, Verängstigt, Vergiftet, Versteinert',
        ),
        senses: t('Blindsight 60 ft. (blind beyond this radius); Passive Perception 6', 'Blindsicht 18 m (darüber hinaus blind); Passive Wahrnehmung 6'),
        languages: t('None', '−'),
      },
      passivePerception: 6,
      challengeRating: 2,
      xp: 450,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            ANTIMAGIC('rug', 'Der Teppich', 'er'),
            entry(
              'Damage Transfer | Schadensübertragung',
              'While it is grappling a creature, the rug takes only half the damage dealt to it, and the creature grappled by the rug takes the other half.',
              'Solange der Teppich eine Kreatur gepackt hält, erleidet er nur die Hälfte des Schadens, der ihm zugefügt wird, und die gepackte Kreatur erleidet die andere Hälfte.',
            ),
            entry(
              'False Appearance | Falsches Erscheinungsbild',
              'While the rug remains motionless, it is indistinguishable from a normal rug.',
              'Solange der Teppich sich nicht bewegt, ist er nicht von einem gewöhnlichen Teppich zu unterscheiden.',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Smother | Ersticken',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one Medium or smaller creature. *Hit:* The creature is grappled (escape DC 13). Until this grapple ends, the target is restrained, blinded, and at risk of suffocating, and the rug can’t smother another target. In addition, at the start of each of the target’s turns, the target takes 10 (2d6 + 3) bludgeoning damage.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, eine höchstens mittelgroße Kreatur. *Treffer:* Die Kreatur ist gepackt (Entkommen SG 13). Bis das Packen endet, ist das Ziel festgesetzt und blind und droht zu ersticken, und der Teppich kann kein anderes Ziel ersticken. Außerdem erleidet das Ziel zu Beginn jedes seiner Züge 10 (2W6+3) Wuchtschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-shrieker',
    challenge_rating: 0,
    name: t('Shrieker', 'Kreischer'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'plant',
      alignment: 'unaligned',
      typeLine: t('Medium Plant, Unaligned', 'Mittelgroße Pflanze, gesinnungslos'),
      armorClass: 5,
      initiative: -5,
      hitPoints: { average: 13, formula: '3d8' },
      speed: { walk: 0 },
      speedText: t('0 ft.', '0 m'),
      abilities: abilities([1, 1, 10, 1, 3, 1]),
      details: {
        immunities: t('Blinded, Deafened, Frightened', 'Blind, Taub, Verängstigt'),
        senses: t('Blindsight 30 ft. (blind beyond this radius); Passive Perception 6', 'Blindsicht 9 m (darüber hinaus blind); Passive Wahrnehmung 6'),
        languages: t('None', '−'),
      },
      passivePerception: 6,
      challengeRating: 0,
      xp: 10,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'False Appearance | Falsches Erscheinungsbild',
              'While the shrieker remains motionless, it is indistinguishable from an ordinary fungus.',
              'Solange der Kreischer sich nicht bewegt, ist er nicht von einem gewöhnlichen Pilz zu unterscheiden.',
            ),
          ],
        },
        reactions: {
          entries: [
            entry(
              'Shriek | Kreischen',
              'When bright light or a creature is within 30 feet of the shrieker, it emits a shriek audible within 300 feet of it. The shrieker continues to shriek until the disturbance moves out of range and for 1d4 of the shrieker’s turns afterward.',
              'Befindet sich helles Licht oder eine Kreatur im Abstand von bis zu neun Metern vom Kreischer, stößt er einen Schrei aus, der im Abstand von bis zu 90 Metern von ihm zu hören ist. Der Kreischer schreit weiter, bis die Störung sich außer Reichweite bewegt, und danach noch 1W4 seiner Züge lang.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-poisonous-snake',
    challenge_rating: 0.125,
    name: t('Poisonous Snake', 'Giftige Schlange'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['tiny'],
      creatureType: 'beast',
      alignment: 'unaligned',
      typeLine: t('Tiny Beast, Unaligned', 'Winziges Tier, gesinnungslos'),
      armorClass: 13,
      initiative: 3,
      hitPoints: { average: 2, formula: '1d4' },
      speed: { walk: 30, swim: 30 },
      speedText: t('30 ft., Swim 30 ft.', '9 m, Schwimmen 9 m'),
      abilities: abilities([2, 16, 11, 1, 10, 3]),
      details: {
        senses: t('Blindsight 10 ft.; Passive Perception 10', 'Blindsicht 3 m; Passive Wahrnehmung 10'),
        languages: t('None', '−'),
      },
      passivePerception: 10,
      challengeRating: 0.125,
      xp: 25,
      proficiencyBonus: 2,
      sections: {
        actions: {
          entries: [
            entry(
              'Bite | Biss',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 1 piercing damage, and the target must make a DC 10 Constitution saving throw, taking 5 (2d4) poison damage on a failed save, or half as much damage on a successful one.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, ein Ziel. *Treffer:* 1 Stichschaden, und das Ziel muss einen Konstitutionsrettungswurf gegen SG 10 ablegen. Bei einem Misserfolg erleidet es 5 (2W4) Giftschaden, bei einem Erfolg die Hälfte.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-giant-poisonous-snake',
    challenge_rating: 0.25,
    name: t('Giant Poisonous Snake', 'Riesige giftige Schlange'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'beast',
      alignment: 'unaligned',
      typeLine: t('Medium Beast, Unaligned', 'Mittelgroßes Tier, gesinnungslos'),
      armorClass: 14,
      initiative: 4,
      hitPoints: { average: 11, formula: '2d8+2' },
      speed: { walk: 30, swim: 30 },
      speedText: t('30 ft., Swim 30 ft.', '9 m, Schwimmen 9 m'),
      abilities: abilities([10, 18, 13, 2, 10, 3]),
      details: {
        skills: t('Perception +2', 'Wahrnehmung +2'),
        senses: t('Blindsight 10 ft.; Passive Perception 12', 'Blindsicht 3 m; Passive Wahrnehmung 12'),
        languages: t('None', '−'),
      },
      passivePerception: 12,
      challengeRating: 0.25,
      xp: 50,
      proficiencyBonus: 2,
      sections: {
        actions: {
          entries: [
            entry(
              'Bite | Biss',
              '*Melee Weapon Attack:* +6 to hit, reach 10 ft., one target. *Hit:* 6 (1d4 + 4) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 10 (3d6) poison damage on a failed save, or half as much damage on a successful one.',
              '*Nahkampfangriffswurf:* +6, Reichweite 3 m, ein Ziel. *Treffer:* 6 (1W4+4) Stichschaden, und das Ziel muss einen Konstitutionsrettungswurf gegen SG 11 ablegen. Bei einem Misserfolg erleidet es 10 (3W6) Giftschaden, bei einem Erfolg die Hälfte.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-swarm-of-poisonous-snakes',
    challenge_rating: 2,
    name: t('Swarm of Poisonous Snakes', 'Schwarm giftiger Schlangen'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'beast',
      swarmOf: 'tiny',
      alignment: 'unaligned',
      typeLine: t('Medium Swarm of Tiny Beasts, Unaligned', 'Mittelgroßer Schwarm winziger Tiere, gesinnungslos'),
      armorClass: 14,
      initiative: 4,
      hitPoints: { average: 36, formula: '8d8' },
      speed: { walk: 30, swim: 30 },
      speedText: t('30 ft., Swim 30 ft.', '9 m, Schwimmen 9 m'),
      abilities: abilities([8, 18, 11, 1, 10, 3]),
      details: {
        resistances: t('Bludgeoning, Piercing, Slashing', 'Hieb, Stich, Wucht'),
        immunities: t(
          'Charmed, Frightened, Grappled, Paralyzed, Petrified, Prone, Restrained, Stunned',
          'Betäubt, Bezaubert, Festgesetzt, Gelähmt, Gepackt, Liegend, Verängstigt, Versteinert',
        ),
        senses: t('Blindsight 10 ft.; Passive Perception 10', 'Blindsicht 3 m; Passive Wahrnehmung 10'),
        languages: t('None', '−'),
      },
      passivePerception: 10,
      challengeRating: 2,
      xp: 450,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [entry('Swarm | Schwarm', SWARM_EN('snake'), SWARM_DE('eine Schlange'))],
        },
        actions: {
          entries: [
            entry(
              'Bites | Bisse',
              '*Melee Weapon Attack:* +6 to hit, reach 0 ft., one creature in the swarm’s space. *Hit:* 7 (2d6) piercing damage, or 3 (1d6) piercing damage if the swarm has half of its hit points or fewer. The target must make a DC 10 Constitution saving throw, taking 14 (4d6) poison damage on a failed save, or half as much damage on a successful one.',
              '*Nahkampfangriffswurf:* +6, Reichweite 0 m, eine Kreatur im Bereich des Schwarms. *Treffer:* 7 (2W6) Stichschaden oder 3 (1W6) Stichschaden, wenn der Schwarm höchstens die Hälfte seiner Trefferpunkte hat. Das Ziel muss einen Konstitutionsrettungswurf gegen SG 10 ablegen. Bei einem Misserfolg erleidet es 14 (4W6) Giftschaden, bei einem Erfolg die Hälfte.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-quipper',
    challenge_rating: 0,
    name: t('Quipper', 'Quipper'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['tiny'],
      creatureType: 'beast',
      alignment: 'unaligned',
      typeLine: t('Tiny Beast, Unaligned', 'Winziges Tier, gesinnungslos'),
      armorClass: 13,
      initiative: 3,
      hitPoints: { average: 1, formula: '1d4-1' },
      speed: { walk: 0, swim: 40 },
      speedText: t('0 ft., Swim 40 ft.', '0 m, Schwimmen 12 m'),
      abilities: abilities([2, 16, 9, 1, 7, 2]),
      details: {
        senses: t('Darkvision 60 ft.; Passive Perception 8', 'Dunkelsicht 18 m; Passive Wahrnehmung 8'),
        languages: t('None', '−'),
      },
      passivePerception: 8,
      challengeRating: 0,
      xp: 10,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(BLOOD_FRENZY, BLOOD_FRENZY_EN('quipper'), BLOOD_FRENZY_DE('Der Quipper')),
            entry(WATER_BREATHING, WATER_BREATHING_EN('quipper'), WATER_BREATHING_DE('Der Quipper')),
          ],
        },
        actions: {
          entries: [
            entry(
              'Bite | Biss',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 1 piercing damage.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, ein Ziel. *Treffer:* 1 Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-swarm-of-quippers',
    challenge_rating: 1,
    name: t('Swarm of Quippers', 'Quipperschwarm'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'beast',
      swarmOf: 'tiny',
      alignment: 'unaligned',
      typeLine: t('Medium Swarm of Tiny Beasts, Unaligned', 'Mittelgroßer Schwarm winziger Tiere, gesinnungslos'),
      armorClass: 13,
      initiative: 3,
      hitPoints: { average: 28, formula: '8d8-8' },
      speed: { walk: 0, swim: 40 },
      speedText: t('0 ft., Swim 40 ft.', '0 m, Schwimmen 12 m'),
      abilities: abilities([13, 16, 9, 1, 7, 2]),
      details: {
        resistances: t('Bludgeoning, Piercing, Slashing', 'Hieb, Stich, Wucht'),
        immunities: t(
          'Charmed, Frightened, Grappled, Paralyzed, Petrified, Prone, Restrained, Stunned',
          'Betäubt, Bezaubert, Festgesetzt, Gelähmt, Gepackt, Liegend, Verängstigt, Versteinert',
        ),
        senses: t('Darkvision 60 ft.; Passive Perception 8', 'Dunkelsicht 18 m; Passive Wahrnehmung 8'),
        languages: t('None', '−'),
      },
      passivePerception: 8,
      challengeRating: 1,
      xp: 200,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(BLOOD_FRENZY, BLOOD_FRENZY_EN('swarm'), BLOOD_FRENZY_DE('Der Schwarm')),
            entry('Swarm | Schwarm', SWARM_EN('quipper'), SWARM_DE('einen Quipper')),
            entry(WATER_BREATHING, WATER_BREATHING_EN('swarm'), WATER_BREATHING_DE('Der Schwarm')),
          ],
        },
        actions: {
          entries: [
            entry(
              'Bites | Bisse',
              '*Melee Weapon Attack:* +5 to hit, reach 0 ft., one creature in the swarm’s space. *Hit:* 14 (4d6) piercing damage, or 7 (2d6) piercing damage if the swarm has half of its hit points or fewer.',
              '*Nahkampfangriffswurf:* +5, Reichweite 0 m, eine Kreatur im Bereich des Schwarms. *Treffer:* 14 (4W6) Stichschaden oder 7 (2W6) Stichschaden, wenn der Schwarm höchstens die Hälfte seiner Trefferpunkte hat.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-acolyte',
    challenge_rating: 0.25,
    name: t('Acolyte', 'Akolyth'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'any',
      typeLine: t('Medium Humanoid (Any Race), Any Alignment', 'Mittelgroßer Humanoide (beliebiges Volk), beliebige Gesinnung'),
      armorClass: 10,
      initiative: 0,
      hitPoints: { average: 9, formula: '2d8' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([10, 10, 10, 10, 14, 11]),
      details: {
        skills: t('Medicine +4, Religion +2', 'Heilkunde +4, Religion +2'),
        gear: t('Club', 'Knüppel'),
        senses: t('Passive Perception 12', 'Passive Wahrnehmung 12'),
        languages: t('Any one language (usually Common)', 'Eine beliebige Sprache (meist Gemeinsprache)'),
      },
      passivePerception: 12,
      challengeRating: 0.25,
      xp: 50,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Spellcasting | Zauberwirken',
              'The acolyte is a 1st-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 12, +4 to hit with spell attacks). The acolyte has the following cleric spells prepared:\n\n**Cantrips (at will):** *Light*, *Sacred Flame*, *Thaumaturgy*\n\n**1st Level (3 slots):** *Bless*, *Cure Wounds*, *Sanctuary*',
              'Der Akolyth ist ein Zauberwirker der 1. Stufe. Sein Attribut zum Zauberwirken ist Weisheit (Zauberrettungswurf-SG 12, +4 auf Treffer mit Zauberangriffen). Der Akolyth hat die folgenden Klerikerzauber vorbereitet:\n\n**Zaubertricks (beliebig oft):** *Heilige Flamme*, *Licht*, *Thaumaturgie*\n\n**1. Grad (3 Zauberplätze):** *Heiligtum*, *Segnen*, *Wunden heilen*',
            ),
          ],
        },
        actions: {
          entries: [
            entry(
              'Club | Knüppel',
              '*Melee Weapon Attack:* +2 to hit, reach 5 ft., one target. *Hit:* 2 (1d4) bludgeoning damage.',
              '*Nahkampfangriffswurf:* +2, Reichweite 1,5 m, ein Ziel. *Treffer:* 2 (1W4) Wuchtschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-cult-fanatic',
    challenge_rating: 2,
    name: t('Cult Fanatic', 'Kultfanatiker'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'any-non-good',
      typeLine: t('Medium Humanoid (Any Race), Any Non-Good Alignment', 'Mittelgroßer Humanoide (beliebiges Volk), beliebige nicht gute Gesinnung'),
      armorClass: 13,
      initiative: 2,
      hitPoints: { average: 33, formula: '6d8+6' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([11, 14, 12, 10, 13, 14]),
      details: {
        skills: t('Deception +4, Persuasion +4, Religion +2', 'Religion +2, Täuschen +4, Überzeugen +4'),
        gear: t('Dagger, Leather Armor', 'Dolch, Lederrüstung'),
        senses: t('Passive Perception 11', 'Passive Wahrnehmung 11'),
        languages: t('Any one language (usually Common)', 'Eine beliebige Sprache (meist Gemeinsprache)'),
      },
      passivePerception: 11,
      challengeRating: 2,
      xp: 450,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [
            entry(
              'Dark Devotion | Finstere Hingabe',
              'The fanatic has advantage on saving throws against being charmed or frightened.',
              'Der Fanatiker ist bei Rettungswürfen, um nicht bezaubert oder verängstigt zu werden, im Vorteil.',
            ),
            entry(
              'Spellcasting | Zauberwirken',
              'The fanatic is a 4th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 11, +3 to hit with spell attacks). The fanatic has the following cleric spells prepared:\n\n**Cantrips (at will):** *Light*, *Sacred Flame*, *Thaumaturgy*\n\n**1st Level (4 slots):** *Command*, *Inflict Wounds*, *Shield of Faith*\n\n**2nd Level (3 slots):** *Hold Person*, *Spiritual Weapon*',
              'Der Fanatiker ist ein Zauberwirker der 4. Stufe. Sein Attribut zum Zauberwirken ist Weisheit (Zauberrettungswurf-SG 11, +3 auf Treffer mit Zauberangriffen). Der Fanatiker hat die folgenden Klerikerzauber vorbereitet:\n\n**Zaubertricks (beliebig oft):** *Heilige Flamme*, *Licht*, *Thaumaturgie*\n\n**1. Grad (4 Zauberplätze):** *Befehl*, *Schild des Glaubens*, *Wunden verursachen*\n\n**2. Grad (3 Zauberplätze):** *Person festhalten*, *Waffe des Glaubens*',
            ),
          ],
        },
        actions: {
          entries: [
            entry('Multiattack | Mehrfachangriff', 'The fanatic makes two melee attacks.', 'Der Fanatiker führt zwei Nahkampfangriffe aus.'),
            entry(
              'Dagger | Dolch',
              '*Melee or Ranged Weapon Attack:* +4 to hit, reach 5 ft. or range 20/60 ft., one creature. *Hit:* 4 (1d4 + 2) piercing damage.',
              '*Nah- oder Fernkampfangriffswurf:* +4, Reichweite 1,5 m oder Reichweite 6/18 m, eine Kreatur. *Treffer:* 4 (1W4+2) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-thug',
    challenge_rating: 0.5,
    name: t('Thug', 'Schläger'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'any-non-good',
      typeLine: t('Medium Humanoid (Any Race), Any Non-Good Alignment', 'Mittelgroßer Humanoide (beliebiges Volk), beliebige nicht gute Gesinnung'),
      armorClass: 11,
      initiative: 0,
      hitPoints: { average: 32, formula: '5d8+10' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([15, 11, 14, 10, 10, 11]),
      details: {
        skills: t('Intimidation +2', 'Einschüchtern +2'),
        gear: t('Heavy Crossbow, Leather Armor, Mace', 'Lederrüstung, Schwere Armbrust, Streitkolben'),
        senses: t('Passive Perception 10', 'Passive Wahrnehmung 10'),
        languages: t('Any one language (usually Common)', 'Eine beliebige Sprache (meist Gemeinsprache)'),
      },
      passivePerception: 10,
      challengeRating: 0.5,
      xp: 100,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [entry(PACK_TACTICS, PACK_TACTICS_EN('thug', 'thug’s'), PACK_TACTICS_DE('Der Schläger'))],
        },
        actions: {
          entries: [
            entry('Multiattack | Mehrfachangriff', 'The thug makes two melee attacks.', 'Der Schläger führt zwei Nahkampfangriffe aus.'),
            entry(
              'Mace | Streitkolben',
              '*Melee Weapon Attack:* +4 to hit, reach 5 ft., one creature. *Hit:* 5 (1d6 + 2) bludgeoning damage.',
              '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m, eine Kreatur. *Treffer:* 5 (1W6+2) Wuchtschaden.',
            ),
            entry(
              'Heavy Crossbow | Schwere Armbrust',
              '*Ranged Weapon Attack:* +2 to hit, range 100/400 ft., one target. *Hit:* 5 (1d10) piercing damage.',
              '*Fernkampfangriffswurf:* +2, Reichweite 30/120 m, ein Ziel. *Treffer:* 5 (1W10) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-tribal-warrior',
    challenge_rating: 0.125,
    name: t('Tribal Warrior', 'Stammeskrieger'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'any',
      typeLine: t('Medium Humanoid (Any Race), Any Alignment', 'Mittelgroßer Humanoide (beliebiges Volk), beliebige Gesinnung'),
      armorClass: 12,
      initiative: 0,
      hitPoints: { average: 11, formula: '2d8+2' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([13, 11, 12, 8, 11, 8]),
      details: {
        gear: t('Hide Armor, Spear', 'Fellrüstung, Speer'),
        senses: t('Passive Perception 10', 'Passive Wahrnehmung 10'),
        languages: t('Any one language', 'Eine beliebige Sprache'),
      },
      passivePerception: 10,
      challengeRating: 0.125,
      xp: 25,
      proficiencyBonus: 2,
      sections: {
        traits: {
          entries: [entry(PACK_TACTICS, PACK_TACTICS_EN('warrior', 'warrior’s'), PACK_TACTICS_DE('Der Krieger'))],
        },
        actions: {
          entries: [
            entry(
              'Spear | Speer',
              '*Melee or Ranged Weapon Attack:* +3 to hit, reach 5 ft. or range 20/60 ft., one target. *Hit:* 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) piercing damage if used with two hands to make a melee attack.',
              '*Nah- oder Fernkampfangriffswurf:* +3, Reichweite 1,5 m oder Reichweite 6/18 m, ein Ziel. *Treffer:* 4 (1W6+1) Stichschaden oder, beidhändig im Nahkampf geführt, 5 (1W8+1) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
  {
    slug: 'srd51-veteran',
    challenge_rating: 3,
    name: t('Veteran', 'Veteran'),
    description: t('', ''),
    data: {
      edition: '5.1',
      sizes: ['medium'],
      creatureType: 'humanoid',
      alignment: 'any',
      typeLine: t('Medium Humanoid (Any Race), Any Alignment', 'Mittelgroßer Humanoide (beliebiges Volk), beliebige Gesinnung'),
      armorClass: 17,
      initiative: 1,
      hitPoints: { average: 58, formula: '9d8+18' },
      speed: { walk: 30 },
      speedText: t('30 ft.', '9 m'),
      abilities: abilities([16, 13, 14, 10, 11, 10]),
      details: {
        skills: t('Athletics +5, Perception +2', 'Athletik +5, Wahrnehmung +2'),
        gear: t('Heavy Crossbow, Longsword, Shortsword, Splint Armor', 'Kurzschwert, Langschwert, Schienenpanzer, Schwere Armbrust'),
        senses: t('Passive Perception 12', 'Passive Wahrnehmung 12'),
        languages: t('Any one language (usually Common)', 'Eine beliebige Sprache (meist Gemeinsprache)'),
      },
      passivePerception: 12,
      challengeRating: 3,
      xp: 700,
      proficiencyBonus: 2,
      sections: {
        actions: {
          entries: [
            entry(
              'Multiattack | Mehrfachangriff',
              'The veteran makes two longsword attacks. If it has a shortsword drawn, it can also make a shortsword attack.',
              'Der Veteran führt zwei Langschwertangriffe aus. Hat er ein Kurzschwert gezogen, kann er außerdem einen Kurzschwertangriff ausführen.',
            ),
            entry(
              'Longsword | Langschwert',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, ein Ziel. *Treffer:* 7 (1W8+3) Hiebschaden oder, beidhändig geführt, 8 (1W10+3) Hiebschaden.',
            ),
            entry(
              'Shortsword | Kurzschwert',
              '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 6 (1d6 + 3) piercing damage.',
              '*Nahkampfangriffswurf:* +5, Reichweite 1,5 m, ein Ziel. *Treffer:* 6 (1W6+3) Stichschaden.',
            ),
            entry(
              'Heavy Crossbow | Schwere Armbrust',
              '*Ranged Weapon Attack:* +3 to hit, range 100/400 ft., one target. *Hit:* 6 (1d10 + 1) piercing damage.',
              '*Fernkampfangriffswurf:* +3, Reichweite 30/120 m, ein Ziel. *Treffer:* 6 (1W10+1) Stichschaden.',
            ),
          ],
        },
      },
    },
  },
];

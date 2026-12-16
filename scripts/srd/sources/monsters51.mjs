// @ts-check
/**
 * SRD 5.1 creatures that have no counterpart in the SRD 5.2.1 (plan
 * documentation/20261215_plan_session_one_feedback.md, S6; user decision
 * 2026-12-16: a few entries first, creatures only).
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
 * Dexterity modifier, and saves are the ability modifiers (no saving throw
 * proficiencies in these entries). Slugs carry the prefix `srd51-`.
 */

/** @typedef {{ en: string; de: string }} Text */

/** @param {string} en @param {string} de @returns {Text} */
const t = (en, de) => ({ en, de });

/** @param {number[]} scores */
const abilities = (scores) =>
  Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((key, i) => [key, { score: scores[i], save: Math.floor((scores[i] - 10) / 2) }]));

/** @param {string} name @param {string} en @param {string} de */
const entry = (name, en, de) => {
  const [nameEn, nameDe] = name.split(' | ');
  return { name: t(nameEn, nameDe), text: t(en, de) };
};

/** @param {string} who */
const SUNLIGHT_EN = (who) => `While in sunlight, the ${who} has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.`;
/** @param {string} who */
const SUNLIGHT_DE = (who) => `Im Sonnenlicht ist ${who} bei Angriffswürfen sowie bei Weisheitswürfen (Wahrnehmung), die auf Sicht beruhen, im Nachteil.`;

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
];

/**
 * An NPC with a stat block on the character sheet (plan
 * 20261229_plan_npc_like_characters.md, phase 2): the printed values as a
 * derived sheet, and its play state as a character's, so the page, the
 * inventory and the vital values are the same parts for both. Nothing here is
 * stored: changes go back into the stat block's own play state.
 */
import { abilityModifier } from '../rules/srd521/abilities';
import { OTHER_SENSES } from '../rules/srd521/grantEffects';
import type { CharacterSheet } from '../rules/srd521/types';
import type { LocalizedText } from '../srd/content';
import { ABILITIES, SKILLS, SKILL_ABILITY, type Skill } from '../srd/vocabulary';
import type { MonsterData } from '../srd/schema';
import { emptyPlayState, type CarriedPlay, type CharacterPlayState, type PlayLimits } from '../play/state';
import { COMPANION_PLAY_LIMITS, creatureMaxHp } from '../play/companions';
import { limitedEntries, parseNpcStatBlockPlay, type NpcStatBlockPlay } from './statBlock';

type Sense = 'darkvision' | (typeof OTHER_SENSES)[number];

/** Names of skills and senses in the reader's language: a creature of the campaign may have its lines in that language only */
export interface PrintedNames {
  skill: (skill: Skill) => string;
  sense: (sense: Sense) => string;
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What stands behind one of the names in a printed line, in any language it is there in */
function printed(line: LocalizedText | undefined, names: readonly string[], value: string): RegExpExecArray | null {
  const pattern = new RegExp(`(?:^|[^\\p{L}])(?:${names.map(escaped).join('|')})\\s+${value}`, 'iu');
  for (const text of Object.values(line ?? {})) {
    const match = pattern.exec(text.replace(/[−–]/g, '-'));
    if (match) return match;
  }
  return null;
}

function printedRange(data: MonsterData, sense: Sense, names: PrintedNames): number {
  const match = printed(data.details.senses, [sense, names.sense(sense)], '(\\d+(?:[.,]\\d+)?)\\s*(m\\b)?');
  if (!match) return 0;
  const range = Number(match[1].replace(',', '.'));
  // Lines in metres count 1.5 m as 5 ft, as the German SRD does
  return match[2] ? Math.round(range / 1.5) * 5 : range;
}

/** Everything a sheet has that no stat block does, and nobody without values */
function blankSheet(): CharacterSheet {
  const ability = { base: 10, bonus: 0, score: 10, modifier: 0, save: 0, saveProficient: false };
  return {
    level: 1,
    classes: [],
    proficiencyBonus: 0,
    abilities: { str: ability, dex: ability, con: ability, int: ability, wis: ability, cha: ability },
    skills: Object.fromEntries(SKILLS.map((skill) => [skill, { ability: SKILL_ABILITY[skill], proficient: false, expertise: false, bonus: 0 }])) as CharacterSheet['skills'],
    passivePerception: 10,
    passiveInsight: 10,
    passiveInvestigation: 10,
    initiative: 0,
    hitPoints: { max: 0, hitDie: 0, hitDice: 0, dice: [] },
    armorClass: { value: 10, armor: null, shield: null, unarmoredDefense: false },
    speed: 0,
    speeds: { walk: 0 },
    size: null,
    darkvision: 0,
    proficiencies: { armor: [], weaponCategories: [], weapons: [], tools: [], languages: [] },
    resistances: [],
    features: [],
    feats: [],
    counters: {},
    weaponMasteries: [],
    spellcasting: null,
    spellcastingClasses: [],
    spellGroups: [],
    freeCasts: [],
    equipment: { items: [], coins: 0 },
  };
}

/** The sheet of someone without values: only what they carry shows */
export const NO_VALUES: CharacterSheet = blankSheet();

/** The printed values of a stat block as a sheet; nothing is worked out anew, only what isn't printed comes from the scores */
export function blockSheet(data: MonsterData, names: PrintedNames): CharacterSheet {
  const abilities = Object.fromEntries(
    ABILITIES.map((ability) => {
      const { score, save } = data.abilities[ability];
      const modifier = abilityModifier(score);
      return [ability, { base: score, bonus: 0, score, modifier, save, saveProficient: save > modifier }];
    }),
  ) as CharacterSheet['abilities'];
  const skills = Object.fromEntries(
    SKILLS.map((skill) => {
      const ability = SKILL_ABILITY[skill];
      const { modifier } = abilities[ability];
      const match = printed(data.details.skills, [skill.replaceAll('-', ' '), names.skill(skill)], '([+-]\\s?\\d+)');
      const bonus = match ? Number(match[1].replace(/\s/g, '')) : modifier;
      return [skill, { ability, proficient: match !== null, expertise: bonus >= modifier + 2 * data.proficiencyBonus && match !== null, bonus }];
    }),
  ) as CharacterSheet['skills'];
  const { hover: _hover, ...speeds } = data.speed;
  return {
    ...blankSheet(),
    proficiencyBonus: data.proficiencyBonus,
    abilities,
    skills,
    passivePerception: data.passivePerception,
    passiveInsight: 10 + skills.insight.bonus,
    passiveInvestigation: 10 + skills.investigation.bonus,
    initiative: data.initiative,
    hitPoints: { max: creatureMaxHp(data), hitDie: 0, hitDice: 0, dice: [] },
    armorClass: { value: data.armorClass, armor: null, shield: null, unarmoredDefense: false },
    speed: data.speed.walk,
    speeds,
    size: data.sizes[0] ?? null,
    darkvision: printedRange(data, 'darkvision', names),
    creature: {
      speedText: data.speedText,
      senses: Object.fromEntries(OTHER_SENSES.map((sense) => [sense, printedRange(data, sense, names)]).filter(([, range]) => range !== 0)),
      details: data.details,
    },
  };
}

/** Hit points only: a stat block has no slots, hit dice or class uses */
export const blockLimits = (data: MonsterData): PlayLimits => ({ maxHp: creatureMaxHp(data), conModifier: abilityModifier(data.abilities.con.score), slots: [], pact: null, hitDice: [], uses: [], freeCasts: [] });

const CARRIED = ['attuned', 'wear', 'repairs', 'equipped', 'packs', 'liquids', 'stowedFuel', 'doses'] as const satisfies readonly (keyof CarriedPlay)[];
const SHARED = ['damage', 'tempHp', 'tempMax', 'conditions', ...CARRIED] as const;

/** The play state as the sheet's parts read it */
export function asSheetPlay(play: NpcStatBlockPlay): CharacterPlayState {
  const next: Record<string, unknown> = { ...emptyPlayState() };
  for (const key of [...SHARED, 'notes'] as const) if (play[key] !== undefined) next[key] = play[key];
  return next as unknown as CharacterPlayState;
}

/**
 * A change made on the sheet, in the stat block's own play state. What it has
 * no room for (Exhaustion, food and water, death saves) is left out.
 */
export function fromSheetPlay(next: CharacterPlayState, before: NpcStatBlockPlay): NpcStatBlockPlay {
  const play: Record<string, unknown> = { ...before };
  const take = (key: string, value: unknown) => {
    if (value === undefined) delete play[key];
    else play[key] = value;
  };
  for (const key of SHARED) take(key, next[key]);
  // As typed: a space at the end stays while somebody writes
  const notes = (next.notes ?? '').slice(0, COMPANION_PLAY_LIMITS.notes);
  take('notes', notes.trim() ? notes : undefined);
  // Read as it will be read again; a change that would not parse is not made
  return parseNpcStatBlockPlay(play) ?? before;
}

/** Short Rest: uses that a Short or Long Rest brings back */
export function shortRestStatBlock(play: NpcStatBlockPlay, data: MonsterData): NpcStatBlockPlay {
  const back = new Set(limitedEntries(data).filter((entry) => entry.limit.kind === 'rest').map((entry) => entry.key));
  const used = Object.fromEntries(Object.entries(play.used ?? {}).filter(([key]) => !back.has(key)));
  const { used: _used, ...rest } = play;
  return Object.keys(used).length > 0 ? { ...rest, used } : rest;
}

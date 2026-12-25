/**
 * Pursuits (encounter overhaul phase E6, plan section 9). The SRD 5.2.1 has
 * no chase rules: this is a house rule built from SRD terms (Speed, the
 * Athletics, Acrobatics and Stealth skills, passive Perception, Exhaustion),
 * marked as such in the interface. All numbers are defaults.
 *
 * A lead track runs from 0 (caught) to 6 (escaped). Each round every
 * quarry and pursuer picks one move: Run (Strength (Athletics) or Dexterity
 * (Acrobatics), the better one), Hide (quarry, from lead 3: Dexterity
 * (Stealth) against the best passive Perception of the pursuers) or
 * Obstacle (quarry: the check sets a DC the pursuers must reach next round,
 * or their run doesn't count). Speed adds 1 per 10 feet above the slowest
 * mover of the other side. The best runs decide the lead; from the strain
 * round on every runner makes a Constitution save or gains 1 Exhaustion level.
 */
import type { CharacterSheet } from '../rules/srd521/types';
import { abilityModifier } from '../rules/srd521/abilities';
import { ABILITIES, SKILLS, SKILL_ABILITY, type Ability, type Skill } from '../srd/vocabulary';
import { isObject } from '../validate';
import type { Surroundings } from './pursuitEvents';
import { monsterBreath, sheetBreath, type BreathValues } from './pursuitTrack';

export const LEAD_MAX = 6;
export const LEAD_DEFAULT = 2;
export const STRAIN_DEFAULT = 4;
export const HIDE_FROM_LEAD = 3;
export const PURSUIT_MOVES = ['run', 'hide', 'obstacle'] as const;
export type PursuitMove = (typeof PURSUIT_MOVES)[number];
export const PURSUIT_QUARRIES = ['players', 'opponents'] as const;
/** Who flees: the players' side or the opponents */
export type PursuitQuarry = (typeof PURSUIT_QUARRIES)[number];

export interface PursuitSettings {
  /** Start value of the lead track (1 to 5) */
  lead: number;
  /** First round with the strain save */
  strainFrom: number;
  quarry: PursuitQuarry;
  /** Prepared pursuits on the distance track (plan 20261221/05, phase 4): feet between both sides and where it runs */
  distance?: number;
  surroundings?: Surroundings;
}

export const DEFAULT_PURSUIT: PursuitSettings = { lead: LEAD_DEFAULT, strainFrom: STRAIN_DEFAULT, quarry: 'players', surroundings: 'town' };

export const isLead = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= LEAD_MAX - 1;
export const isStrainFrom = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 2 && (value as number) <= 10;

/** Feet between both sides at the start: steps of 5, at most 500 */
export const DISTANCE_MAX = 500;
export const isDistance = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= DISTANCE_MAX && (value as number) % 5 === 0;

/** What a combatant brings to a pursuit */
export interface ChaseValues {
  /** Better of Athletics and Acrobatics */
  run: number;
  stealth: number;
  /** Passive Perception */
  perception: number;
  /** Walking Speed in feet */
  speed: number;
  conSave: number;
  /** Exhaustion level before the encounter (NPCs with class levels) */
  exhaustion?: number;
  /** What free sprints come from (plan 20261221/05, phase 3) */
  breath?: BreathValues;
  /** DC of its Grapple and Shove: 8 + Strength modifier + Proficiency Bonus */
  grab?: number;
  /** Ability modifiers, and the skills that add something else: what gets past a complication (plan 20261221/05, release 2) */
  mods?: Partial<Record<Ability, number>>;
  skills?: Partial<Record<Skill, number>>;
}

const CHECK_MIN = -10;
const CHECK_MAX = 30;

/** What someone adds to a skill check; Athletics and Acrobatics fall back to the better of both, Perception to the passive value */
export function skillBonus(body: ChaseValues | null | undefined, skill: Skill): number {
  if (!body) return 0;
  const known = body.skills?.[skill] ?? body.mods?.[SKILL_ABILITY[skill]];
  if (known !== undefined) return known;
  if (skill === 'athletics' || skill === 'acrobatics') return body.run;
  return skill === 'stealth' ? body.stealth : skill === 'perception' ? body.perception - 10 : 0;
}

/** Skills whose bonus isn't the ability modifier alone */
const ownSkills = (mods: Partial<Record<Ability, number>>, bonusOf: (skill: Skill) => number | null): Partial<Record<Skill, number>> =>
  Object.fromEntries(SKILLS.flatMap((skill) => { const bonus = bonusOf(skill); return bonus === null || bonus === mods[SKILL_ABILITY[skill]] ? [] : [[skill, bonus]]; }));

export { exhaustedSpeed, exhaustionPenalty } from '../play/conditions';

/** DC of the strain save in a round, or null before the strain round: 11 in the first strain round, 1 more each round */
export const strainDc = (round: number, strainFrom: number): number | null => (round >= strainFrom ? 10 + (round - strainFrom + 1) : null);

/** Change of the lead by the difference of the best runs: by 5 or more 2 steps, else 1; a tie changes nothing */
export function leadChange(difference: number): number {
  if (difference >= 5) return 2;
  if (difference > 0) return 1;
  if (difference <= -5) return -2;
  if (difference < 0) return -1;
  return 0;
}

/** Bonus for being faster than the slowest mover of the other side */
export const speedBonus = (speed: number, slowestOther: number | null): number => (slowestOther === null ? 0 : Math.max(0, Math.floor((speed - slowestOther) / 10)));

/** DC of the save against a Grapple or a Shove (SRD 5.2.1, Unarmed Strike) */
export const grabDc = (modifier: number, proficiency: number): number => 8 + modifier + proficiency;

/** From a sheet: a Monk's Martial Arts may use Dexterity instead of Strength */
export const sheetGrabDc = (sheet: CharacterSheet): number =>
  grabDc(sheet.counters['martial-arts'] === undefined ? sheet.abilities.str.modifier : Math.max(sheet.abilities.str.modifier, sheet.abilities.dex.modifier), sheet.proficiencyBonus);

/** Chase values of a stat block: skills from the English skill line, ability modifiers otherwise */
export function monsterChase(data: Record<string, unknown>): ChaseValues | null {
  const abilities = data.abilities as Partial<Record<Ability, { score?: unknown; save?: unknown }>> | undefined;
  const str = abilities?.str?.score;
  const dex = abilities?.dex?.score;
  if (!Number.isInteger(str) || !Number.isInteger(dex)) return null;
  const skills = ((data.details as { skills?: { en?: string } } | undefined)?.skills?.en ?? '').replace(/[−–]/g, '-');
  const skill = (name: string): number | null => {
    const match = new RegExp(`${name}\\s*([+-]\\d+)`, 'i').exec(skills);
    return match ? Number(match[1]) : null;
  };
  const strMod = abilityModifier(str as number);
  const dexMod = abilityModifier(dex as number);
  const speed = (data.speed as { walk?: unknown } | undefined)?.walk;
  const perception = data.passivePerception;
  const con = abilities?.con?.save;
  const breath = monsterBreath(data);
  const mods = Object.fromEntries(ABILITIES.flatMap((ability) => (Number.isInteger(abilities?.[ability]?.score) ? [[ability, abilityModifier(abilities?.[ability]?.score as number)]] : [])));
  return {
    run: Math.max(skill('Athletics') ?? strMod, skill('Acrobatics') ?? dexMod),
    stealth: skill('Stealth') ?? dexMod,
    perception: Number.isInteger(perception) ? (perception as number) : 10,
    speed: Number.isInteger(speed) ? (speed as number) : 30,
    conSave: Number.isInteger(con) ? (con as number) : 0,
    ...(breath ? { breath, grab: grabDc(strMod, breath.proficiency) } : {}),
    mods,
    skills: ownSkills(mods, (name) => skill(name.replaceAll('-', ' '))),
  };
}

/** Chase values of a derived character sheet */
export const sheetChase = (sheet: CharacterSheet): ChaseValues => {
  const mods = Object.fromEntries(ABILITIES.map((ability) => [ability, sheet.abilities[ability].modifier]));
  return {
  run: Math.max(sheet.skills.athletics.bonus, sheet.skills.acrobatics.bonus),
  stealth: sheet.skills.stealth.bonus,
  perception: sheet.passivePerception,
  speed: sheet.speed,
  conSave: sheet.abilities.con.save,
  breath: sheetBreath(sheet),
  grab: sheetGrabDc(sheet),
  mods,
  skills: ownSkills(mods, (skill) => sheet.skills[skill].bonus),
  };
};

const isBonuses = (value: unknown, names: readonly string[]): boolean =>
  isObject(value) && Object.entries(value).every(([name, bonus]) => names.includes(name) && typeof bonus === 'number' && Number.isInteger(bonus) && bonus >= CHECK_MIN && bonus <= CHECK_MAX);

export const isChase = (value: unknown): value is ChaseValues => {
  if (!isObject(value)) return false;
  const entry = value;
  const keys = Object.keys(entry);
  const int = (item: unknown, min: number, max: number) => Number.isInteger(item) && (item as number) >= min && (item as number) <= max;
  return (
    keys.length === 5 + ['exhaustion', 'breath', 'grab', 'mods', 'skills'].filter((key) => entry[key] !== undefined).length &&
    (entry.mods === undefined || isBonuses(entry.mods, ABILITIES)) &&
    (entry.skills === undefined || isBonuses(entry.skills, SKILLS)) &&
    (entry.grab === undefined || int(entry.grab, 1, 40)) &&
    (entry.breath === undefined || (isObject(entry.breath) && Object.keys(entry.breath).length === 2 && int(entry.breath.proficiency, 0, 20) && int(entry.breath.con, -5, 10))) &&
    (entry.exhaustion === undefined || int(entry.exhaustion, 1, 6)) &&
    int(entry.run, -10, 30) &&
    int(entry.stealth, -10, 30) &&
    int(entry.perception, 0, 40) &&
    int(entry.speed, 0, 300) &&
    int(entry.conSave, -10, 30)
  );
};

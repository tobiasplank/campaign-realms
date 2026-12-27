/**
 * What gets in the way during a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, section
 * 5 and phase 4, release 2; house rule): the events and their strict parsers.
 * Entries of the default tables travel by id, so every reader sees them in
 * the own language. What the events do stands in foldComplications.ts, the
 * tables and the draw in complications.ts.
 */
import type { Ability } from '../srd/schema';
import { SKILLS, type Skill } from '../srd/vocabulary';
import { isObject } from '../validate';
import { isAbility, isD20s, isInt, isPid, isText, only, parseRolledDice, type Unknown } from './eventParts';
import { parseDamage } from './eventRules';
import { ROLL_MODES, type AttackMode, type RolledDice } from './eventTypes';
import { SURROUNDINGS } from './pursuitEvents';

export const COMPLICATION_TEXT_MAX = 200;
export const IDEA_TEXT_MAX = 200;
export const WAYS_MAX = 3;
export const LOSS_MAX = 120;
export const DC_MAX = 40;
/** Largest table a die may be rolled on */
const DIE_MAX = 100;

/** A way past: a skill check or a saving throw */
export type Way = { skill: Skill; dc: number } | { save: Ability; dc: number };

export const AFFECTED = ['quarry', 'pursuers', 'all'] as const;
export type Affected = (typeof AFFECTED)[number];

/** Something in the way as everyone sees it: an entry of a default table (`id`) or a DM role's own words */
export type Complication = ({ id: string; text?: undefined } | { text: string; id?: undefined }) & {
  affects: Affected;
  /** None: nobody has to roll, it only sets the scene */
  ways: Way[];
  /** Feet a failure costs, at most half of the way of that turn */
  loss: number;
  /** Damage of a failure, as dice */
  damage?: string;
  /** Takes the sight: the closing step suggests that the quarry is out of sight */
  veil?: true;
};

/**
 * Before the first turn of a round: what the die said and what a DM role
 * made of it. Without an entry the way is free; whoever ends the round sends
 * that when the die says so.
 */
export interface ComplicationEvent {
  t: 'complication';
  /** The round it stands in the way of */
  round: number;
  die?: number;
  entry?: Complication;
}

/** Someone affected describes an own way past */
export interface IdeaEvent {
  t: 'idea';
  round: number;
  pid: string;
  text: string;
}

/** A DM role answers: with a check, without one (`free`), or not at all */
export interface IdeaAnswerEvent {
  t: 'ideaanswer';
  round: number;
  pid: string;
  way?: Way;
  free?: true;
}

/** A quarry throws something in the way of its pursuers, as its action */
export interface ObstructEvent {
  t: 'obstruct';
  pid: string;
}

export type ComplicationEvents = ComplicationEvent | IdeaEvent | IdeaAnswerEvent | ObstructEvent;

/** What a run has to get past: the complication of the round, or what a quarry threw in the way */
export const HURDLES = ['scene', 'thrown'] as const;
export type Hurdle = (typeof HURDLES)[number];

/** The roll that gets a run past something */
export interface PastEntry {
  hurdle: Hurdle;
  /** Which of the ways; an approved idea stands after them */
  way: number;
  mode: AttackMode;
  dice: number[];
  mod: number;
  /** Rolled exactly when the check failed and the entry deals damage */
  harm?: RolledDice;
}

export function parseWay(value: unknown): Way | null {
  if (!isObject(value) || !isInt(value.dc, 1, DC_MAX)) return null;
  if (only(value, ['save', 'dc'])) return isAbility(value.save) ? { save: value.save, dc: value.dc } : null;
  const skill = SKILLS.find((item) => item === value.skill);
  return only(value, ['skill', 'dc']) && skill ? { skill, dc: value.dc } : null;
}

const ENTRY_ID = new RegExp(`^(${SURROUNDINGS.join('|')})-[1-6]$`);
export const isEntryId = (value: unknown): value is string => typeof value === 'string' && ENTRY_ID.test(value);

export function parseComplicationEntry(value: unknown): Complication | null {
  if (!isObject(value) || !only(value, ['id', 'text', 'affects', 'ways', 'loss', 'damage', 'veil'])) return null;
  const { id, text, loss, damage, veil } = value;
  const affects = AFFECTED.find((item) => item === value.affects);
  if (!affects || !isInt(loss, 0, LOSS_MAX) || !Array.isArray(value.ways) || value.ways.length > WAYS_MAX) return null;
  const ways = value.ways.flatMap((item) => parseWay(item) ?? []);
  if (ways.length !== value.ways.length || (veil !== undefined && veil !== true)) return null;
  if (damage !== undefined && (typeof damage !== 'string' || !parseDamage(damage)?.terms.length)) return null;
  const rest: Omit<Complication, 'id' | 'text'> = { affects, ways, loss, ...(damage !== undefined ? { damage } : {}), ...(veil ? { veil: true } : {}) };
  if (id !== undefined) return isEntryId(id) && text === undefined ? { id, ...rest } : null;
  return isText(text, COMPLICATION_TEXT_MAX) ? { text, ...rest } : null;
}

const isRound = (value: unknown): value is number => isInt(value, 1, 10_000);
/** The number of a die rolled in secret, at a fixed length */
export const TABLE_DIE_TEXT = /^\d{3}$/;

export const isTableDie = (value: unknown): value is number => isInt(value, 1, DIE_MAX);

export function parseComplication(value: Unknown): ComplicationEvent | null {
  if (!only(value, ['t', 'round', 'die', 'entry']) || !isRound(value.round) || (value.die !== undefined && !isTableDie(value.die))) return null;
  const entry = value.entry === undefined ? undefined : parseComplicationEntry(value.entry);
  if (entry === null) return null;
  return { t: 'complication', round: value.round, ...(value.die !== undefined ? { die: value.die } : {}), ...(entry ? { entry } : {}) };
}

export const parseIdea = (value: Unknown): IdeaEvent | null =>
  only(value, ['t', 'round', 'pid', 'text']) && isRound(value.round) && isPid(value.pid) && isText(value.text, IDEA_TEXT_MAX) ? { t: 'idea', round: value.round, pid: value.pid, text: value.text } : null;

export function parseIdeaAnswer(value: Unknown): IdeaAnswerEvent | null {
  if (!only(value, ['t', 'round', 'pid', 'way', 'free']) || !isRound(value.round) || !isPid(value.pid)) return null;
  const way = value.way === undefined ? undefined : parseWay(value.way);
  if (way === null || (value.free !== undefined && (value.free !== true || way))) return null;
  return { t: 'ideaanswer', round: value.round, pid: value.pid, ...(way ? { way } : {}), ...(value.free ? { free: true as const } : {}) };
}

export const parseObstruct = (value: Unknown): ObstructEvent | null => (only(value, ['t', 'pid']) && isPid(value.pid) ? { t: 'obstruct', pid: value.pid } : null);

/** What a run got past; null when malformed. Each hurdle stands there once */
export function parsePast(value: unknown): PastEntry[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > HURDLES.length) return null;
  const entries = value.flatMap((item): PastEntry[] => {
    if (!isObject(item) || !only(item, ['hurdle', 'way', 'mode', 'dice', 'mod', 'harm']) || !isInt(item.way, 0, WAYS_MAX) || !isD20s(item.dice, item.mode) || !isInt(item.mod, -30, 30)) return [];
    const hurdle = HURDLES.find((entry) => entry === item.hurdle);
    const mode = ROLL_MODES.find((entry) => entry === item.mode);
    const harm = item.harm === undefined ? undefined : parseRolledDice(item.harm);
    return hurdle && mode && harm !== null ? [{ hurdle, way: item.way, mode, dice: item.dice, mod: item.mod, ...(harm ? { harm } : {}) }] : [];
  });
  return entries.length === value.length && new Set(entries.map((entry) => entry.hurdle)).size === entries.length ? entries : null;
}

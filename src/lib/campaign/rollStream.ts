/**
 * Dice stream of a campaign (plan 20261206_plan_level_up.md, section 5.3;
 * plan 20261215_plan_play_streams_and_casting.md, phases P1 to P3): rolls
 * made for a character in a campaign (starting hit points and ability scores
 * in the character wizard, hit points in the level-up wizard, every roll on
 * the playable sheet) and cast spells are sent as messages of type 'roll' in
 * `campaign_messages`, encrypted with the campaign key. Every member sees
 * them; there is no further check.
 *
 * Format `v: 1`; sheet rolls and casts added optional fields (`modifier`,
 * `total`, `mode`, `natural`) and occasions, so older rolls keep parsing.
 * The answer to a roll a DM role asked for names the request (`ask`).
 *
 * The server only sees sender, campaign, time, size and key version.
 */
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, int, looseObject, obj, str } from '../api/wire';
import { CONDITIONS, type Condition } from '../srd/vocabulary';
import { hasOnly, isObject, isUuid } from '../validate';
import { encryptCampaignMessage, decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys } from './keys';
import { ROLL_KINDS, type RollEntry, type RollKind } from '../play/rollLog';

export const ROLL_MESSAGE_VERSION = 1;
/** Latest rolls the stream shows */
export const ROLL_STREAM_LIMIT = 50;

/** Why the dice were rolled; each reader translates it */
export type RollOccasion =
  | { kind: 'ability-scores' }
  | { kind: 'starting-hit-points'; level: number }
  | { kind: 'hit-points'; level: number }
  /** A roll on the playable sheet; `label` is the roller's own text (skill, weapon, spell) */
  | { kind: 'sheet'; roll: RollKind; label: string }
  /** A spell cast (no dice); `level` 0 for cantrips; `repair` when a repair spell mended an item (`caster` when another character cast it) */
  | { kind: 'cast'; spell: string; level: number; repair?: CastRepair }
  /** An asked roll that was not rolled (no dice): declined, or conditions fail the save by themselves */
  | { kind: 'unrolled'; label: string; fails?: Condition[] };

/** What the player's client sends (without names: those are added on sending) */
export interface RollAnnouncement {
  occasion: RollOccasion;
  /** Dice notation, e.g. `1d8` or `2d8+1d6` */
  formula: string;
  /** One group per set of dice (ability scores: six groups of 4d6); empty for a cast */
  dice: number[] | number[][];
  /** Sheet rolls: the modifier added, the total and how the d20 was rolled */
  modifier?: number;
  total?: number;
  mode?: 'advantage' | 'disadvantage';
  natural?: 'critical' | 'fumble';
  /** Id of the play request this answers */
  ask?: string;
}

/** Decrypted content of a roll message */
export interface RollMessage {
  v: typeof ROLL_MESSAGE_VERSION;
  characterName: string;
  occasion: RollOccasion;
  formula: string;
  groups: number[][];
  modifier?: number;
  total?: number;
  mode?: 'advantage' | 'disadvantage';
  natural?: 'critical' | 'fumble';
  ask?: string;
}

/** A roll message as the stream shows it */
export interface StreamRoll extends RollMessage {
  id: string;
  senderId: string;
  senderName: string;
  createdAt: string;
}

/** Envelope as the API returns it */
export interface MessageEnvelope {
  id: string;
  senderId: string;
  senderName: string;
  createdAt: string;
  keyVersion: number;
  iv: string;
  ciphertext: string;
}

/** Answer of GET /api/campaigns/<id>/messages (chat and rolls) */
export const messagesWire = looseObject({
  messages: arr(obj({ id: str, senderId: str, senderName: str, createdAt: str, keyVersion: int, iv: str, ciphertext: str })),
});

/** Sends one sealed message of the cockpit stream; `toError` raises the area's error */
export const postStreamMessage = (campaignId: string, body: object, toError: ErrorFactory): Promise<unknown> =>
  fetchWire(`/api/campaigns/${campaignId}/messages`, { method: 'POST', body: JSON.stringify(body) }, looseObject({}), toError);

/** Loads the latest messages of one type */
export const fetchStreamMessages = (campaignId: string, type: 'chat' | 'roll' | 'advancement', toError: ErrorFactory): Promise<MessageEnvelope[]> =>
  fetchWire(`/api/campaigns/${campaignId}/messages?type=${type}`, undefined, messagesWire, toError, { requireSuccess: true }).then((body) => body.messages);

const MAX_GROUPS = 20;
const MAX_DICE = 40;
const MAX_TEXT = 200;
const isDie = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 100;
const isLevel = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 20;

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_TEXT;
const isSpellLevel = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 9;
/** Sheet totals and modifiers stay in a range any roll reaches */
const isAmount = (value: unknown): value is number => Number.isInteger(value) && Math.abs(value as number) <= 10000;

export interface CastRepair {
  character: string;
  item: string;
  /** The casting character, when it isn't the one the entry speaks for */
  caster?: string;
}

function parseRepair(value: unknown): CastRepair | null {
  if (!isObject(value) || !hasOnly(value, ['character', 'item', 'caster'])) return null;
  if (!isText(value.character) || !isText(value.item) || (value.caster !== undefined && !isText(value.caster))) return null;
  return { character: value.character, item: value.item, ...(value.caster !== undefined ? { caster: value.caster } : {}) };
}

/** Known conditions, each once; null for anything else */
export function parseConditions(value: unknown): Condition[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const known = CONDITIONS.filter((condition) => value.includes(condition));
  return known.length === value.length ? known : null;
}

function parseOccasion(value: unknown): RollOccasion | null {
  if (!isObject(value)) return null;
  const { kind } = value;
  if (kind === 'sheet') {
    if (!hasOnly(value, ['kind', 'roll', 'label'])) return null;
    const roll = ROLL_KINDS.find((candidate) => candidate === value.roll);
    return roll && isText(value.label) ? { kind, roll, label: value.label } : null;
  }
  if (kind === 'cast') {
    if (!hasOnly(value, ['kind', 'spell', 'level', 'repair']) || !isText(value.spell) || !isSpellLevel(value.level)) return null;
    if (value.repair === undefined) return { kind, spell: value.spell, level: value.level };
    const repair = parseRepair(value.repair);
    return repair ? { kind, spell: value.spell, level: value.level, repair } : null;
  }
  if (kind === 'unrolled') {
    if (!hasOnly(value, ['kind', 'label', 'fails']) || !isText(value.label)) return null;
    if (value.fails === undefined) return { kind, label: value.label };
    const fails = parseConditions(value.fails);
    return fails ? { kind, label: value.label, fails } : null;
  }
  if (!hasOnly(value, ['kind', 'level'])) return null;
  const { level } = value;
  if (kind === 'ability-scores' && level !== undefined) return null;
  if (kind === 'ability-scores') return { kind };
  if ((kind === 'starting-hit-points' || kind === 'hit-points') && isLevel(level)) return { kind, level };
  return null;
}

/** A cast and an asked roll nobody rolled come without dice and formula */
const withoutDice = ({ kind }: RollOccasion) => kind === 'cast' || kind === 'unrolled';

/** Validates decrypted content; null when it isn't a roll of this version */
export function parseRollMessage(value: unknown): RollMessage | null {
  if (!isObject(value) || !hasOnly(value, ['v', 'characterName', 'occasion', 'formula', 'groups', 'modifier', 'total', 'mode', 'natural', 'ask'])) return null;
  const { v, characterName, occasion, formula, groups, modifier, total, mode, natural, ask } = value;
  if (v !== ROLL_MESSAGE_VERSION || typeof characterName !== 'string' || characterName.length > MAX_TEXT) return null;
  const parsedOccasion = parseOccasion(occasion);
  if (!parsedOccasion || !Array.isArray(groups) || groups.length > MAX_GROUPS) return null;
  const cast = withoutDice(parsedOccasion);
  // A cast has neither dice nor formula; a roll needs both (sheet rolls of a fixed amount have one empty group)
  if (cast ? formula !== '' || groups.length > 0 : typeof formula !== 'string' || formula.length === 0 || formula.length > MAX_TEXT || !/^[0-9d+\- ×%]+$/.test(formula)) return null;
  if (!cast && groups.length === 0) return null;
  const sheet = parsedOccasion.kind === 'sheet';
  if (!groups.every((group) => Array.isArray(group) && group.length <= MAX_DICE && (group.length > 0 || sheet) && group.every(isDie))) return null;
  if (!sheet && (modifier !== undefined || total !== undefined || mode !== undefined || natural !== undefined)) return null;
  if (sheet && (!isAmount(modifier) || !isAmount(total))) return null;
  if (mode !== undefined && mode !== 'advantage' && mode !== 'disadvantage') return null;
  if (natural !== undefined && natural !== 'critical' && natural !== 'fumble') return null;
  // Only a roll of the sheet answers one that was asked, or says that there is none
  const answers = sheet || parsedOccasion.kind === 'unrolled';
  if (ask !== undefined ? !answers || !isUuid(ask) : parsedOccasion.kind === 'unrolled') return null;
  return {
    v,
    characterName,
    occasion: parsedOccasion,
    formula: formula as string,
    groups: groups as number[][],
    ...(isAmount(modifier) ? { modifier } : {}),
    ...(isAmount(total) ? { total } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(natural !== undefined ? { natural } : {}),
    ...(isUuid(ask) ? { ask } : {}),
  };
}

/** The stream announcement of a roll made on the playable sheet */
export function sheetRollAnnouncement(entry: RollEntry, ask?: string): RollAnnouncement {
  return {
    occasion: { kind: 'sheet', roll: entry.kind, label: entry.label.slice(0, MAX_TEXT) || entry.kind },
    formula: entry.formula,
    dice: entry.dice,
    modifier: entry.modifier,
    total: entry.total,
    ...(entry.mode !== 'normal' ? { mode: entry.mode } : {}),
    ...(entry.natural ? { natural: entry.natural } : {}),
    ...(ask ? { ask } : {}),
  };
}

/** The answer to an asked roll without dice: conditions fail it (`fails`), or the player declined it */
export const unrolledAnnouncement = (ask: string, label: string, fails?: Condition[]): RollAnnouncement => ({
  occasion: { kind: 'unrolled', label: label.slice(0, MAX_TEXT), ...(fails ? { fails } : {}) },
  formula: '',
  dice: [],
  ask,
});

/** What the stream shows: that somebody declined a roll is for whoever asked for it */
export const showsInStream = ({ occasion }: Pick<RollMessage, 'occasion'>): boolean => occasion.kind !== 'unrolled' || occasion.fails !== undefined;

/** The stream announcement of a cast spell (no dice) */
export const castAnnouncement = (spell: string, level: number, repair?: CastRepair): RollAnnouncement => ({
  occasion: {
    kind: 'cast',
    spell: spell.slice(0, MAX_TEXT),
    level,
    ...(repair
      ? { repair: { character: repair.character.slice(0, MAX_TEXT), item: repair.item.slice(0, MAX_TEXT), ...(repair.caster ? { caster: repair.caster.slice(0, MAX_TEXT) } : {}) } }
      : {}),
  },
  formula: '',
  dice: [],
});

/** Dice notation of a list of dice: [8, 8, 6] becomes `2d8+1d6` */
export function diceFormula(dice: readonly number[]): string {
  const counts = new Map<number, number>();
  for (const die of dice) counts.set(die, (counts.get(die) ?? 0) + 1);
  return [...counts].map(([die, count]) => `${count}d${die}`).join('+');
}

/** The roll's result: the sheet's total, or the sum of the dice */
export const rollTotal = (roll: Pick<RollMessage, 'groups' | 'total'>): number => roll.total ?? roll.groups.flat().reduce((sum, value) => sum + value, 0);

export class RollStreamError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'RollStreamError';
  }
}

/** Encrypts the roll with the current campaign key and sends it */
export async function sendRoll(campaignId: string, identity: Identity, characterName: string, roll: RollAnnouncement): Promise<void> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  const campaignKey = keys.keys.campaign;
  if (!campaignKey) throw new RollStreamError(409, 'campaign key missing');
  const cast = withoutDice(roll.occasion);
  const groups = cast ? [] : ((roll.dice.length > 0 && Array.isArray(roll.dice[0]) ? roll.dice : [roll.dice]) as number[][]);
  const message: RollMessage = {
    v: ROLL_MESSAGE_VERSION,
    characterName: characterName.slice(0, MAX_TEXT),
    occasion: roll.occasion,
    formula: roll.formula,
    groups,
    ...(roll.modifier !== undefined ? { modifier: roll.modifier } : {}),
    ...(roll.total !== undefined ? { total: roll.total } : {}),
    ...(roll.mode ? { mode: roll.mode } : {}),
    ...(roll.natural ? { natural: roll.natural } : {}),
    ...(roll.ask ? { ask: roll.ask } : {}),
  };
  if (!parseRollMessage(message)) throw new RollStreamError(400, 'invalid roll');
  const { ciphertext, iv } = await encryptCampaignMessage(campaignKey.key, message);
  await postStreamMessage(campaignId, { type: 'roll', keyVersion: campaignKey.version, iv, ciphertext }, (status, text) => new RollStreamError(status, text ?? 'send failed'));
}

/**
 * Latest rolls of the campaign, newest first. Messages of an older key
 * version or with content that doesn't parse are left out.
 */
export async function loadRolls(campaignId: string, identity: Identity): Promise<StreamRoll[]> {
  const messages = await fetchStreamMessages(campaignId, 'roll', (status, text) => new RollStreamError(status, text ?? 'load failed'));
  const keys = await ensureCampaignKeys(campaignId, identity);
  const campaignKey = keys.keys.campaign;
  if (!campaignKey) return [];
  const rolls: StreamRoll[] = [];
  for (const envelope of messages) {
    if (envelope.keyVersion !== campaignKey.version) continue;
    try {
      const message = parseRollMessage(await decryptCampaignMessage(campaignKey.key, envelope.ciphertext, envelope.iv));
      if (message) rolls.push({ ...message, id: envelope.id, senderId: envelope.senderId, senderName: envelope.senderName, createdAt: envelope.createdAt });
    } catch {
      // Damaged or foreign ciphertext: not shown
    }
  }
  return rolls;
}

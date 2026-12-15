/**
 * Dice stream of a campaign (plan 20261206_plan_level_up.md, section 5.3):
 * rolls made for a character in a campaign (starting hit points and ability
 * scores in the character wizard, hit points in the level-up wizard) are
 * sent as messages of type 'roll' in `campaign_messages`, encrypted with the
 * campaign key. Every member sees them; there is no further check.
 *
 * The server only sees sender, campaign, time, size and key version.
 */
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, int, looseObject, obj, str } from '../api/wire';
import { hasOnly, isObject } from '../validate';
import { encryptCampaignMessage, decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys } from './keys';

export const ROLL_MESSAGE_VERSION = 1;
/** Latest rolls the stream shows */
export const ROLL_STREAM_LIMIT = 50;

/** Why the dice were rolled; each reader translates it */
export type RollOccasion =
  | { kind: 'ability-scores' }
  | { kind: 'starting-hit-points'; level: number }
  | { kind: 'hit-points'; level: number };

/** What the player's client sends (without names: those are added on sending) */
export interface RollAnnouncement {
  occasion: RollOccasion;
  /** Dice notation, e.g. `1d8` or `2d8+1d6` */
  formula: string;
  /** One group per set of dice (ability scores: six groups of 4d6) */
  dice: number[] | number[][];
}

/** Decrypted content of a roll message */
export interface RollMessage {
  v: typeof ROLL_MESSAGE_VERSION;
  characterName: string;
  occasion: RollOccasion;
  formula: string;
  groups: number[][];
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

function parseOccasion(value: unknown): RollOccasion | null {
  if (!isObject(value) || !hasOnly(value, ['kind', 'level'])) return null;
  const { kind, level } = value;
  if (kind === 'ability-scores' && level !== undefined) return null;
  if (kind === 'ability-scores') return { kind };
  if ((kind === 'starting-hit-points' || kind === 'hit-points') && isLevel(level)) return { kind, level };
  return null;
}

/** Validates decrypted content; null when it isn't a roll of this version */
export function parseRollMessage(value: unknown): RollMessage | null {
  if (!isObject(value) || !hasOnly(value, ['v', 'characterName', 'occasion', 'formula', 'groups'])) return null;
  const { v, characterName, occasion, formula, groups } = value;
  if (v !== ROLL_MESSAGE_VERSION || typeof characterName !== 'string' || characterName.length > MAX_TEXT) return null;
  if (typeof formula !== 'string' || formula.length === 0 || formula.length > MAX_TEXT || !/^[0-9d+ ]+$/.test(formula)) return null;
  const parsedOccasion = parseOccasion(occasion);
  if (!parsedOccasion || !Array.isArray(groups) || groups.length === 0 || groups.length > MAX_GROUPS) return null;
  if (!groups.every((group) => Array.isArray(group) && group.length > 0 && group.length <= MAX_DICE && group.every(isDie))) return null;
  return { v, characterName, occasion: parsedOccasion, formula, groups: groups as number[][] };
}

/** Dice notation of a list of dice: [8, 8, 6] becomes `2d8+1d6` */
export function diceFormula(dice: readonly number[]): string {
  const counts = new Map<number, number>();
  for (const die of dice) counts.set(die, (counts.get(die) ?? 0) + 1);
  return [...counts].map(([die, count]) => `${count}d${die}`).join('+');
}

export const rollTotal = (roll: Pick<RollMessage, 'groups'>): number => roll.groups.flat().reduce((sum, value) => sum + value, 0);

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
  const groups = (roll.dice.length > 0 && Array.isArray(roll.dice[0]) ? roll.dice : [roll.dice]) as number[][];
  const message: RollMessage = { v: ROLL_MESSAGE_VERSION, characterName: characterName.slice(0, MAX_TEXT), occasion: roll.occasion, formula: roll.formula, groups };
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

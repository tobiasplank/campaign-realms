/**
 * Makes and sends the messages of the dice stream (`rollStream.ts` reads them;
 * plan 20261215_plan_play_streams_and_casting.md): rolls of the sheet and the
 * wizards, cast spells, and asked rolls nobody rolled. On its own, so pages
 * that only show the stream don't load it.
 */
import { encryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import type { RollEntry } from '../play/rollLog';
import type { Condition } from '../srd/vocabulary';
import { ensureCampaignKeys } from './keys';
import { parseRollMessage, postStreamMessage, ROLL_MESSAGE_VERSION, ROLL_TEXT_MAX, RollStreamError, withoutDice, type CastRepair, type RollAnnouncement, type RollMessage } from './rollStream';

/** The stream announcement of a roll made on the playable sheet */
export function sheetRollAnnouncement(entry: RollEntry, ask?: string): RollAnnouncement {
  return {
    occasion: { kind: 'sheet', roll: entry.kind, label: (entry.part ? `${entry.label} · ${entry.part}` : entry.label).slice(0, ROLL_TEXT_MAX) || entry.kind },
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
  occasion: { kind: 'unrolled', label: label.slice(0, ROLL_TEXT_MAX), ...(fails ? { fails } : {}) },
  formula: '',
  dice: [],
  ask,
});

/** The stream announcement of a cast spell (no dice) */
export const castAnnouncement = (spell: string, level: number, repair?: CastRepair): RollAnnouncement => ({
  occasion: {
    kind: 'cast',
    spell: spell.slice(0, ROLL_TEXT_MAX),
    level,
    ...(repair
      ? { repair: { character: repair.character.slice(0, ROLL_TEXT_MAX), item: repair.item.slice(0, ROLL_TEXT_MAX), ...(repair.caster ? { caster: repair.caster.slice(0, ROLL_TEXT_MAX) } : {}) } }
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

/** Encrypts the roll with the current campaign key and sends it */
export async function sendRoll(campaignId: string, identity: Identity, characterName: string, roll: RollAnnouncement): Promise<void> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  const campaignKey = keys.keys.campaign;
  if (!campaignKey) throw new RollStreamError(409, 'campaign key missing');
  const cast = withoutDice(roll.occasion);
  const groups = cast ? [] : ((roll.dice.length > 0 && Array.isArray(roll.dice[0]) ? roll.dice : [roll.dice]) as number[][]);
  const message: RollMessage = {
    v: ROLL_MESSAGE_VERSION,
    characterName: characterName.slice(0, ROLL_TEXT_MAX),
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

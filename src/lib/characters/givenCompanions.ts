/**
 * Companions a DM role assigned (plan
 * documentation/20261228_plan_edit_for_player_and_approvals.md, section 3).
 * The player takes them over from a proposal, and proposals are replaced, so
 * the companion's id itself shows where it comes from: a few random
 * characters and a code over character and creature under the campaign's DM
 * key. Only DM roles can make and check it. Other browsers recognize it by
 * its length; what counts is what the DM's browser finds.
 */
import { utf8ToBytes } from '../crypto/encoding';
import type { Companion } from '../rules/srd521/companions';

const NONCE = 4;
const CODE = 20;

async function codeOf(dmKey: Uint8Array, nonce: string, characterId: string, creature: string): Promise<string> {
  const material = await crypto.subtle.importKey('raw', new Uint8Array(dmKey), 'HKDF', false, ['deriveKey']);
  const info = new Uint8Array(utf8ToBytes('campaign-realms/given-companion/v1'));
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  const code = new Uint8Array(await crypto.subtle.sign('HMAC', key, new Uint8Array(utf8ToBytes(`${nonce}|${characterId}|${creature}`))));
  const number = code.slice(0, 16).reduce((sum, byte) => sum * 256n + BigInt(byte), 0n);
  return number.toString(36).padStart(CODE, '0').slice(-CODE);
}

/** The id of a companion a DM role assigns; `random` is injected in tests ([TEST-5]) */
export async function givenCompanionId(dmKey: Uint8Array, characterId: string, creature: string, random: () => number = Math.random): Promise<string> {
  const nonce = random().toString(36).slice(2, 2 + NONCE).padEnd(NONCE, '0');
  return `${nonce}${await codeOf(dmKey, nonce, characterId, creature)}`;
}

/** Longer than the ids players' browsers give (`newCompanionId`) */
export const looksGiven = ({ id }: Pick<Companion, 'id'>): boolean => id.length === NONCE + CODE;

/** Whether a DM role assigned exactly this creature to this character */
export async function isGiven(companion: Pick<Companion, 'id' | 'creature'>, characterId: string, dmKey: Uint8Array): Promise<boolean> {
  if (!looksGiven(companion)) return false;
  const nonce = companion.id.slice(0, NONCE);
  return companion.id === `${nonce}${await codeOf(dmKey, nonce, characterId, companion.creature)}`;
}

/**
 * How a browser tells whether a DM role assigned a companion: with the DM key
 * in use now. After a new DM key, a companion that no approval covers yet asks
 * for one once.
 */
export const givenBy =
  (isDm: boolean, dmKey: Uint8Array | null) =>
  async (companion: Pick<Companion, 'id' | 'creature'>, characterId: string): Promise<boolean> =>
    isDm ? dmKey !== null && (await isGiven(companion, characterId, dmKey)) : looksGiven(companion);

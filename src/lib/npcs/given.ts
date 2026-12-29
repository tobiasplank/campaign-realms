/**
 * Giving an NPC the values of a stat block (plan
 * 20261229_plan_npc_like_characters.md, sections 3 and 4): its attacks are
 * linked with their items once, here, and never again, so a link a DM takes
 * away stays away; `assigned` marks that it happened. What the values were
 * copied from goes to the note of DM roles (secret.ts), never into the sheet.
 */
import { canonicalJson } from '../catalog/model';
import { bytesToHex, toBufferSource, utf8ToBytes } from '../crypto/encoding';
import type { LocalizedText } from '../srd/content';
import { srdEntries } from '../srd/entries';
import type { MonsterData } from '../srd/schema';
import { attackLinks, withAttackLinks } from './creatureGear';
import type { NpcBase } from './secret';
import { npcStatBlockSheet, type NpcStatBlockSheet, type StatBlockSource } from './statBlock';

/** What values were copied from, before an NPC has them */
export type BaseOrigin = Omit<NpcBase, 'assigned'>;

/** A stat block ready to be given to an NPC */
export interface StatBlockCopy {
  name: LocalizedText;
  data: MonsterData;
  /** Null when nobody knows it, as for the values of an older NPC */
  origin: BaseOrigin | null;
}

export interface GivenValues {
  sheet: NpcStatBlockSheet;
  base: NpcBase | null;
}

const SRD = 'srd:';

/** Fingerprint of a creature's values: the same for equal ones, in whatever order they were stored */
export const valuesPrint = async (data: MonsterData): Promise<string> => bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', toBufferSource(utf8ToBytes(canonicalJson(data))))));

/** The stat block with its attacks linked; `ref` as in `NpcBase.ref`, null when unknown. Throws when the SRD items can't be loaded: without them nothing would ever be linked */
export async function linkedValues(ref: string | null, data: MonsterData): Promise<MonsterData> {
  const items = await srdEntries('item');
  return withAttackLinks(data, attackLinks(ref?.startsWith(SRD) ? ref.slice(SRD.length) : null, data, (item) => items.has(item)));
}

/** A copy of the creature `ref` names; its fingerprint is that of the creature, not of the linked copy */
export const copyOf = async (ref: string, name: LocalizedText, data: MonsterData): Promise<StatBlockCopy> => ({ name, data: await linkedValues(ref, data), origin: { ref, print: await valuesPrint(data) } });

/**
 * Values without a known creature: made from nothing, or of an NPC from before `assigned`. Their attacks are linked
 * now; when that fails they are stored without the mark, so the next edit links them
 */
export async function ownValues(name: LocalizedText, data: MonsterData, source: StatBlockSource, assigned: string): Promise<GivenValues> {
  try {
    return givenValues({ name, data: await linkedValues(null, data), origin: null }, source, assigned);
  } catch (err) {
    console.error('[npc] Linking the attacks failed:', err instanceof Error ? err.name : 'unknown');
    return { sheet: npcStatBlockSheet(name, data, source), base: null };
  }
}

/** What is stored when an NPC gets these values. `assigned` is new for every time */
export const givenValues = ({ name, data, origin }: StatBlockCopy, source: StatBlockSource, assigned: string): GivenValues => ({
  sheet: npcStatBlockSheet(name, data, source, assigned),
  base: origin && { assigned, ...origin },
});

/**
 * What only DM roles note about an NPC (plan
 * 20261229_plan_npc_like_characters.md, phase 1): campaign content of kind
 * `npc_secret`, one row per NPC. The database allows no visibility but `gm`,
 * so it is neither granted nor sent to the member an NPC is assigned to.
 */
import { hasOnly, isObject, isText, isUuid } from '../validate';

/** The creature the values of an NPC were copied from. It may be hidden from whoever leads the NPC, so it never stands in the sheet */
export interface NpcBase {
  /** `NpcStatBlockSheet.assigned` of these values; with another one there, the NPC has got other values since */
  assigned: string;
  /** `srd:<slug>`, `campaign:<content id>`, or `commoner` for a commoner of the campaign */
  ref: string;
  /** Fingerprint of the values taken over, to notice that the creature changed since */
  print?: string;
}

const BASE_REF = /^(?:srd:[a-z0-9]+(?:-[a-z0-9]+)*|campaign:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|commoner)$/;
const BASE_REF_MAX = 120;
/** 32 bytes as hex digits */
const BASE_PRINT = /^[0-9a-f]{64}$/;

export function parseNpcBase(value: unknown): NpcBase | null {
  if (!isObject(value) || !hasOnly(value, ['assigned', 'ref', 'print'])) return null;
  const { assigned, ref, print } = value;
  if (!isUuid(assigned) || typeof ref !== 'string' || ref.length > BASE_REF_MAX || !BASE_REF.test(ref)) return null;
  if (print !== undefined && (typeof print !== 'string' || !BASE_PRINT.test(print))) return null;
  return { assigned, ref, ...(print !== undefined ? { print } : {}) };
}

export interface NpcSecretPayload {
  v: 1;
  /** Character id of the NPC */
  npcId: string;
  text: string;
  /** Absent when nobody knows it, as for older NPCs and values made from nothing */
  base?: NpcBase;
}

/** Room for the longest story field and every note of a character and its companions, and what a DM wrote beside them */
export const NPC_SECRET_MAX = 160_000;

export function parseNpcSecret(value: Record<string, unknown>): NpcSecretPayload | null {
  const { v, npcId, text } = value;
  if (!hasOnly(value, ['v', 'npcId', 'text', 'base']) || v !== 1 || !isUuid(npcId) || !isText(text, NPC_SECRET_MAX, 0)) return null;
  const base = value.base === undefined ? undefined : parseNpcBase(value.base);
  if (base === null) return null;
  return { v: 1, npcId, text, ...(base ? { base } : {}) };
}

/** The note with a text from the sheet added; as it is when it holds that text already */
export function withSheetText(note: string, fromSheet: string): string {
  const added = fromSheet.trim();
  if (!added || note.includes(added)) return note;
  return note.trim() ? `${note}\n\n${added}` : added;
}

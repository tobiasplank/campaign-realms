/**
 * What only DM roles note about an NPC (plan
 * 20261229_plan_npc_like_characters.md, phase 1): campaign content of kind
 * `npc_secret`, one row per NPC. The database allows no visibility but `gm`,
 * so it is neither granted nor sent to the member an NPC is assigned to.
 */
import { hasOnly, isText, isUuid } from '../validate';

export interface NpcSecretPayload {
  v: 1;
  /** Character id of the NPC */
  npcId: string;
  text: string;
}

/** Room for the longest story field and every note of a character and its companions, and what a DM wrote beside them */
export const NPC_SECRET_MAX = 160_000;

export function parseNpcSecret(value: Record<string, unknown>): NpcSecretPayload | null {
  const { v, npcId, text } = value;
  if (!hasOnly(value, ['v', 'npcId', 'text']) || v !== 1 || !isUuid(npcId) || !isText(text, NPC_SECRET_MAX, 0)) return null;
  return { v: 1, npcId, text };
}

/** The note with a text from the sheet added; as it is when it holds that text already */
export function withSheetText(note: string, fromSheet: string): string {
  const added = fromSheet.trim();
  if (!added || note.includes(added)) return note;
  return note.trim() ? `${note}\n\n${added}` : added;
}

/**
 * DM-only links of a world register person (questions 7 and 17): the NPC
 * sheet that holds the figure's inventory and values, and/or a stat block
 * for fights. Stored as one 'world_secret' row per node (visibility 'gm',
 * newest wins), so players never learn that a figure has a sheet.
 *
 * Merchants are persons of the register: "Into the fight" in the shop adds
 * the linked figure to the encounter.
 */
import type { ParticipantSource } from '../encounters/prepared';
import { isObject, UUID } from '../validate';

export const WORLD_SECRET_VERSION = 1;

/** A stat block for fights: an SRD monster or a campaign creature */
export interface StatBlockLink {
  source: Extract<ParticipantSource, 'srd' | 'creature'>;
  ref: string;
}

export interface WorldSecretPayload {
  v: 1;
  worldId: string;
  /** NPC character (sheet, inventory, values), or null */
  npcId: string | null;
  statBlock: StatBlockLink | null;
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;

function parseStatBlock(value: unknown): StatBlockLink | null | undefined {
  if (value === null) return null;
  if (!isObject(value) || Object.keys(value).some((key) => key !== 'source' && key !== 'ref')) return undefined;
  if (value.source === 'srd' && typeof value.ref === 'string' && SLUG.test(value.ref)) return { source: 'srd', ref: value.ref };
  if (value.source === 'creature' && typeof value.ref === 'string' && UUID.test(value.ref)) return { source: 'creature', ref: value.ref.toLowerCase() };
  return undefined;
}

export function parseWorldSecret(value: unknown): WorldSecretPayload | null {
  if (!isObject(value) || value.v !== WORLD_SECRET_VERSION) return null;
  if (Object.keys(value).some((key) => !['v', 'worldId', 'npcId', 'statBlock'].includes(key))) return null;
  if (typeof value.worldId !== 'string' || !UUID.test(value.worldId)) return null;
  if (value.npcId !== null && (typeof value.npcId !== 'string' || !UUID.test(value.npcId))) return null;
  const statBlock = parseStatBlock(value.statBlock);
  if (statBlock === undefined) return null;
  return { v: WORLD_SECRET_VERSION, worldId: value.worldId.toLowerCase(), npcId: value.npcId ? value.npcId.toLowerCase() : null, statBlock };
}

/** What fights for the person: the stat block, else the NPC sheet; null when nothing is linked */
export function fighterOf(secret: Pick<WorldSecretPayload, 'npcId' | 'statBlock'> | null | undefined): { source: ParticipantSource; ref: string } | null {
  if (secret?.statBlock) return secret.statBlock;
  if (secret?.npcId) return { source: 'npc', ref: secret.npcId };
  return null;
}

/** `?fight=` value of the encounters page: `<source>:<ref>` */
export const fightParam = (fighter: { source: ParticipantSource; ref: string }): string => `${fighter.source}:${fighter.ref}`;

export function parseFightParam(value: string | null): { source: ParticipantSource; ref: string } | null {
  if (!value) return null;
  const at = value.indexOf(':');
  const source = value.slice(0, at);
  const ref = value.slice(at + 1);
  if (source === 'npc' || source === 'creature') return UUID.test(ref) ? { source, ref: ref.toLowerCase() } : null;
  if (source === 'srd') return SLUG.test(ref) ? { source, ref } : null;
  return null;
}

export type PersonLinkValue = Pick<WorldSecretPayload, 'npcId' | 'statBlock'>;

export const NO_PERSON_LINKS: PersonLinkValue = { npcId: null, statBlock: null };

/**
 * What saving a node writes as its links; null leaves the stored links alone.
 * `stored` is undefined while the links are not loaded: then nothing is
 * known about them, so nothing is written. `edited` is null while nobody
 * touched the pickers. A person that becomes something else loses its links.
 */
export function personLinksToSave(stored: PersonLinkValue | null | undefined, edited: PersonLinkValue | null, isPerson: boolean): PersonLinkValue | null {
  if (stored === undefined) return null;
  if (isPerson) return edited;
  return stored && (stored.npcId || stored.statBlock) ? NO_PERSON_LINKS : null;
}

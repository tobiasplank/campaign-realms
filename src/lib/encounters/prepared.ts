/**
 * Prepared encounters (phase P5c): DM-only campaign content of kind
 * 'encounter'. A participant names its source (an SRD monster by slug, a
 * campaign creature, an NPC, a player character or a whole adventuring
 * party by id), how many of it take part and on which side. Names are
 * resolved in the browser when the encounter is shown or started.
 */
export const ENCOUNTER_PAYLOAD_VERSION = 1;
export const ENCOUNTER_NAME_MAX = 120;
export const ENCOUNTER_NOTES_MAX = 4000;
export const ENCOUNTER_PARTICIPANTS_MAX = 60;
export const PARTICIPANT_COUNT_MAX = 20;
export const PARTICIPANT_LABEL_MAX = 80;

export const PARTICIPANT_SOURCES = ['srd', 'creature', 'npc', 'pc', 'party'] as const;
export type ParticipantSource = (typeof PARTICIPANT_SOURCES)[number];

export const ENCOUNTER_SIDES = ['players', 'allies', 'enemies', 'neutral'] as const;
export type EncounterSide = (typeof ENCOUNTER_SIDES)[number];

export interface PreparedParticipant {
  /** Stable key within the encounter */
  key: string;
  source: ParticipantSource;
  /** SRD slug, or the id of the creature, NPC, character or party */
  ref: string;
  /** How many take part (monsters and creatures; always 1 for others) */
  count: number;
  side: EncounterSide;
  /** Optional name shown instead of the source's name, e.g. "Bandit captain" */
  label?: string;
}

export interface EncounterPayload {
  v: typeof ENCOUNTER_PAYLOAD_VERSION;
  name: string;
  notes?: string;
  participants: PreparedParticipant[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEY = /^[a-z0-9-]{1,40}$/;

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;

/** Sources whose count may be above 1 */
export const isCountable = (source: ParticipantSource): boolean => source === 'srd' || source === 'creature';

/** Default side of a newly added participant */
export const defaultSide = (source: ParticipantSource): EncounterSide => (source === 'pc' || source === 'party' ? 'players' : 'enemies');

export function parseParticipant(value: unknown): PreparedParticipant | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { key, source, ref, count, side, label, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  if (typeof key !== 'string' || !KEY.test(key)) return null;
  if (!(PARTICIPANT_SOURCES as readonly unknown[]).includes(source)) return null;
  const typedSource = source as ParticipantSource;
  if (typeof ref !== 'string' || !(typedSource === 'srd' ? SLUG.test(ref) && ref.length <= 80 : UUID.test(ref))) return null;
  if (!Number.isInteger(count) || (count as number) < 1 || (count as number) > (isCountable(typedSource) ? PARTICIPANT_COUNT_MAX : 1)) return null;
  if (!(ENCOUNTER_SIDES as readonly unknown[]).includes(side)) return null;
  if (label !== undefined && !isText(label, PARTICIPANT_LABEL_MAX)) return null;
  return { key, source: typedSource, ref, count: count as number, side: side as EncounterSide, ...(label !== undefined ? { label: label as string } : {}) };
}

/** Validates a decrypted payload; null when it isn't an encounter of this version */
export function parseEncounterPayload(value: unknown): EncounterPayload | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { v, name, notes, participants, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || v !== ENCOUNTER_PAYLOAD_VERSION) return null;
  if (!isText(name, ENCOUNTER_NAME_MAX)) return null;
  if (notes !== undefined && !isText(notes, ENCOUNTER_NOTES_MAX)) return null;
  if (!Array.isArray(participants) || participants.length > ENCOUNTER_PARTICIPANTS_MAX) return null;
  const parsed = participants.map(parseParticipant);
  if (parsed.some((participant) => participant === null)) return null;
  const list = parsed as PreparedParticipant[];
  if (new Set(list.map((participant) => participant.key)).size !== list.length) return null;
  // A character, NPC or party takes part once
  const singles = list.filter((participant) => !isCountable(participant.source)).map((participant) => `${participant.source}:${participant.ref}`);
  if (new Set(singles).size !== singles.length) return null;
  return { v, name, ...(notes !== undefined ? { notes: notes as string } : {}), participants: list };
}

/** Cleans what the editor holds into a payload; null when the name is missing */
export function buildEncounterPayload(input: { name: string; notes: string; participants: PreparedParticipant[] }): EncounterPayload | null {
  const name = input.name.trim().slice(0, ENCOUNTER_NAME_MAX);
  const notes = input.notes.trim().slice(0, ENCOUNTER_NOTES_MAX);
  const participants = input.participants.slice(0, ENCOUNTER_PARTICIPANTS_MAX).map((participant) => {
    const label = participant.label?.trim().slice(0, PARTICIPANT_LABEL_MAX);
    const count = isCountable(participant.source) ? Math.min(PARTICIPANT_COUNT_MAX, Math.max(1, Math.round(participant.count))) : 1;
    return { key: participant.key, source: participant.source, ref: participant.ref, count, side: participant.side, ...(label ? { label } : {}) };
  });
  const payload = { v: ENCOUNTER_PAYLOAD_VERSION, name, ...(notes ? { notes } : {}), participants };
  return parseEncounterPayload(payload);
}

/** A short random key for a new participant */
export function participantKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0')).join('').slice(0, 12);
}

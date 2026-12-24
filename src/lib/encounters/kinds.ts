/**
 * Kinds of campaign content encounters enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseEncounterNote } from './note';
import { parseEncounterPayload } from './prepared';
import { parseEncounterReport } from './report';

export const ENCOUNTER_CONTENT = {
  encounter: strict(parseEncounterPayload),
  encounter_note: strict(parseEncounterNote),
  encounter_report: strict(parseEncounterReport),
} as const satisfies ContentKinds;

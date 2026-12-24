/** Symbols of the sources participants come from (wizard and picker, phase P5c) */
import type { IconName } from '../base/Icon';
import type { ParticipantSource } from '../../lib/encounters/prepared';

export const SOURCE_ICONS: Record<ParticipantSource, IconName> = {
  srd: 'skull',
  creature: 'paw-print',
  npc: 'user',
  pc: 'shield',
  party: 'users',
};

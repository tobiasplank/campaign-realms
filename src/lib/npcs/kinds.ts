/** The kind of campaign content NPCs enter (campaignContent/registry.ts): what DM roles alone note about one */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseNpcSecret } from './secret';

export const NPC_CONTENT = {
  npc_secret: strict(parseNpcSecret),
} as const satisfies ContentKinds;

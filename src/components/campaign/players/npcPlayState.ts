/**
 * An NPC's play state when another member stored it first, a DM role or
 * whoever plays the NPC: the open page puts its changes on top of the newest
 * one, as the player's sheet does (`ownPlayState.ts`; plan
 * 20261229_plan_npc_like_characters.md, section 6).
 */
import type { SectionHandle } from '../../../lib/characters/client';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import type { NpcStatBlockPlay } from '../../../lib/npcs/statBlock';
import type { NpcRecord } from '../../../lib/npcs/wire';
import type { CharacterPlayState } from '../../../lib/play/state';
import type { PlayStateRebase } from '../../play/usePlayState';

export interface OpenedState<T> {
  value: T;
  handle: SectionHandle;
}

/** What the page loaded last */
export interface OpenedNpc {
  record: NpcRecord;
  keys: CampaignKeys;
  state: OpenedState<CharacterPlayState> | null;
  statBlock: { state: OpenedState<NpcStatBlockPlay> | null } | null;
}

/** `opened` is read when it is needed: the page loads the NPC again with every signal */
export function npcRebase(opened: () => OpenedNpc, identity: Identity): { build: PlayStateRebase<CharacterPlayState>; statBlock: PlayStateRebase<NpcStatBlockPlay> } {
  // A release since the page opened may have taken the file away: then only loading the page helps
  const code = () => import('./newestNpcState').catch(() => null);
  return {
    build: async (local) => (await code())?.onNewestBuild(opened(), identity, local) ?? null,
    statBlock: async (local) => (await code())?.onNewestStatBlock(opened(), identity, local) ?? null,
  };
}

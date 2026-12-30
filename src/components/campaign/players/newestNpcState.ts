/**
 * Puts the changes of an open NPC page on top of the newest play state: the
 * one the page loaded with the last signal, or what the server holds when that
 * is no newer. Loaded only when someone else stored (`npcPlayState.ts`).
 */
import type { SectionHandle } from '../../../lib/characters/client';
import type { Identity } from '../../../lib/crypto/identity';
import { fetchNpcs, openNpcSection, openNpcSectionWith, type NpcOpenResult } from '../../../lib/npcs/client';
import { catchUpStatBlock } from '../../../lib/npcs/rebase';
import { parseNpcStatBlockPlay, type NpcStatBlockPlay } from '../../../lib/npcs/statBlock';
import type { NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';
import { catchUp, type CaughtUp, type LocalChanges } from '../../../lib/play/rebase';
import type { CharacterPlayState } from '../../../lib/play/state';
import type { OpenedNpc, OpenedState } from './npcPlayState';

type Caught<T> = CaughtUp<T> | 'current' | null;

const newerThan = (held: SectionHandle, state: OpenedState<unknown>) => state.handle.keyVersion === held.keyVersion && state.handle.revision > held.revision;

/** Null when the NPC or its play state is gone or can't be read, or it fights another way now */
async function newest<T>(
  { record: { campaignId, id, settings } }: OpenedNpc,
  loaded: OpenedState<T> | null,
  held: SectionHandle,
  open: (record: NpcRecord, list: NpcListResponse) => Promise<Pick<NpcOpenResult<T>, 'ok'> & Partial<OpenedState<T> & { rollback: boolean }>>,
): Promise<OpenedState<T> | null> {
  if (loaded && newerThan(held, loaded)) return loaded;
  const list = await fetchNpcs(campaignId);
  const record = list.records.find((item) => item.id === id);
  if (!record || record.settings.combat !== settings.combat) return null;
  const { value, handle, rollback } = await open(record, list);
  return value === undefined || !handle || rollback ? null : { value, handle };
}

export async function onNewestBuild(npc: OpenedNpc, identity: Identity, local: LocalChanges): Promise<Caught<CharacterPlayState>> {
  const state = await newest(npc, npc.state, local.handle, (record, list) => openNpcSection(record, 'state', list, npc.keys, identity));
  return state && catchUp(local, state);
}

export async function onNewestStatBlock(npc: OpenedNpc, identity: Identity, local: LocalChanges<NpcStatBlockPlay>): Promise<Caught<NpcStatBlockPlay>> {
  const state = await newest(npc, npc.statBlock?.state ?? null, local.handle, (record, list) => openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, npc.keys, identity));
  return state && catchUpStatBlock(local, state);
}

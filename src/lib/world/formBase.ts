/**
 * What a form that was open for a while saves over. The DM automat may have
 * stored the same entry anew meanwhile, only in other rows: then the newest
 * version counts. When somebody else changed what it says, nothing is stored.
 * While this page hasn't heard of that yet, the version the form was opened
 * with is named, and the server refuses it.
 */
import type { WorldNode } from './index';
import { hasTies, NO_TIES, sameTies, type WorldTies } from './ties';

/** The automat moves ties between rows, which may change their order */
const inOrder = (ties: WorldTies = NO_TIES): WorldTies => ({ ...ties, places: ties.places.toSorted(), member: ties.member.toSorted((a, b) => (a.id < b.id ? -1 : 1)) });

/** Of what has ties `parentId` only follows them (`mirrorOf`), so the automat changes it as well */
const wordsOf = ({ payload }: WorldNode): string => JSON.stringify(hasTies(payload.type) ? { ...payload, parentId: null } : payload);

export const saysTheSame = (a: WorldNode, b: WorldNode): boolean => a.visibility === b.visibility && wordsOf(a) === wordsOf(b) && sameTies(inOrder(a.ties), inOrder(b.ties));

/** Both stand at the same places, under the same things and with the same members */
export const standsTheSame = (a: WorldNode, b: WorldNode): boolean => sameTies(inOrder(a.ties), inOrder(b.ties)) && ((hasTies(a.payload.type) && hasTies(b.payload.type)) || a.payload.parentId === b.payload.parentId);

/** Somebody else changed the entry since the form was opened; nothing was stored */
export class ChangedMeanwhileError extends Error {}

/** `now`: the entry as this page knows it; undefined when it is gone, which the server says itself */
export function formBase(opened: WorldNode, now: WorldNode | undefined): WorldNode {
  if (!now) return opened;
  if (!saysTheSame(opened, now)) throw new ChangedMeanwhileError();
  return now;
}

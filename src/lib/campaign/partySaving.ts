/**
 * Saving the form of an adventuring party with its picture (plan
 * 20261221_plan_next_stage/04, FB-18). A save whose answer got lost may have
 * been stored, so files go only when their party surely does not name them;
 * the next try of the same form asks the server first and goes on from there.
 */
import type { CampaignKeys } from './keys';
import type { Identity } from '../crypto/identity';
import { ContentRequestError, requestContentRow, surelyNotStored } from '../campaignContent/client';
import { uuidV7 } from '../crypto/campaignContent';
import type { ImageCrop } from '../images/crop';
import { deleteWikiImage } from '../wiki/images';
import { openParty, saveParty, type OpenParty } from './parties';
import type { PartyCast, PartyPicture } from './party';

/** What the form holds: the stored picture, a chosen file, or none */
export interface PictureDraft {
  stored: PartyPicture | null;
  file: File | null;
  crop: ImageCrop | null;
}

export const pictureDraft = (picture: PartyPicture | undefined): PictureDraft => ({ stored: picture ?? null, file: null, crop: picture?.crop ?? null });

/** What an open form knows about its party, kept from one try to the next */
export interface PartyTry {
  id: string;
  /** The party as stored; null while it is new, or while nobody knows */
  previous: OpenParty | null;
  /**
   * The file uploaded last, so the same one is never uploaded twice. `unsure`:
   * a save with it got no answer. It may still arrive, even after the server
   * was asked, so the file is never deleted after a refusal.
   */
  uploaded: { file: File; picture: PartyPicture; unsure: boolean } | null;
  /** Files this form may leave without a party that names them */
  loose: Set<string>;
  /** The next try asks the server first: the answer to a save got lost, or it arrived late */
  unsure: boolean;
}

export const partyTry = (party: OpenParty | null): PartyTry => ({ id: party?.id ?? uuidV7(), previous: party, uploaded: null, loose: new Set(party?.picture ? [party.picture.path] : []), unsure: false });

/** The picture to store with the party; uploads a chosen file */
export async function uploadPartyPicture(campaignId: string, draft: PictureDraft, state: PartyTry): Promise<PartyPicture | null> {
  if (draft.file && state.uploaded?.file !== draft.file) {
    // Loaded with the first picture: every campaign page can save a party
    const { uploadWikiImage } = await import('../wiki/imageUpload');
    const { path, key, width, height } = await uploadWikiImage(campaignId, draft.file);
    state.uploaded = { file: draft.file, picture: { path, key, width, height }, unsure: false };
    state.loose.add(path);
  }
  const picture = draft.file ? state.uploaded?.picture : draft.stored;
  if (!picture) return null;
  const { path, key, width, height } = picture;
  return { path, key, width, height, ...(draft.crop ? { crop: draft.crop } : {}) };
}

export interface PartyInput {
  locale: string;
  name: string;
  description: string;
  /** Cast of a new party */
  cast: PartyCast;
  picture: PartyPicture | null;
}

export async function savePartyTry(campaignId: string, input: PartyInput, state: PartyTry, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (state.unsure) {
    const record = await requestContentRow(campaignId, state.id);
    const stored = record && (await openParty(record, keys, identity));
    if (record && !stored) throw new Error('party unreadable');
    // Gone in the meantime: a party that existed does not come back as a new one
    if (!stored && state.previous) throw new Error('party gone');
    if (stored) Object.assign(state, { previous: stored, unsure: false });
  }
  try {
    await saveParty(campaignId, { ...input, id: state.id, previous: state.previous }, keys, identity);
  } catch (err) {
    const { uploaded } = state;
    if (!surelyNotStored(err) || (err instanceof ContentRequestError && err.taken)) {
      state.unsure = true;
      if (uploaded) uploaded.unsure = true;
    } else if (uploaded?.unsure) state.unsure = true;
    else if (uploaded && uploaded.picture.path !== state.previous?.picture?.path) {
      const { path } = uploaded.picture;
      state.uploaded = null;
      state.loose.delete(path);
      void deleteWikiImage(path);
    }
    throw err;
  }
  // Pictures the party had before are no longer used by anything
  for (const path of state.loose) if (path !== input.picture?.path) void deleteWikiImage(path);
}

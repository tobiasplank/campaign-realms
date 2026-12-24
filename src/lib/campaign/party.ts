/**
 * Payload of an adventuring party (plan section 7.10): campaign content of
 * kind 'party', shaped like a note (`body` is the description) with an
 * optional cast and picture. Loading and saving: parties.ts.
 */
import { parseNote, type NotePayload } from '../campaignContent/payload';
import type { ParseResult } from '../campaignContent/registry';
import { parseImageCrop, type ImageCrop } from '../images/crop';
import { isObject } from '../validate';
import { parseWikiImage, type WikiImage } from '../wiki/images';

export const PARTY_CASTS = ['pc', 'npc'] as const;
export type PartyCast = (typeof PARTY_CASTS)[number];

/** An encrypted upload like the images of the codex, with the visible band */
export interface PartyPicture extends Omit<WikiImage, 'alt'> {
  crop?: ImageCrop;
}

export interface PartyPayload extends NotePayload {
  /** Who the party is for; missing means player characters */
  cast?: PartyCast;
  /** The picture above the party's card */
  picture?: PartyPicture;
}

export function parsePartyPicture(value: unknown): PartyPicture | null {
  if (!isObject(value) || 'alt' in value) return null;
  const { crop, ...rest } = value;
  const image = parseWikiImage(rest);
  if (!image) return null;
  const { path, key, width, height } = image;
  if (crop === undefined) return { path, key, width, height };
  const parsed = parseImageCrop(crop);
  return parsed && { path, key, width, height, crop: parsed };
}

export function parseParty(value: Record<string, unknown>): ParseResult<PartyPayload> {
  const { cast, picture, ...rest } = value;
  const note = parseNote(rest);
  const problems = note.ok ? [] : [...note.problems];
  if (cast !== undefined && !(PARTY_CASTS as readonly unknown[]).includes(cast)) problems.push('cast: invalid');
  const image = picture === undefined ? null : parsePartyPicture(picture);
  if (picture !== undefined && !image) problems.push('picture: invalid');
  if (!note.ok || problems.length > 0) return { ok: false, problems };
  return { ok: true, value: { ...note.value, ...(cast === 'npc' ? { cast: 'npc' as const } : {}), ...(image ? { picture: image } : {}) } };
}

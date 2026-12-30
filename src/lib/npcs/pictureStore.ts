/**
 * The picture of an NPC, changed on its page (plan
 * 20261229_plan_npc_like_characters.md, phase 2). The file belongs to the
 * campaign, not to the DM role who uploads it, and an old one goes only once
 * the card is stored without it. A picture other places show as well
 * (`shared`) stays where it is.
 */
import type { CampaignKeys } from '../campaign/keys';
import { CharacterApiError, deletePortrait, uploadPortrait } from '../characters/client';
import type { Identity } from '../crypto/identity';
import type { ImageCrop } from '../images/crop';
import type { CharacterCardSection, PortraitRef } from '../rules/srd521/parse';
import { changeNpcCard, NpcProfileChanged } from './profileStore';
import type { NpcRecord } from './wire';

type Opened = Parameters<typeof changeNpcCard>[1];

const ownFile = (portrait: PortraitRef | null): string | null => (portrait && !portrait.shared ? portrait.path : null);

/** Stores another picture, or none, and deletes the file of the one that was there */
async function putPicture(record: NpcRecord, card: Opened, portrait: PortraitRef | null, keys: CampaignKeys, identity: Identity): Promise<Opened> {
  let before: string | null = null;
  const saved = await changeNpcCard(
    record,
    card,
    (stored) => {
      before = ownFile(stored.portrait);
      return { ...stored, portrait };
    },
    keys,
    identity,
  );
  if (before) void deletePortrait(before);
  return saved;
}

export async function saveNpcPicture(record: NpcRecord, card: Opened, webp: Blob, keys: CampaignKeys, identity: Identity): Promise<Opened> {
  const portrait = await uploadPortrait(webp, record.campaignId);
  try {
    return await putPicture(record, card, portrait, keys, identity);
  } catch (err) {
    // Refused: no card names the file. Without an answer the card may name it
    if (err instanceof CharacterApiError && err.status >= 400 && err.status < 500) void deletePortrait(portrait.path);
    throw err;
  }
}

export const removeNpcPicture = (record: NpcRecord, card: Opened, keys: CampaignKeys, identity: Identity): Promise<Opened> => putPicture(record, card, null, keys, identity);

/** The chosen parts of the picture at `path`; another one by now keeps its own */
export function withCrops(card: CharacterCardSection, path: string, { crop, cropTall }: { crop?: ImageCrop; cropTall?: ImageCrop }): CharacterCardSection {
  if (card.portrait?.path !== path) throw new NpcProfileChanged();
  const { crop: _crop, cropTall: _cropTall, ...rest } = card.portrait;
  return { ...card, portrait: { ...rest, ...(crop ? { crop } : {}), ...(cropTall ? { cropTall } : {}) } };
}

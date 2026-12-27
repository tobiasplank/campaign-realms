/**
 * Portraits of the campaign's player characters for encounter pictures
 * (plan 20261215_plan_encounter_gui.md, G1). Every member may open the
 * character cards of the campaign; the portrait reference comes from the
 * card, so pictures of player characters never travel in encounter events.
 * Without an own portrait the card's painted species portrait shows (plan
 * 20261220, phase 8). Opening the cards brings the parser of whole characters,
 * so that code loads with the first card and never holds up the page.
 */
import { useEffect, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { portraitArt, type ArtId } from '../../lib/art';
import type { PortraitRef } from '../../lib/rules/srd521/parse';

/** A player character's picture: its own portrait, else the painted species portrait of its card */
export type CharacterPicture = { portrait: PortraitRef } | { art: ArtId };

export function useCharacterPortraits(records: readonly CampaignCharacterRecord[], keys: CampaignKeys | null): ReadonlyMap<string, CharacterPicture> {
  const [portraits, setPortraits] = useState<ReadonlyMap<string, CharacterPicture>>(new Map());
  useEffect(() => {
    if (!keys || records.length === 0) return;
    let active = true;
    const open = async () => {
      const { openGrantedSection } = await import('../../lib/characters/sharing');
      return Promise.all(records.map(async (record): Promise<[string, CharacterPicture] | null> => {
        const card = await openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys).catch(() => null);
        if (!card?.ok) return null;
        if (card.value.portrait) return [record.id, { portrait: card.value.portrait }];
        const art = portraitArt(card.value.art);
        return art ? [record.id, { art }] : null;
      }));
    };
    open()
      .then((entries) => {
        if (active) setPortraits(new Map(entries.filter((entry): entry is [string, CharacterPicture] => entry !== null)));
      })
      .catch((err: unknown) => console.warn('[encounters] Loading character portraits failed:', err));
    return () => {
      active = false;
    };
  }, [records, keys]);
  return portraits;
}

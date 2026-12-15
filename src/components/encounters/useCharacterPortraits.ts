/**
 * Portraits of the campaign's player characters for encounter pictures
 * (plan 20261215_plan_encounter_gui.md, G1). Every member may open the
 * character cards of the campaign; the portrait reference comes from the
 * card, so pictures of player characters never travel in encounter events.
 */
import { useEffect, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { openGrantedSection } from '../../lib/characters/sharing';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import type { PortraitRef } from '../../lib/rules/srd521/parse';

export function useCharacterPortraits(records: readonly CampaignCharacterRecord[], keys: CampaignKeys | null): ReadonlyMap<string, PortraitRef> {
  const [portraits, setPortraits] = useState<ReadonlyMap<string, PortraitRef>>(new Map());
  useEffect(() => {
    if (!keys) return;
    let active = true;
    Promise.all(
      records.map(async (record): Promise<[string, PortraitRef] | null> => {
        const card = await openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys).catch(() => null);
        return card?.ok && card.value.portrait ? [record.id, card.value.portrait] : null;
      }),
    )
      .then((entries) => {
        if (active) setPortraits(new Map(entries.filter((entry): entry is [string, PortraitRef] => entry !== null)));
      })
      .catch((err: unknown) => console.warn('[encounters] Loading character portraits failed:', err));
    return () => {
      active = false;
    };
  }, [records, keys]);
  return portraits;
}

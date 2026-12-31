/**
 * Names and pictures of the campaign's characters for the rest of the group.
 * DM roles take characters along with what this reads of them.
 */
import { useEffect, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { fetchCampaignRecords } from '../../lib/characters/client';
import { openGrantedSection } from '../../lib/characters/sharing';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import type { CharacterCardSection } from '../../lib/rules/srd521/parse';
import { compareLabels } from '../../lib/ui/collate';

export interface RestPerson {
  id: string;
  card: CharacterCardSection | null;
  record: CampaignCharacterRecord;
}

/** null while they load; characters parked for later and drafts rest with nobody */
export function useRestPeople(campaignId: string, keys: CampaignKeys): RestPerson[] | null {
  const [people, setPeople] = useState<RestPerson[] | null>(null);
  useEffect(() => {
    let active = true;
    fetchCampaignRecords(campaignId)
      .then((records) =>
        Promise.all(
          records
            .filter((record) => record.status === 'complete' && !record.reserve)
            .map(async (record): Promise<RestPerson> => {
              const card = await openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys);
              return { id: record.id, card: card.ok ? card.value : null, record };
            }),
        ),
      )
      .then((opened) => active && setPeople(opened.sort((a, b) => compareLabels(a.card?.name ?? '', b.card?.name ?? ''))))
      .catch((err: unknown) => {
        console.error('[rests] Loading the characters failed:', err);
        if (active) setPeople([]);
      });
    return () => {
      active = false;
    };
  }, [campaignId, keys]);
  return people;
}

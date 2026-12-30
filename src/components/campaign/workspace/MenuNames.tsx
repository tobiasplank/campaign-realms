/**
 * Names the reader's own characters in the menu (CampaignHeader.astro,
 * CampaignMenu.astro), which the server can only call "My character". Waits
 * until the vault is open in this tab, never asks for it, and keeps the names
 * in the page alone.
 */
import { fetchOwnCards, openOwnSection } from '../../../lib/characters/client';
import { useDmAutomat } from './useDmAutomat';

const TABLES = [] as const;
const firstName = (name: string) => name.trim().split(/\s+/)[0];

export default function MenuNames({ userId, campaignId }: { userId: string; campaignId: string }) {
  useDmAutomat(
    userId,
    campaignId,
    TABLES,
    async (_keys, identity) => {
      const records = (await fetchOwnCards()).filter((record) => record.campaignId === campaignId);
      await Promise.all(
        records.map(async (record) => {
          const card = await openOwnSection(record.id, 'card', record.sections.card, identity, false);
          if (!card.ok || !card.value.name) return;
          for (const place of document.querySelectorAll<HTMLElement>(`[data-own-name="character-${CSS.escape(record.publicId)}"]`)) {
            // The bar of the phone has room for one word
            place.textContent = 'short' in place.dataset ? firstName(card.value.name) : card.value.name;
          }
        }),
      );
    },
    { repeat: false },
  );
  return null;
}

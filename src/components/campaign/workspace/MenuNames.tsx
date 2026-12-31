/**
 * Names the reader's own characters in the menu (CampaignHeader.astro,
 * CampaignMenu.astro), which the server can only call "My character". Waits
 * until the vault is open in this tab, never asks for it, and keeps the names
 * in the page alone. The bars have room for the first
 * name; lists show the whole.
 */
import { shortName } from '../../../lib/campaign/shortName';
import { fetchOwnCards, openOwnSection } from '../../../lib/characters/client';
import { useDmAutomat } from './useDmAutomat';

const TABLES = [] as const;
/** The phone's bar, and the header without the entries of its panels */
const BARS = '[data-campaign-foot], [data-campaign-head] [data-menu-area]:not(ul *)';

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
          for (const place of document.querySelectorAll(`[data-own-name="character-${CSS.escape(record.publicId)}"]`)) place.textContent = place.closest(BARS) ? shortName(card.value.name) : card.value.name;
        }),
      );
    },
    { repeat: false },
  );
  return null;
}

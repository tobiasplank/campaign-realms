/**
 * Trades, gifts and repairs other members offer the reader's own characters
 * (src/lib/campaign/offers.ts) show as a hint on any page of the campaign and
 * in the overview, until they are answered or taken back. A hint that was
 * closed stays closed on this device while the offer is the same. Waits until
 * the vault is open in this tab; it never asks for it.
 */
import { useEffect, useRef } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/asks';
import { fetchWaitingOffers, nameOffers, type NamedOffer } from '../../../lib/campaign/offers';
import { closedOffers, rememberClosed } from '../../../lib/campaign/closedOffers';
import { characterPath } from '../../../lib/characters/paths';
import { tradeHash } from '../../../lib/characters/sheetTabs';
import type { IconName } from '../../../lib/icons/registry.generated';
import { formatMessage } from '../../../lib/ui/format';
import { setNeedsYou } from '../../../lib/ui/needsYou';
import { dismissToast, showLastingToast } from '../../../lib/ui/toast';
import { useDmAutomat } from './useDmAutomat';

const TABLES = ['campaign_trades', 'campaign_inventory_entries', 'character_repair_offers'] as const;
const ICONS = { trade: 'handshake', gift: 'gift', repair: 'wrench' } as const satisfies Record<NamedOffer['kind'], IconName>;
/** The sheet opens where the offer is answered: a trade at its table, a gift in the inventory; a repair asks there by itself */
const hrefOf = ({ kind, id, publicId }: NamedOffer) => `${characterPath(publicId)}${kind === 'repair' ? '' : kind === 'trade' ? tradeHash(id) : '#inventory'}`;
const topicOf = ({ kind, id, characterId }: NamedOffer) => `offer:${kind}:${id}:${characterId}`;

interface OwnOffersProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** The member has more than one character here: the texts name whom it is for */
  named: boolean;
}

export default function OwnOffers({ lang, userId, campaignId, named }: OwnOffersProps) {
  const t = getTranslations(lang).asks;
  const textOf = (offer: NamedOffer) => {
    const values = { partner: offer.partner ?? t.someone, character: offer.character ?? '' };
    const other = named && offer.character !== null;
    if (offer.kind === 'gift') return formatMessage(other ? t.giftFor : t.gift, values);
    if (offer.kind === 'repair') return formatMessage(other ? t.repairFor : t.repair, values);
    if (offer.own) return formatMessage(other ? t.tradeAnswerFor : t.tradeAnswer, values);
    return formatMessage(other ? t.tradeFor : t.trade, values);
  };
  /** Hints that stand, by topic, with the state they are about */
  const shown = useRef(new Map<string, string>());
  useDmAutomat(userId, campaignId, TABLES, async (keys, identity) => {
    const offers = await nameOffers(campaignId, await fetchWaitingOffers(campaignId), keys, identity);
    const closed = closedOffers(userId);
    for (const offer of offers) {
      const topic = topicOf(offer);
      if (shown.current.get(topic) === offer.state || closed.has(offer.state)) continue;
      shown.current.set(topic, offer.state);
      const href = hrefOf(offer);
      showLastingToast(textOf(offer), { label: t.view, run: () => window.location.assign(href) }, 'info', topic, () => rememberClosed(userId, offer.state));
    }
    const open = new Set(offers.map(topicOf));
    for (const topic of shown.current.keys()) {
      if (open.has(topic)) continue;
      shown.current.delete(topic);
      dismissToast(topic);
    }
    setNeedsYou('offers', offers.map((offer) => ({ key: topicOf(offer), icon: ICONS[offer.kind], text: textOf(offer), openLabel: t.open, open: hrefOf(offer) })));
  }, { catchUp: true });
  useEffect(() => {
    const hints = shown.current;
    return () => {
      for (const topic of hints.keys()) dismissToast(topic);
      setNeedsYou('offers', []);
    };
  }, []);
  return null;
}

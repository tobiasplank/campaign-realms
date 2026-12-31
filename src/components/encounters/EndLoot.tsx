/**
 * What the reader's own characters were given after a fight, on its end
 * screen (redesign, stage 7): coins, items and XP a DM role handed out
 * since then, live, each with its picture (drawing b7-17). Until something arrives, whose turn it is.
 */
import { useEffect, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/items';
import '../../i18n/parts/campaign';
import '../../i18n/parts/encounters';
import { loadLedger } from '../../lib/campaign/advancementStore';
import { handedOutAfter, xpHandedOutAfter } from '../../lib/campaign/handedOut';
import type { TransferLine } from '../../lib/campaign/inventory';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { fetchInventory, openInventory } from '../../lib/campaign/inventoryStore';
import type { Identity } from '../../lib/crypto/identity';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { createRulesLabels } from '../character/labels';
import { formatPurse } from '../campaign/currency/labels';
import '../../styles/fight.css';
import ItemPicture from '../campaign/distribution/ItemPicture';
import { itemsText } from '../campaign/distribution/shared';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';

/** XP stand in the campaign's ledger, a content of its own */
const TABLES = ['campaign_inventory_entries', 'campaign_content'] as const;

interface Share {
  id: string;
  name: string;
  points?: number;
  coins: string;
  items: { ref: string | null; text: string }[];
  /** Rules texts of the items' pictures; null without items */
  content: DerivedSheet['content'] | null;
}

interface EndLootProps {
  dictionary: TranslationDictionary;
  lang: string;
  campaignId: string;
  identity: Identity;
  /** Opens the ledger of XP; null where characters don't level up by them */
  keys: CampaignKeys | null;
  /** The fight's title, the reason a DM role hands out under */
  title: string;
  /** The reader's own characters that fought */
  characters: readonly { id: string; name: string }[];
  sheets: ReadonlyMap<string, DerivedSheet>;
  endedAt: string;
}

export default function EndLoot({ dictionary, lang, campaignId, identity, keys, title, characters, sheets, endedAt }: EndLootProps) {
  const t = dictionary.encounters.run.summary;
  const [given, setGiven] = useState<ReadonlyMap<string, TransferLine>>(new Map());
  const [xp, setXp] = useState<ReadonlyMap<string, number>>(new Map());
  const [round, setRound] = useState(0);
  const ids = characters.map((item) => item.id).join(' ');
  useRealtime(campaignId, TABLES, () => setRound((now) => now + 1), { throttleMs: 2000, enabled: ids !== '' });
  useEffect(() => {
    if (!ids) return;
    let active = true;
    const wanted = ids.split(' ');
    fetchInventory(campaignId, wanted)
      .then((response) => openInventory(campaignId, response, { kind: 'owner', identity }))
      .then(async ({ entries }) => {
        if (active) setGiven(handedOutAfter(entries, wanted, endedAt));
        if (!keys) return;
        // Without the ledger coins and items still show
        const { ledger } = await loadLedger(campaignId, keys, identity);
        if (active) setXp(xpHandedOutAfter(ledger.log, entries, wanted, endedAt, title));
      })
      .catch((err: unknown) => console.error('[encounters] Reading what was handed out failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity, keys, title, ids, endedAt, round]);

  const shares = useMemo(
    () =>
      characters.flatMap<Share>(({ id, name }) => {
        const points = xp.get(id);
        const line = given.get(id);
        const derived = sheets.get(id);
        if (!line || !derived?.ledger) return points ? [{ id, name, points, coins: '', items: [], content: null }] : [];
        const labels = createRulesLabels(dictionary, lang, derived.content);
        return [{ id, name, points, coins: formatPurse(line.coins, derived.ledger.book, dictionary.currencies, lang), items: line.items.map((item) => ({ ref: 'ref' in item ? item.ref : null, text: itemsText([item], (own) => ('ref' in own ? labels.entry('item', own.ref) : own.name), lang) })), content: derived.content }];
      }),
    [characters, given, xp, sheets, dictionary, lang],
  );
  if (shares.length === 0) return <p>{keys ? t.lootPlayer : t.lootAlone.player}</p>;
  return (
    <div className="w-full space-y-4" role="status">
      {shares.map(({ id, name, points, coins, items, content }) => (
        <section key={id} className="space-y-2" aria-label={characters.length > 1 ? formatMessage(t.receivedOf, { name }) : t.received}>
          <h3 className="realm-fight-heading">{characters.length > 1 ? formatMessage(t.receivedOf, { name }) : t.received}</h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {points !== undefined && (
              <PictureRow
                picture={
                  <span className="realm-fight-symbol">
                    <Icon name="star" />
                  </span>
                }
                name={formatMessage(t.xp, { xp: new Intl.NumberFormat(lang).format(points) })}
              />
            )}
            {coins && (
              <PictureRow
                picture={
                  <span className="realm-fight-symbol">
                    <Icon name="coins" />
                  </span>
                }
                name={coins}
              />
            )}
            {content && items.map((item, index) => (
              <PictureRow key={index} picture={<ItemPicture itemRef={item.ref} content={content} />} name={item.text} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

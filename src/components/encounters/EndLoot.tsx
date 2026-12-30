/**
 * What the reader's own characters were given after a fight, on its end
 * screen (redesign, stage 7): coins and items a DM role handed out since
 * then, live, each with its picture (drawing b7-17). Until something arrives, whose turn it is.
 */
import { useEffect, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/items';
import '../../i18n/parts/campaign';
import '../../i18n/parts/encounters';
import { handedOutAfter } from '../../lib/campaign/handedOut';
import type { TransferLine } from '../../lib/campaign/inventory';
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

const TABLES = ['campaign_inventory_entries'] as const;

interface EndLootProps {
  dictionary: TranslationDictionary;
  lang: string;
  campaignId: string;
  identity: Identity;
  /** The reader's own characters that fought */
  characters: readonly { id: string; name: string }[];
  sheets: ReadonlyMap<string, DerivedSheet>;
  endedAt: string;
}

export default function EndLoot({ dictionary, lang, campaignId, identity, characters, sheets, endedAt }: EndLootProps) {
  const t = dictionary.encounters.run.summary;
  const [given, setGiven] = useState<ReadonlyMap<string, TransferLine>>(new Map());
  const [round, setRound] = useState(0);
  const ids = characters.map((item) => item.id).join(' ');
  useRealtime(campaignId, TABLES, () => setRound((now) => now + 1), { throttleMs: 2000, enabled: ids !== '' });
  useEffect(() => {
    if (!ids) return;
    let active = true;
    const wanted = ids.split(' ');
    fetchInventory(campaignId, wanted)
      .then((response) => openInventory(campaignId, response, { kind: 'owner', identity }))
      .then(({ entries }) => active && setGiven(handedOutAfter(entries, wanted, endedAt)))
      .catch((err: unknown) => console.error('[encounters] Reading what was handed out failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity, ids, endedAt, round]);

  const shares = useMemo(
    () =>
      characters.flatMap(({ id, name }) => {
        const line = given.get(id);
        const derived = sheets.get(id);
        if (!line || !derived?.ledger) return [];
        const labels = createRulesLabels(dictionary, lang, derived.content);
        return [{ id, name, coins: formatPurse(line.coins, derived.ledger.book, dictionary.currencies, lang), items: line.items.map((item) => ({ ref: 'ref' in item ? item.ref : null, text: itemsText([item], (own) => ('ref' in own ? labels.entry('item', own.ref) : own.name), lang) })), content: derived.content }];
      }),
    [characters, given, sheets, dictionary, lang],
  );
  if (shares.length === 0) return <p>{t.lootPlayer}</p>;
  return (
    <div className="w-full space-y-4" role="status">
      {shares.map(({ id, name, coins, items, content }) => (
        <section key={id} className="space-y-2" aria-label={characters.length > 1 ? formatMessage(t.receivedOf, { name }) : t.received}>
          <h3 className="realm-fight-heading">{characters.length > 1 ? formatMessage(t.receivedOf, { name }) : t.received}</h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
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
            {items.map((item, index) => (
              <PictureRow key={index} picture={<ItemPicture itemRef={item.ref} content={content} />} name={item.text} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

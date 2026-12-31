/**
 * The items of a quest on its page (plan 20261221_plan_next_stage/07, phase
 * 3b). DM roles see who has what and change the lines; everyone else sees what
 * they have themselves and what lies in the party chest.
 */
import { useState } from 'react';
import Button from '../base/Button';
import PictureRow from '../base/PictureRow';
import HolderFace from '../campaign/shared/HolderFace';
import type { DetailsProps } from './questFacts';
import QuestItemDialog from './QuestItemDialog';
import QuestItemPicture from './QuestItemPicture';
import { withItem } from './QuestItemsField';
import { itemLine } from './questItemLine';
import { holderName, ownCount, unreadLine } from './questHolders';
import type { HoldingsState } from './useQuestHoldings';
import '../../i18n/parts/quests';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { questEnding } from '../../lib/quests/quest';
import { QUEST_ITEM_LIMITS, countQuestItem, newQuestItem, type QuestItemEntry } from '../../lib/quests/questItems';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/campaign.css';
import '../../styles/shops.css';

export default function QuestItems({ holdings: { holdings, failed }, ...props }: DetailsProps & { holdings: HoldingsState }) {
  const { quest, dictionary, context, isDm } = props;
  const t = dictionary.quests.items;
  const { items } = quest;
  const [open, setOpen] = useState<QuestItemEntry | null>(null);
  const ending = questEnding(quest.payload.status);
  const hiddenGoals = quest.secret?.payload.objectives ?? [];
  const goals = [...quest.payload.objectives.map(({ id, text }) => ({ id, text, hidden: false })), ...hiddenGoals.map(({ id, text }) => ({ id, text, hidden: true }))];
  const hidden = { hidden: new Set(hiddenGoals.map(({ id }) => id)) };
  const save = (next: QuestItemEntry[]) => {
    setOpen(null);
    props.onPatch({ items: next });
  };
  const detail = (entry: QuestItemEntry) => {
    const line = isDm ? itemLine(entry, hidden, quest.stored.items, context, t) : t.uses[entry.use];
    if (!holdings) return line;
    const { held, complete } = countQuestItem(entry, holdings.holders);
    if (!isDm) return ownCount(held, t);
    const shop = complete ? null : holdings.soldTo(entry.ref);
    const shopName = shop && props.shopName(shop);
    return (
      <>
        <span className="block">{line}</span>
        {held.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {held.map(({ holder, count }) => (
              <span key={holder} className="inline-flex items-center gap-1.5">
                <HolderFace small holder={holder} picture={holdings.cards.get(holder)} />
                {formatMessage(t.end.holder, { name: holderName(holder, holdings, props), count })}
              </span>
            ))}
          </span>
        )}
        {shopName ? <span className="block">{formatMessage(t.soldTo, { shop: shopName })}</span> : held.length === 0 && <span className="block">{t.nobody}</span>}
      </>
    );
  };
  const amount = (entry: QuestItemEntry) => {
    if (!holdings) return entry.need;
    const { total } = countQuestItem(entry, holdings.holders);
    return entry.need === null ? total : formatMessage(t.countOf, { count: total, need: entry.need });
  };
  const unread = holdings && unreadLine(holdings, props);
  return (
    <section>
      <h2 className="realm-section-title">{t.title}</h2>
      {items.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {items.map((entry) => (
            <PictureRow
              key={entry.id}
              picture={<QuestItemPicture itemRef={entry.ref} context={context} />}
              name={context.itemLabel(entry.ref)}
              detail={detail(entry)}
              onOpen={isDm && !ending && !props.busy ? () => setOpen(entry) : undefined}
              end={<span className="realm-shop-price shrink-0">{amount(entry)}</span>}
            />
          ))}
        </ul>
      )}
      {!isDm && holdings && <p className="mt-2 text-2xs text-fg-secondary">{t.counted}</p>}
      {unread && <p className="mt-2 text-2xs text-fg-secondary">{unread}</p>}
      {failed && <p className="mt-2 text-2xs text-fg-secondary">{t.failed}</p>}
      {isDm && !ending && items.length < QUEST_ITEM_LIMITS.items && (
        <div className="mt-2">
          <Button variant="ghost" icon="plus" disabled={props.busy} onClick={() => setOpen(newQuestItem(uuidV7(), ''))}>
            {t.add}
          </Button>
        </div>
      )}
      {open && (
        <QuestItemDialog
          entry={open}
          isNew={!items.some(({ id }) => id === open.id)}
          context={context}
          dictionary={dictionary}
          options={context.questItems.filter((item) => !item.disabled || item.ref === open.ref).map((item) => ({ value: item.ref, label: item.label }))}
          goals={goals}
          stored={quest.stored.items}
          busy={props.busy}
          onDone={(entry) => save(withItem(items, entry))}
          onRemove={() => save(items.filter(({ id }) => id !== open.id))}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

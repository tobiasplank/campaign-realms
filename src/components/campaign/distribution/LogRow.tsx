/**
 * One entry of the distribution log (phase P2c; redesign step 19): its kind,
 * what went where, when and by whom, and in a word what became of it. A
 * transfer whose sides don't match is marked; it doesn't count.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '../../base/Icon';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../i18n/parts/trades';
import '../../../styles/campaign.css';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { ChangeKind } from '../../../lib/campaign/inventory';
import { entryHolder, entryValid } from '../../../lib/campaign/inventoryStore';
import { isNothing, ledgerLines, type LedgerLine, type Things } from '../../../lib/campaign/ledgerLines';
import { dayTime } from '../../../lib/ui/dayTime';
import { formatMessage } from '../../../lib/ui/format';
import { formatPurse } from '../currency/labels';
import type { PartyData } from '../workspace/usePartyData';
import { itemsText } from './shared';
import { holderNames, type DistributionLedger, type LogGroup } from './useDistributionLedger';

const ICONS: Record<ChangeKind | 'dm', IconName> = {
  dm: 'sparkles',
  leader: 'crown',
  deposit: 'package',
  withdrawal: 'package',
  exchange: 'coins',
  trade: 'handshake',
  shop: 'store',
  use: 'flask',
  gift: 'gift',
  text: 'scroll-text',
  replace: 'scroll-text',
  ask: 'message-square',
  answer: 'message-square',
  condition: 'wrench',
  recover: 'backpack',
};

/** "2 Daggers, 5 GP" */
export const thingsText = ({ coins, items }: Things, ledger: DistributionLedger, dictionary: TranslationDictionary, lang: Locale): string => [itemsText(items, ledger.labelOf, lang), formatPurse(coins, ledger.book, dictionary.currencies, lang)].filter(Boolean).join(', ');

interface LogRowProps {
  group: LogGroup;
  ledger: DistributionLedger;
  parties: PartyData;
  members: CampaignPlayer[];
  dictionary: TranslationDictionary;
  lang: Locale;
  /** Only what went where and when, for the latest on the page */
  plain?: boolean;
}

export default function LogRow({ group, ledger, parties, members, dictionary, lang, plain = false }: LogRowProps) {
  const t = dictionary.distributionHistory;
  const nameOf = holderNames(ledger, parties, dictionary);
  const memberName = (id: string) => members.find((member) => member.id === id)?.name ?? dictionary.roster.unknownCharacter;
  const listed = (holders: readonly string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(holders.map(nameOf));
  // A request that was granted shows what came, any other one what was asked for
  const answer = group.entries.find((opened) => opened.change.kind === 'answer');
  const granted = answer !== undefined && answer.change.items.length > 0;
  const sides = answer ? group.entries.filter((opened) => (opened === answer) === granted) : group.entries;
  const first = sides[0] ?? group.entries[0];
  const { change, entry } = first;
  const kind = entry.authorRole === 'dm' && change.kind !== 'replace' && change.kind !== 'answer' ? 'dm' : (change.kind ?? 'dm');
  const mismatch = group.entries.some((opened) => opened.change.kind !== 'ask' && !entryValid(opened, ledger.entries, ledger.book));
  const reasons = answer
    ? group.entries.flatMap((opened) => (opened.change.reason ? [formatMessage(t.said, { name: memberName(opened.entry.authorId), text: opened.change.reason })] : []))
    : group.entries.flatMap((opened) => (opened.change.reason ? [formatMessage(t.reason, { text: opened.change.reason })] : [])).slice(0, 1);

  const things = (value: Things) => (isNothing(value) ? dictionary.trades.nothing : thingsText(value, ledger, dictionary, lang));
  const words = (line: LedgerLine): string => {
    if (line.form === 'moved') return formatMessage(t.lines.moved, { things: things(line.things), from: nameOf(line.from), to: nameOf(line.to) });
    if (line.form === 'trade') return formatMessage(t.lines.trade, { first: nameOf(line.first), second: nameOf(line.second), given: things(line.given), received: things(line.received) });
    if (line.form === 'swap') return formatMessage(kind === 'text' || kind === 'replace' ? t.lines.became : t.lines.swap, { name: nameOf(line.holder), given: things(line.given), received: things(line.received) });
    // A side of a negotiated trade may have given papers, which the ledger doesn't name
    if (line.form === 'nothing') return formatMessage(t.lines.nothing, { names: listed(line.holders), what: change.offers ? t.noGoods : dictionary.trades.nothing });
    return formatMessage(kind === 'ask' ? t.lines.asked : t.lines[line.form], { names: listed(line.holders), things: things(line.things) });
  };
  const lines = ledgerLines(sides.map(({ entry: side, change: { coins, items } }) => ({ holder: entryHolder(side), coins, items })));

  let state: ReactNode = null;
  if (mismatch) state = <span className="text-danger">{t.mismatchHint}</span>;
  else if (entry.status !== 'applied') state = <span className={entry.status === 'pending' ? 'text-warning' : entry.status === 'declined' ? 'text-danger' : undefined}>{t.statuses[entry.status]}</span>;
  else if (entry.checkState === 'waiting') state = <span className="text-warning">{t.waitingCheck}</span>;

  return (
    <li className="flex items-start gap-3.5 px-3 py-3">
      {!plain && <Icon name={mismatch ? 'warning' : ICONS[kind]} className="mt-0.5 shrink-0 text-xl text-fg-secondary" />}
      <div className="min-w-0 flex-1 text-xs text-fg-secondary">
        {!plain && <p>{t.kinds[kind]}</p>}
        {lines.map((line, index) => (
          <p key={index} className="break-words text-sm font-semibold text-fg">
            {words(line)}
          </p>
        ))}
        {reasons.map((reason) => (
          <p key={reason} className="break-words">
            {reason}
          </p>
        ))}
        <p>
          {formatMessage(t.when, { when: dayTime(lang, group.at), name: memberName(entry.authorId) })}
          {state && <> · {state}</>}
        </p>
      </div>
    </li>
  );
}

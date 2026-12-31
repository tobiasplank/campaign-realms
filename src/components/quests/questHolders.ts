/** Who has the items of a quest, in words (plan 07, phase 3b) */
import type { DetailsProps } from './questFacts';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/quests';
import type { QuestHoldings } from '../../lib/quests/questHoldings';
import type { QuestItemCount } from '../../lib/quests/questItems';
import { formatMessage } from '../../lib/ui/format';

type Labels = TranslationDictionary['quests']['items'];
type Names = Pick<DetailsProps, 'dictionary' | 'lang' | 'partyNames' | 'characterNames'>;

const PARTY = 'party:';

export function holderName(holder: string, holdings: QuestHoldings, { dictionary, partyNames, characterNames }: Omit<Names, 'lang'>): string {
  const { items, unknown } = dictionary.quests;
  if (!holder.startsWith(PARTY)) return holdings.cards.get(holder)?.name ?? characterNames.get(holder) ?? unknown;
  return partyNames.size > 1 ? formatMessage(items.chestOf, { party: partyNames.get(holder.slice(PARTY.length)) ?? unknown }) : items.chest;
}

/** For everyone but DM roles: what is with them and what lies in the chests of their parties */
export function ownCount(held: QuestItemCount['held'], t: Labels): string {
  const sum = (chest: boolean) => held.reduce((total, { holder, count }) => total + (holder.startsWith(PARTY) === chest ? count : 0), 0);
  const counts = { self: sum(false), chest: sum(true) };
  return formatMessage(counts.self > 0 ? (counts.chest > 0 ? t.both : t.self) : counts.chest > 0 ? t.inChest : t.nowhere, counts);
}

const listOf = (lang: string, names: string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);

/** Says whose things don't count right now; null when all do */
export const unreadLine = (holdings: QuestHoldings, props: Names): string | null =>
  holdings.unread.length > 0 ? formatMessage(props.dictionary.quests.items.unread, { names: listOf(props.lang, holdings.unread.map((holder) => holderName(holder, holdings, props))) }) : null;

export const holdersLine = (parts: { holder: string; count: number }[], holdings: QuestHoldings, props: Names): string =>
  listOf(
    props.lang,
    parts.map(({ holder, count }) => formatMessage(props.dictionary.quests.items.end.holder, { name: holderName(holder, holdings, props), count })),
  );

/**
 * How the wiki names an entry in its lists: a link that opens inside the
 * page, its picture, and the line below its name.
 */
import type { MouseEvent, ReactNode } from 'react';
import EntryPicture from './EntryPicture';
import { isGrave, routeQuery, statusInLine, typeName, type CodexLabels, type CodexRoute, type CodexView } from './shared';
import { formatMessage } from '../../lib/ui/format';
import { openInside } from '../../lib/ui/openInside';
import { GROUP_TYPES } from '../../lib/wiki/entry';
import { shownTo } from '../../lib/wiki/filter';
import type { WikiGraph, WikiItem } from '../../lib/wiki/graph';
import { wikiIcon } from '../../lib/wiki/icons';
import { shownPicture } from '../../lib/world/shown';

export type Navigate = (route: CodexRoute, replace?: boolean) => void;

/** What every list of entries needs */
export interface EntryListProps {
  t: CodexLabels;
  lang: string;
  graph: WikiGraph;
  /** The view an entry is opened from stays beside it */
  view: CodexView;
  navigate: Navigate;
}

/** Where a link to an entry leads, and how the page opens it itself */
export function entryLink(item: WikiItem, { view, navigate }: Pick<EntryListProps, 'view' | 'navigate'>) {
  const route: CodexRoute = { page: 'entry', code: item.code, view };
  return { href: routeQuery(route), onOpen: (event: MouseEvent) => openInside(event, () => navigate(route)) };
}

export function EntryLink({ item, list, className, current, children }: { item: WikiItem; list: Pick<EntryListProps, 'view' | 'navigate'>; className?: string; current?: boolean; children?: ReactNode }) {
  const { href, onOpen } = entryLink(item, list);
  return (
    <a href={href} className={className} aria-current={current || undefined} onClick={onOpen}>
      {children ?? item.payload.title}
    </a>
  );
}

/** The first picture every reader of the entry sees, otherwise the sign of its kind */
export const pictureOf = (item: WikiItem) => shownPicture({ payload: {} }, item.payload);

export function ItemPicture({ item, large }: { item: WikiItem; large?: boolean }) {
  return <EntryPicture image={pictureOf(item)} sign={wikiIcon(item.payload.type)} group={GROUP_TYPES.has(item.payload.type)} large={large} />;
}

/** "in" would bend the article a German name begins with ("Der alte Leuchtturm") */
const BENDS = /^(der|die|das)\s/i;

/** "Building in Greyport", "Person, missing", "Person, DMs only" */
export function EntryLine({ item, t, lang, graph }: Pick<EntryListProps, 't' | 'lang' | 'graph'> & { item: WikiItem }) {
  const { payload } = item;
  // Where a place or a group lies tells it apart; a person is told by its status
  const place = payload.links.locatedIn && payload.type !== 'person' ? graph.byId.get(payload.links.locatedIn)?.payload.title : undefined;
  const type = typeName(payload, t);
  const status = statusInLine(payload, t, lang);
  const readers = shownTo(item);
  return (
    <>
      {place ? (BENDS.test(place) ? `${type}, ${place}` : formatMessage(t.list.typeIn, { type, place })) : type}
      {status && (
        <>
          {', '}
          <span className={isGrave(payload) ? 'font-semibold text-danger' : undefined}>{status}</span>
        </>
      )}
      {readers !== 'party' && (
        <>
          {', '}
          <span className="font-semibold text-gold">{readers === 'gm' ? t.list.dmOnly : t.list.limited}</span>
        </>
      )}
    </>
  );
}

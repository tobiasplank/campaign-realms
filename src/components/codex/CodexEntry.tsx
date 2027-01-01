/**
 * One entry of the wiki as it is read: title, summary and portrait upon the
 * painting, what is known of it in a word each, its text and pictures, how it
 * stands to others, and the comments. On wide screens the facts and the other
 * entries stand in a column of their own.
 */
import type { ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import EmptyArt from '../base/EmptyArt';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import { useWide } from '../../lib/ui/useWide';
import { formatMessage } from '../../lib/ui/format';
import { shortDay } from '../../lib/ui/dayDividers';
import { docHeadings } from '../../lib/wiki/doc';
import { PORTRAIT_TYPES } from '../../lib/wiki/entry';
import { shownTo } from '../../lib/wiki/filter';
import { ancestors, type WikiItem } from '../../lib/wiki/graph';
import { EntryLine, EntryLink, entryLink, ItemPicture, pictureOf, type EntryListProps } from './EntryLink';
import type { EntryActions } from './EntryMenu';
import type { ArticleConnections, ArticleLink } from '../../lib/world/articles';
import WikiDocView from './WikiDocView';
import { getTranslations, type Locale } from '../../i18n';
import AiTag from '../campaign/assistant/AiTag';
import SrdNotice from '../content/SrdNotice';
import { WikiOriginBlock, type OriginContext } from './WikiOrigin';
import WikiGallery, { WikiImageView } from './WikiGallery';
import { isGrave, relationTone, routeQuery, statusName, typeName, type SecretView } from './shared';
import '../../styles/campaign.css';
import '../../styles/writing.css';

interface CodexEntryProps extends EntryListProps {
  lang: Locale;
  isDm: boolean;
  item: WikiItem | undefined;
  openHref: (href: string) => void;
  onBack: () => void;
  secretView: SecretView;
  /** Secret passages of this entry that lost their place (DM roles) */
  moved?: number;
  /** DM roles: stores the article without its AI mark */
  onRemoveAi?: () => Promise<void>;
  /** Who stands for it when its author deleted their account */
  former?: ReactNode;
  /** The comment section below the text */
  comments?: ReactNode;
  /** Opens the live original of encyclopedia entries */
  origin: OriginContext | null;
  actions: EntryActions;
  /** Where the articles belong, from their entries in the world */
  entries: ReadonlyMap<string, ArticleConnections>;
  /** DM roles: what is not linked about it */
  hints?: ReactNode;
}

/** Another entry and how it belongs to this one */
interface Other {
  key: string;
  item: WikiItem;
  detail: ReactNode;
  end?: ReactNode;
}

function Others({ title, rows, list }: { title: string; rows: readonly Other[]; list: Pick<EntryListProps, 'view' | 'navigate'> }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h3 className="realm-section-title">{title}</h3>
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {rows.map(({ key, item, detail, end }) => (
          <PictureRow key={key} picture={<ItemPicture item={item} />} name={item.payload.title} detail={detail} {...entryLink(item, list)} end={end ?? <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />} />
        ))}
      </ul>
    </section>
  );
}

/** What the entry in the world names: a link where the reader can open its article, else its name */
function EntryLinks({ links, more, list, gmOnly }: { links: readonly ArticleLink[]; more?: string; list: EntryListProps; gmOnly: string }) {
  return (
    <dd>
      {links.map(({ id, title, articleId, rank, gmOnly: hidden }) => {
        const target = articleId && list.graph.byId.get(articleId);
        const notes = [rank, hidden ? gmOnly : undefined].filter((text) => text !== undefined);
        return (
          <span key={id}>
            {target ? <EntryLink item={target} list={list} /> : title}
            {notes.length > 0 && `, ${notes.join(', ')}`}
          </span>
        );
      })}
      {more && <span>{more}</span>}
    </dd>
  );
}

const ranksOf = (entries: CodexEntryProps['entries'], id: string) => (entries.get(id)?.member ?? []).flatMap(({ rank }) => rank ?? []);
const rankIn = (entries: CodexEntryProps['entries'], id: string, groupId: string) => entries.get(id)?.member.find(({ articleId }) => articleId === groupId)?.rank;

export default function CodexEntry({ isDm, item, openHref, onBack, secretView, moved = 0, former, comments, origin, onRemoveAi, actions, entries, hints, ...list }: CodexEntryProps) {
  const { t, lang, graph, navigate, view } = list;
  const e = t.entry;
  const beside = useWide('80rem');
  const confirmation = useConfirmation(e.cancel);
  if (!item)
    return (
      <EmptyArt
        size="stage"
        title={e.notFoundTitle}
        action={
          <Button variant="primary" onClick={onBack}>
            {e.back}
          </Button>
        }
      >
        {e.notFound}
      </EmptyArt>
    );

  const { payload } = item;
  const { links, source } = payload;
  const known = (ids: readonly string[]) => ids.map((id) => graph.byId.get(id)).filter((entry) => entry !== undefined);
  const headings = docHeadings(payload.doc);
  const status = statusName(payload, t);
  const readers = shownTo(item);
  const hasText = payload.doc.content.some((node) => node.type !== 'paragraph' || (node.content ?? []).length > 0);
  const slots = payload.gallery ?? [];
  const portrait = PORTRAIT_TYPES.has(payload.type) ? pictureOf(item) : null;
  const linksTo = (items: readonly WikiItem[], detail?: string) => (
    <dd>
      {items.map((entry) => (
        <span key={entry.id}>
          <EntryLink item={entry} list={list} />
          {detail && `, ${detail}`}
        </span>
      ))}
    </dd>
  );
  const facts: { label: string; value: ReactNode }[] = [];
  if (status) facts.push({ label: e.status, value: <dd className={isGrave(payload) ? 'font-semibold text-danger' : undefined}>{status}</dd> });
  if (payload.rank && !ranksOf(entries, item.id).includes(payload.rank)) facts.push({ label: e.rank, value: <dd>{payload.rank}</dd> });
  const entry = entries.get(item.id);
  if (entry) {
    const add = (label: string, links: readonly ArticleLink[], more?: string) => {
      if (links.length > 0) facts.push({ label, value: <EntryLinks links={links} more={more} list={list} gmOnly={t.list.dmOnly} /> });
    };
    add(e.locatedIn, entry.places, entry.morePlaces > 0 ? formatMessage(e.morePlaces, { count: entry.morePlaces }) : undefined);
    add(e.partOf, entry.above);
    add(e.memberOf, entry.member);
  }
  /** What stands in the article itself: everything without an entry, else only what an entry can't name */
  const said = (id: string | undefined, named: readonly ArticleLink[] = []) => id !== undefined && named.every(({ articleId }) => articleId !== id);
  const own = entry?.beside ?? links;
  const places = entry ? known(own.locatedIn ? [own.locatedIn] : []) : ancestors(graph, item, 'locatedIn');
  if (places.length > 0) facts.push({ label: e.locatedIn, value: linksTo(places) });
  const above = own.partOf && said(own.partOf.id, entry?.above) ? known([own.partOf.id]) : [];
  if (above.length > 0) facts.push({ label: e.partOf, value: linksTo(above, own.partOf?.rank) });
  const groups = known(own.memberOf ?? []);
  if (groups.length > 0) facts.push({ label: e.memberOf, value: linksTo(groups) });
  if (payload.aliases) facts.push({ label: e.aliases, value: <dd>{payload.aliases.join(', ')}</dd> });

  const line = (entry: WikiItem) => <EntryLine item={entry} t={t} lang={lang} graph={graph} />;
  const others = (items: readonly WikiItem[] | undefined, detail: (entry: WikiItem) => ReactNode = line): Other[] => (items ?? []).map((entry) => ({ key: entry.id, item: entry, detail: detail(entry) }));
  const regard = (kind: Parameters<typeof relationTone>[0], label: string | undefined) => (
    <span className="realm-codex-regard" data-tone={relationTone(kind)}>
      {label ?? t.relations[kind]}
    </span>
  );
  const relations: Other[] = (links.relations ?? []).flatMap((relation, index) =>
    known([relation.id]).map((target) => ({
      key: `${index}`,
      item: target,
      detail: regard(relation.kind, relation.label),
      end: relation.audience && (
        <span className="shrink-0 text-gold" title={secretView.title(relation.audience)}>
          <Icon name="eye-off" />
          <span className="sr-only">{secretView.title(relation.audience)}</span>
        </span>
      ),
    })),
  );
  const incoming: Other[] = (graph.incoming.get(item.id) ?? []).map(({ from, relation }, index) => ({ key: `${index}`, item: from, detail: regard(relation.kind, relation.label) }));

  const picture = portrait && <WikiImageView image={portrait} t={t.gallery} className="realm-codex-portrait" fit="cover" />;
  const factSheet = facts.length > 0 && (
    <dl className="realm-facts">
      {facts.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          {value}
        </div>
      ))}
    </dl>
  );
  const around = (
    <>
      <Others title={e.relations} rows={relations} list={list} />
      <Others title={e.incoming} rows={incoming} list={list} />
      <Others title={e.members} rows={others(graph.members.get(item.id), (entry) => rankIn(entries, entry.id, item.id) ?? entry.payload.rank ?? line(entry))} list={list} />
      <Others title={e.parts} rows={others(graph.parts.get(item.id), (entry) => entry.payload.links.partOf?.rank ?? line(entry))} list={list} />
      <Others title={e.places} rows={others(graph.located.get(item.id), (entry) => typeName(entry.payload, t))} list={list} />
      <Others title={e.mentions} rows={others(graph.mentions.get(item.id))} list={list} />
    </>
  );
  const original = source && !source.taken && <WikiOriginBlock source={source} context={origin} t={t.encyclopedia} />;
  const linkTarget = (id: string) => {
    const target = graph.byId.get(id);
    return target ? { href: routeQuery({ page: 'entry', code: target.code, view }), title: target.payload.title } : null;
  };

  return (
    <article className="realm-codex-entry">
      <div className="min-w-0 space-y-8">
        <header className="realm-codex-head">
          <div className="realm-on-picture space-y-1">
            <h2 className="font-serif text-4xl font-medium leading-tight text-heading [overflow-wrap:anywhere]">{payload.title}</h2>
            <p>
              {typeName(payload, t)}
              {readers !== 'party' && (
                <>
                  {', '}
                  <span className="font-semibold text-gold">{payload.audience && isDm ? secretView.labelOf(payload.audience) : readers === 'gm' ? t.list.dmOnly : t.list.limited}</span>
                </>
              )}
              {`, ${formatMessage(e.updated, { date: shortDay(item.updatedAt, lang) })}`}
            </p>
            <AiTag lang={lang} marked={payload.ai} onRemove={onRemoveAi} />
          </div>
          {(payload.summary || (!beside && picture)) && (
            <div className="realm-codex-lead">
              {!beside && picture}
              {payload.summary && <p>{payload.summary}</p>}
            </div>
          )}
          {actions.canEdit(item) && (
            <div className="-ml-2 flex flex-wrap items-center gap-x-5 gap-y-1">
              <Button variant="ghost" icon="pencil" onClick={() => navigate({ page: 'edit', code: item.code })}>
                {isDm ? e.edit : t.editors.editText}
              </Button>
              {actions.onDelete && (
                <Button
                  variant="danger"
                  onClick={() => actions.paired(item) ? void actions.onDelete?.(item) : confirmation.ask({ key: item.id, text: formatMessage(e.deleteQuestion, { entry: payload.title }), label: t.editor.delete, run: async () => actions.onDelete?.(item) })}
                >
                  {t.comments.removeShort}
                </Button>
              )}
            </div>
          )}
          {confirmation.bar(item.id)}
        </header>
        {hints}
        {isDm && moved > 0 && <Alert tone="warning">{formatMessage(t.secrets.moved, { count: moved })}</Alert>}
        {!beside && factSheet}
        {headings.length > 2 && (
          <details className="realm-codex-contents">
            <summary>
              {e.contents}
              <Icon name="chevron-down" />
            </summary>
            <ol>
              {headings.map((heading) => (
                <li key={heading.anchor} style={{ paddingLeft: `${Math.min(heading.level, 4) - 1}rem` }}>
                  <a href={`#wiki-${heading.anchor}`}>{heading.text}</a>
                </li>
              ))}
            </ol>
          </details>
        )}
        {source?.mode === 'after' && original}
        {hasText ? (
          <WikiDocView doc={payload.doc} linkTarget={linkTarget} onOpen={openHref} secretTitle={secretView.title} veilLabel={secretView.veilLabel} veilNote={t.secrets.veilNote} />
        ) : (
          !source && <p className="text-fg-secondary">{e.noText}</p>
        )}
        {source?.mode !== 'after' && original}
        {source?.taken && <SrdNotice dictionary={getTranslations(lang)} taken />}
        {(slots.length > 1 || !portrait) && <WikiGallery slots={slots} t={t} secretView={secretView} />}
        {former}
        {!beside && around}
        {comments}
      </div>
      {beside && (
        <aside className="min-w-0 space-y-8">
          {picture}
          {factSheet}
          {around}
        </aside>
      )}
    </article>
  );
}

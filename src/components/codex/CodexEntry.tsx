/**
 * One codex entry: the place chain above it, summary, table of contents,
 * text, and a fact box with its connections in both directions.
 */
import type { ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import Tag from '../base/Tag';
import { formatMessage } from '../../lib/ui/format';
import { docHeadings } from '../../lib/wiki/doc';
import { ancestors, type WikiGraph, type WikiItem } from '../../lib/wiki/graph';
import { EntryLink } from './CodexHome';
import { useEntryMenu, type EntryActions } from './EntryMenu';
import WikiDocView from './WikiDocView';
import { getTranslations, type Locale } from '../../i18n';
import AiTag from '../campaign/assistant/AiTag';
import SrdNotice from '../content/SrdNotice';
import { WikiOriginBlock, type OriginContext } from './WikiOrigin';
import WikiGallery from './WikiGallery';
import { routeQuery, statusName, typeName, type CodexLabels, type CodexRoute, type SecretView } from './shared';

interface CodexEntryProps {
  t: CodexLabels;
  lang: Locale;
  graph: WikiGraph;
  isDm: boolean;
  code: string;
  navigate: (route: CodexRoute, replace?: boolean) => void;
  openHref: (href: string) => void;
  secretView: SecretView;
  /** Secret passages of this entry that lost their place (DM roles) */
  moved?: number;
  /** DM roles, and players with write rights for this entry */
  canEdit: boolean;
  /** DM roles: stores the article without its AI mark */
  onRemoveAi?: () => Promise<void>;
  /** The comment section below the text */
  comments?: ReactNode;
  /** Opens the live original of encyclopedia entries */
  origin: OriginContext | null;
  /** Three-dot menu beside the edit button (delete for DM roles) */
  actions?: EntryActions;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{label}</dt>
      <dd className="text-sm text-fg">{children}</dd>
    </div>
  );
}

function LinkList({ items, navigate, detail }: { items: WikiItem[]; navigate: CodexEntryProps['navigate']; detail?: (item: WikiItem) => string | undefined }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const extra = detail?.(item);
        return (
          <li key={item.id}>
            <EntryLink item={item} navigate={navigate} className="text-fg hover:text-accent" />
            {extra && <span className="text-fg-muted"> · {extra}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export default function CodexEntry({ t, lang, graph, isDm, code, navigate, openHref, secretView, moved = 0, canEdit, comments, origin, onRemoveAi, actions }: CodexEntryProps) {
  const item = graph.byCode.get(code);
  // Delete only: open and edit are on the page already
  const { menu, bar } = useEntryMenu(item, t, navigate, actions?.onDelete ? { canEdit: () => false, onDelete: actions.onDelete } : undefined, true);
  const back = (
    <Button variant="ghost" size="sm" icon="arrow-left" onClick={() => navigate({ page: 'home', view: 'list' })}>
      {t.entry.back}
    </Button>
  );
  if (!item) {
    return (
      <div className="space-y-4">
        {back}
        <Alert tone="warning">{t.entry.notFound}</Alert>
      </div>
    );
  }

  const { payload } = item;
  const places = ancestors(graph, item, 'locatedIn').reverse();
  const headings = docHeadings(payload.doc);
  const status = statusName(payload, t);
  const locatedIn = payload.links.locatedIn ? graph.byId.get(payload.links.locatedIn) : undefined;
  const partOf = payload.links.partOf ? graph.byId.get(payload.links.partOf.id) : undefined;
  const memberOf = (payload.links.memberOf ?? []).map((id) => graph.byId.get(id)).filter((entry): entry is WikiItem => Boolean(entry));
  const relations = (payload.links.relations ?? []).flatMap((relation) => {
    const target = graph.byId.get(relation.id);
    return target ? [{ target, label: relation.label ?? t.relations[relation.kind], audience: relation.audience }] : [];
  });
  const incoming = graph.incoming.get(item.id) ?? [];
  const located = graph.located.get(item.id) ?? [];
  const parts = graph.parts.get(item.id) ?? [];
  const members = graph.members.get(item.id) ?? [];
  const mentions = graph.mentions.get(item.id) ?? [];
  const hasText = payload.doc.content.some((node) => node.type !== 'paragraph' || (node.content ?? []).length > 0);
  const updated = new Date(item.updatedAt).toLocaleDateString(lang, { dateStyle: 'medium' });

  const linkTarget = (id: string) => {
    const target = graph.byId.get(id);
    return target ? { href: routeQuery({ page: 'entry', code: target.code }), title: target.payload.title } : null;
  };

  return (
    <article className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {back}
        <div className="flex items-center gap-2">
          {canEdit && (
            <Button variant="secondary" size="sm" icon="pencil" onClick={() => navigate({ page: 'edit', code: item.code })}>
              {isDm ? t.entry.edit : t.editors.editText}
            </Button>
          )}
          {menu}
        </div>
      </div>
      {bar}

      <header className="space-y-2">
        {places.length > 0 && (
          <nav aria-label={t.entry.locatedIn} className="flex flex-wrap items-center gap-1 text-xs text-fg-muted">
            <Icon name="map-pin" />
            {places.map((place, index) => (
              <span key={place.id} className="flex items-center gap-1">
                {index > 0 && <Icon name="chevron-right" className="text-fg-faint" />}
                <EntryLink item={place} navigate={navigate} className="hover:text-accent" />
              </span>
            ))}
          </nav>
        )}
        <h2 className="font-serif text-2xl font-bold text-heading sm:text-3xl">{payload.title}</h2>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-muted">
          <span>{typeName(payload, t)}</span>
          {status && <span>{status}</span>}
          {isDm && item.payload.audience ? (
            <Tag variant="gold">{secretView.labelOf(item.payload.audience)}</Tag>
          ) : (
            item.visibility === 'gm' && <Tag variant="gold">{t.gmOnly}</Tag>
          )}
          <AiTag lang={lang} marked={payload.ai} onRemove={onRemoveAi} />
          <span className="text-2xs">{formatMessage(t.entry.updated, { date: updated })}</span>
        </p>
        {payload.summary && <p className="max-w-3xl text-base text-fg-secondary">{payload.summary}</p>}
      </header>

      {isDm && moved > 0 && <Alert tone="warning">{formatMessage(t.secrets.moved, { count: moved })}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-6">
          {payload.gallery && <WikiGallery slots={payload.gallery} t={t} secretView={secretView} />}
          {headings.length >= 2 && (
            <nav aria-label={t.entry.contents} className="rounded-lg border border-line-subtle bg-surface-sunken px-4 py-3">
              <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.entry.contents}</p>
              <ol className="mt-2 space-y-1 text-sm">
                {headings.map((heading) => (
                  <li key={heading.anchor} style={{ paddingLeft: `${(Math.min(heading.level, 4) - 1) * 0.75}rem` }}>
                    <a href={`#wiki-${heading.anchor}`} className="text-fg-secondary hover:text-accent">
                      {heading.text}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          {payload.source && !payload.source.taken && payload.source.mode === 'after' && <WikiOriginBlock source={payload.source} context={origin} t={t.encyclopedia} />}
          {hasText ? (
            <WikiDocView doc={payload.doc} linkTarget={linkTarget} onOpen={openHref} secretTitle={secretView.title} veilLabel={secretView.veilLabel} />
          ) : (
            !payload.source && <p className="text-sm text-fg-muted">{t.entry.noText}</p>
          )}
          {payload.source && !payload.source.taken && payload.source.mode !== 'after' && <WikiOriginBlock source={payload.source} context={origin} t={t.encyclopedia} />}
          {payload.source?.taken && <SrdNotice dictionary={getTranslations(lang)} taken />}
          {comments}
        </div>

        <aside className="space-y-4 rounded-lg border border-line-subtle bg-surface p-4 lg:self-start">
          <h3 className="font-serif text-base font-semibold text-heading">{t.entry.facts}</h3>
          <dl className="space-y-4">
            <Fact label={t.entry.type}>{typeName(payload, t)}</Fact>
            {status && <Fact label={t.entry.status}>{status}</Fact>}
            {payload.rank && <Fact label={t.entry.rank}>{payload.rank}</Fact>}
            {payload.aliases && <Fact label={t.entry.aliases}>{payload.aliases.join(', ')}</Fact>}
            {locatedIn && (
              <Fact label={t.entry.locatedIn}>
                <LinkList items={[locatedIn]} navigate={navigate} />
              </Fact>
            )}
            {partOf && (
              <Fact label={t.entry.partOf}>
                <LinkList items={[partOf]} navigate={navigate} detail={() => payload.links.partOf?.rank} />
              </Fact>
            )}
            {memberOf.length > 0 && (
              <Fact label={t.entry.memberOf}>
                <LinkList items={memberOf} navigate={navigate} />
              </Fact>
            )}
            {located.length > 0 && (
              <Fact label={t.entry.places}>
                <LinkList items={located} navigate={navigate} detail={(entry) => typeName(entry.payload, t)} />
              </Fact>
            )}
            {parts.length > 0 && (
              <Fact label={t.entry.parts}>
                <LinkList items={parts} navigate={navigate} detail={(entry) => entry.payload.links.partOf?.rank} />
              </Fact>
            )}
            {members.length > 0 && (
              <Fact label={t.entry.members}>
                <LinkList items={members} navigate={navigate} detail={(entry) => entry.payload.rank} />
              </Fact>
            )}
            {relations.length > 0 && (
              <Fact label={t.entry.relations}>
                <ul className="space-y-1">
                  {relations.map(({ target, label, audience }, index) => (
                    <li key={index}>
                      <span className="text-fg-muted">{label}: </span>
                      <EntryLink item={target} navigate={navigate} className="text-fg hover:text-accent" />
                      {audience && (
                        <span className="ml-1 inline-flex align-middle text-gold" title={secretView.title(audience)}>
                          <Icon name="eye-off" />
                          <span className="sr-only">{secretView.title(audience)}</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </Fact>
            )}
            {incoming.length > 0 && (
              <Fact label={t.entry.incoming}>
                <ul className="space-y-1">
                  {incoming.map(({ from, relation }, index) => (
                    <li key={index}>
                      <EntryLink item={from} navigate={navigate} className="text-fg hover:text-accent" />
                      <span className="text-fg-muted"> · {relation.label ?? t.relations[relation.kind]}</span>
                    </li>
                  ))}
                </ul>
              </Fact>
            )}
            {mentions.length > 0 && (
              <Fact label={t.entry.mentions}>
                <LinkList items={mentions} navigate={navigate} />
              </Fact>
            )}
          </dl>
        </aside>
      </div>
    </article>
  );
}

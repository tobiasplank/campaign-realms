/**
 * An entry of the world register: a page beside the folders, on phones in
 * their place (plan
 * documentation/20261224_plan_world_tree.md, phase 2; redesign): its picture
 * as the painting of the page, the way to it, and tiles for the persons,
 * organizations and places in it; quests, shops and texts that name it below.
 * A person stands before the picture of the place.
 */
import { useState, type ReactNode } from 'react';
import Artwork from '../base/Artwork';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import HeadPicture from '../base/HeadPicture';
import Icon, { type IconName } from '../base/Icon';
import Tag from '../base/Tag';
import AiTag from '../campaign/assistant/AiTag';
import { PersonLinkSummary, type PersonLinkData } from './PersonLinks';
import { entryFacts } from './WorldAside';
import WorldPicture, { hasPicture, useWorldPicture, type Articles } from './WorldPicture';
import { fightHref, rememberFightLabel } from './fightLinks';
import type { Locale } from '../../i18n';
import '../../styles/campaign.css';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/quests';
import '../../i18n/parts/shops';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { OpenQuest } from '../../lib/quests';
import type { ArtId } from '../../lib/art';
import type { OpenShop } from '../../lib/shops';
import { shopArt } from '../../lib/shops/art';
import { AREA_PICTURES } from '../../lib/campaign/modules';
import { formatMessage } from '../../lib/ui/format';
import { wikiCode } from '../../lib/wiki/graph';
import { matchesKind, worldPath, type WorldGraph, type WorldNode } from '../../lib/world';
import { sortedEntries } from '../../lib/world/folders';
import { shownMemberships } from '../../lib/world/shown';
import '../../styles/world.css';
import styles from '../../styles/world.late.css?url';

export { styles };

type Dictionary = TranslationDictionary;

/** A journal entry or quest whose texts may mention a node */
export interface MentionSource {
  key: string;
  kind: 'journal' | 'quest';
  title: string;
  href: string;
  texts: string[];
}
/** Tiles shown before "Show all" */
const SHOWN = 6;

/** A part of the entry: its name, how many there are, and a tile for each */
function Tiles<T>({ items, title, all: allLabel, tile }: { items: readonly T[]; title: string; all: string; tile: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  return (
    <section>
      <h2 className="realm-section-title">
        {title}
        {all || items.length <= SHOWN ? (
          <span>{items.length}</span>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
            {formatMessage(allLabel, { count: items.length })}
          </Button>
        )}
      </h2>
      <ul className="realm-world-tiles">{(all ? items : items.slice(0, SHOWN)).map(tile)}</ul>
    </section>
  );
}

const words = (name: string, detail: string | undefined) => (
  <>
    <span className="min-w-0 flex-1">
      <span className="realm-picture-rows__name">{name}</span>
      {detail && <span className="realm-picture-rows__detail">{detail}</span>}
    </span>
    <Icon name="chevron-right" className="realm-world-tiles__sign" />
  </>
);

/** A tile that leads to another page: what it is, painted or drawn as a sign */
const linkTile = (key: string, href: string, sign: IconName | { art: ArtId }, name: string, detail?: string) => (
  <li key={key}>
    <a href={href}>
      <span className="realm-world-pic realm-world-pic--large" data-sign={typeof sign === 'string' ? 'other' : undefined}>
        {typeof sign === 'string' ? <Icon name={sign} /> : <Artwork id={sign.art} sizes="8rem" className="h-full w-full object-cover" />}
      </span>
      {words(name, detail)}
    </a>
  </li>
);

/** The picture behind the title: that of the place, for persons that of where they are */
function EntryPainting({ way, articles }: { way: readonly WorldNode[]; articles: Articles }) {
  const place = way.findLast((step) => !matchesKind(step.payload.type, 'person') && hasPicture(step, articles));
  return place ? <PlacePainting key={place.id} node={place} articles={articles} /> : null;
}

function PlacePainting({ node, articles }: { node: WorldNode; articles: Articles }) {
  const url = useWorldPicture(node, articles);
  return url ? <HeadPicture id={AREA_PICTURES.world ?? 'place-map-table'} own={{ src: url }} /> : null;
}

function EntryHead({ node, graph, articles, dictionary, onSelect, aiTag }: { node: WorldNode; graph: WorldGraph; articles: Articles; dictionary: Dictionary; onSelect: (id: string) => void; aiTag: ReactNode }) {
  const url = useWorldPicture(node, articles);
  const isPerson = matchesKind(node.payload.type, 'person');
  const way = worldPath(graph, node.id);
  const above = way.at(-2);
  const type = dictionary.codex.types[node.payload.type];
  return (
    <header className="realm-world-head realm-on-picture">
      <EntryPainting way={way} articles={articles} />
      {isPerson && url && <img src={url} alt="" className="realm-world-side" />}
      <div>
        <p className="realm-world-way" data-short>
          {above ? (
            <button type="button" onClick={() => onSelect(above.id)}>
              {formatMessage(isPerson && matchesKind(above.payload.type, 'place') ? dictionary.world.page.personIn : dictionary.world.page.typeIn, { type, place: above.payload.title })}
            </button>
          ) : (
            type
          )}
        </p>
        <p className="realm-world-way">
          {way.slice(0, -1).map((step) => (
            <span key={step.id}>
              <button type="button" onClick={() => onSelect(step.id)}>
                {step.payload.title}
              </button>
              <Icon name="chevron-right" />
            </span>
          ))}
          <b>{type}</b>
        </p>
        <h1 className="realm-module-header__title">{node.payload.title}</h1>
        {(node.visibility !== 'party' || node.payload.ai) && (
          <p className="mt-1 flex flex-wrap items-center gap-3">
            {node.visibility !== 'party' && <Tag variant="gold">{dictionary.world.page.gmOnly}</Tag>}
            {aiTag}
          </p>
        )}
        {node.payload.summary && <p className="realm-world-summary">{node.payload.summary}</p>}
      </div>
    </header>
  );
}

export default function WorldEntry(props: {
  node: WorldNode;
  articles: Articles;
  graph: WorldGraph;
  dictionary: Dictionary;
  lang: Locale;
  isDm: boolean;
  links: PersonLinkData | null;
  encountersHref: string | null;
  codexHref: string | null;
  questsHref: string | null;
  /** Offered quests from this node and the nodes inside it */
  board: OpenQuest[];
  shopsHref: string | null;
  /** Shops at this node, inside it, or run by this person */
  shops: OpenShop[];
  /** Journal entries and quests that mention this node */
  mentionedIn: MentionSource[];
  onSelect: (id: string) => void;
  onEdit: () => void;
  onAddInside: () => void;
  onDelete: () => Promise<void>;
  /** DM roles: stores the node without its AI mark */
  onRemoveAi?: () => Promise<void>;
}) {
  const { node, dictionary } = props;
  const t = dictionary.world.page;
  const children = props.graph.children.get(node.id) ?? [];
  const inside = sortedEntries(children);
  const nodeTile = (detailed: boolean) => (item: WorldNode) => (
    <li key={item.id}>
      <button type="button" onClick={() => props.onSelect(item.id)}>
        <WorldPicture node={item} articles={props.articles} large />
        {words(item.payload.title, detailed && item.visibility === 'party' && item.payload.summary ? item.payload.summary : entryFacts(item, dictionary))}
      </button>
    </li>
  );
  const confirmation = useConfirmation(dictionary.world.cancel);
  const askDelete = () =>
    confirmation.ask({ key: node.id, text: formatMessage(children.length > 0 ? t.deleteAskInside : t.deleteAsk, { name: node.payload.title }), label: t.delete, run: props.onDelete });
  const isPerson = matchesKind(node.payload.type, 'person');
  const secret = props.isDm && isPerson ? props.links?.secrets.get(node.id) : undefined;
  const fight = fightHref(props.encountersHref, secret?.payload);
  const { questsHref, shopsHref } = props;
  const article = props.articles.get(node.payload.wikiId ?? '') ?? null;
  const groups = shownMemberships(node, article, props.graph);
  return (
    <article className="space-y-8">
      <EntryHead {...props} aiTag={<AiTag lang={props.lang} marked={node.payload.ai} onRemove={props.onRemoveAi} />} />
      {(props.isDm || (node.payload.wikiId && props.codexHref)) && (
        <div className="realm-on-picture !mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          {fight && (
            <a className="realm-btn realm-btn--primary" href={fight} title={dictionary.world.combat.fightHint} onClick={() => rememberFightLabel(secret?.payload, node.payload.title)}>
              {dictionary.world.combat.fight}
            </a>
          )}
          {/* In a person nothing lies */}
          {props.isDm && !isPerson && (
            <Button variant="primary" onClick={props.onAddInside}>
              {t.newInside}
            </Button>
          )}
          {node.payload.wikiId && props.codexHref && (
            <a className="realm-btn realm-btn--ghost" href={`${props.codexHref}?entry=${wikiCode(node.payload.wikiId)}`}>
              <Icon name="book-open" />
              {t.openWiki}
            </a>
          )}
          {props.isDm && (
            <div className="flex gap-x-4">
              <Button variant="ghost" icon="pencil" className="max-sm:-ml-2" onClick={props.onEdit}>
                {t.edit}
              </Button>
              <Button variant="danger" onClick={askDelete}>
                {t.delete}
              </Button>
            </div>
          )}
        </div>
      )}
      {confirmation.bar(node.id)}
      {(groups.length > 0 || article?.rank) && (
        <dl className="realm-facts max-w-2xl">
          {groups.length > 0 && (
            <div>
              <dt>{t.partOf}</dt>
              <dd>
                {groups.map((group) => (
                  <button key={group.id} type="button" onClick={() => props.onSelect(group.id)}>
                    {group.payload.title}
                  </button>
                ))}
              </dd>
            </div>
          )}
          {article?.rank && (
            <div>
              <dt>{t.rank}</dt>
              <dd>{article.rank}</dd>
            </div>
          )}
        </dl>
      )}
      {props.links && secret && (secret.payload.npcId || secret.payload.statBlock) && (
        <section>
          <h2 className="realm-section-title">
            {dictionary.world.combat.legend} <span>{t.gmOnlyShort}</span>
          </h2>
          <PersonLinkSummary labels={dictionary.world.combat} data={props.links} secret={secret} />
        </section>
      )}
      <Tiles items={inside.person} title={t.filterPersons} all={t.showAll} tile={nodeTile(true)} />
      <Tiles items={inside.group} title={t.filterGroups} all={t.showAll} tile={nodeTile(true)} />
      <Tiles items={inside.place} title={t.placesInside} all={t.showAll} tile={nodeTile(false)} />
      {shopsHref && <Tiles items={props.shops} title={dictionary.shops.board} all={t.showAll} tile={(shop) => linkTile(shop.id, `${shopsHref}?shop=${shop.id}`, { art: shopArt(shop.payload.type) }, shop.payload.name, dictionary.shops.types[shop.payload.type ?? 'general'])} />}
      {questsHref && <Tiles items={props.board} title={dictionary.quests.board} all={t.showAll} tile={(quest) => linkTile(quest.id, `${questsHref}?quest=${quest.id}`, 'scroll-text', quest.payload.title, quest.payload.summary)} />}
      <Tiles
        items={props.mentionedIn}
        title={dictionary.mentions.mentionedIn}
        all={t.showAll}
        tile={(source) =>
          linkTile(source.key, source.href, source.kind === 'quest' ? 'scroll-text' : 'notebook', source.title, source.kind === 'quest' ? dictionary.mentions.mentionedQuest : dictionary.mentions.mentionedJournal)
        }
      />
    </article>
  );
}

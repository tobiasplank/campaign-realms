/**
 * An entry of the world register: a page beside the folders, on phones in
 * their place (plan
 * documentation/20261224_plan_world_tree.md, phase 2; redesign): its picture
 * as the painting of the page, the way to it, and what belongs to it: persons,
 * organizations and places for a place, members by rank for an organization
 * (views.ts); quests, shops and texts that name it below. A person stands
 * before the picture of the place.
 */
import { useState, type ReactNode } from 'react';
import Artwork from '../base/Artwork';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import HeadPicture from '../base/HeadPicture';
import Icon, { type IconName } from '../base/Icon';
import Tag from '../base/Tag';
import AiTag from '../campaign/assistant/AiTag';
import { PersonLinkSummary } from './PersonLinks';
import type { PersonLinkData } from './usePersonLinks';
import EntryNotes, { entryFacts } from './EntryWords';
import RankTree from './RankTree';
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
import PortraitImage from '../character/PortraitImage';
import { matchesKind, nodeRows, type WorldGraph, type WorldNode, type WorldTreeNode } from '../../lib/world';
import { shownMemberships, shownPlaces } from '../../lib/world/shown';
import { entryIn, rankLevels, wayTo, type WorldView } from '../../lib/world/views';
import '../../styles/world.css';
import styles from '../../styles/world.late.css?url';
import FormerNote from '../campaign/former/FormerNote';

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

const words = (name: string, detail: string | undefined, notes?: ReactNode) => (
  <>
    <span className="min-w-0 flex-1">
      <span className="realm-picture-rows__name">{name}</span>
      {detail && <span className="realm-picture-rows__detail">{detail}</span>}
      {notes}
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

function EntryHead({ node, graph, places, view, articles, dictionary, onSelect, aiTag }: { node: WorldNode; graph: WorldGraph; places: WorldView; view: WorldView; articles: Articles; dictionary: Dictionary; onSelect: (id: string) => void; aiTag: ReactNode }) {
  const url = useWorldPicture(node, articles);
  const isPerson = matchesKind(node.payload.type, 'person');
  const way = wayTo(view, node.id);
  const above = way.at(-1);
  const type = node.character ? dictionary.world.page.character : dictionary.codex.types[node.payload.type];
  const [at] = node.ties ? shownPlaces(node, graph) : [node];
  return (
    <header className="realm-world-head realm-on-picture">
      <EntryPainting way={[...(at ? [...wayTo(places, at.id), at] : []), ...(isPerson ? [] : [node])]} articles={articles} />
      {node.character && <PortraitImage {...node.character} alt="" className="realm-world-side rounded-none! border-0!" />}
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
          {way.map((step) => (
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
  /** What stands where, and who belongs to what; `view`: the one the reader chose */
  places: WorldView;
  groups: WorldView;
  view: WorldView;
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
  onAddMember: () => void;
  onDelete: () => Promise<void>;
  /** It has an article: `onDelete` asks itself what goes */
  paired: boolean;
  /** DM roles: what is not linked about it */
  hints: ReactNode;
  /** DM roles: stores the node without its AI mark */
  onRemoveAi?: () => Promise<void>;
}) {
  const { node, dictionary } = props;
  const t = dictionary.world.page;
  const isPerson = matchesKind(node.payload.type, 'person');
  const isGroup = matchesKind(node.payload.type, 'group');
  const isPlace = !isPerson && !isGroup;
  const nodeTile = (detail?: (item: WorldNode) => string | undefined) => (item: WorldNode) => (
    <li key={item.id}>
      <button type="button" onClick={() => props.onSelect(item.id)}>
        <WorldPicture node={item} articles={props.articles} large />
        {words(item.payload.title, detail ? detail(item) : entryFacts(item, dictionary), matchesKind(item.payload.type, 'person') && <EntryNotes node={item} graph={props.graph} kind="geographic" dictionary={dictionary} otherwise={item.payload.summary} />)}
      </button>
    </li>
  );
  const ofKind = (list: readonly WorldTreeNode[], kind: 'place' | 'group' | 'person') => list.flatMap((entry) => (matchesKind(entry.node.payload.type, kind) ? [entry.node] : []));
  const members = isGroup ? entryIn(props.groups.tree, node.id) : null;
  const levels = members ? rankLevels(members) : [];
  const subgroups = ofKind(members?.children ?? [], 'group');
  const here = isPlace ? (entryIn(props.places.tree, node.id)?.children ?? []) : [];
  const [persons, inside] = [ofKind(here, 'person'), ofKind(here, 'place')];
  const groupsHere = isPlace ? props.graph.nodes.filter((group) => matchesKind(group.payload.type, 'group') && group.ties?.places.includes(node.id)) : [];
  const groupSize = (group: WorldNode) => {
    const count = ofKind(entryIn(props.groups.tree, group.id)?.children ?? [], 'person').length;
    return entryFacts(group, dictionary, count === 0 ? undefined : count === 1 ? t.membersOne : formatMessage(t.membersCount, { count }));
  };
  const confirmation = useConfirmation(dictionary.world.cancel);
  const askDelete = () =>
    props.paired ? void props.onDelete() :
    confirmation.ask({ key: node.id, text: formatMessage(isGroup && levels.length > 0 ? t.deleteAskMembers : isPlace && persons.length + inside.length > 0 ? t.deleteAskInside : t.deleteAsk, { name: node.payload.title }), label: t.delete, run: props.onDelete });
  const secret = props.isDm && isPerson ? props.links?.secrets.get(node.id) : undefined;
  const fight = fightHref(props.encountersHref, secret?.payload);
  const { questsHref, shopsHref } = props;
  const article = props.articles.get(node.payload.wikiId ?? '') ?? null;
  const memberships = shownMemberships(node, props.graph);
  const itsPlaces = shownPlaces(node, props.graph);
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
            <Button variant="primary" onClick={isGroup ? props.onAddMember : props.onAddInside}>
              {isGroup ? t.addMember : t.newInside}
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
              {!node.character && (
                <Button variant="danger" onClick={askDelete}>
                  {t.delete}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {confirmation.bar(node.id)}
      <FormerNote rows={[...nodeRows(node), props.links?.secrets.get(node.id)?.handle]} isDm={props.isDm} />
      {props.hints}
      {isPerson && (memberships.length > 0 || itsPlaces.length > 0 || article?.rank) && (
        <dl className="realm-facts max-w-2xl">
          {itsPlaces.length > 0 && (
            <div>
              <dt>{t.placesOf}</dt>
              <dd>
                {itsPlaces.map((place) => (
                  <button key={place.id} type="button" onClick={() => props.onSelect(place.id)}>
                    {place.payload.title}
                  </button>
                ))}
              </dd>
            </div>
          )}
          {memberships.length > 0 && (
            <div>
              <dt>{t.memberOf}</dt>
              <dd>
                {memberships.map(({ group, rank, gmOnly }) => (
                  <span key={group.id} className="realm-membership">
                    <button type="button" onClick={() => props.onSelect(group.id)}>
                      {group.payload.title}
                    </button>
                    {(rank || gmOnly) && <span>{[rank, gmOnly ? t.gmOnlyShort : undefined].filter(Boolean).join(', ')}</span>}
                  </span>
                ))}
              </dd>
            </div>
          )}
          {article?.rank && memberships.every(({ rank }) => rank !== article.rank) && (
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
      {levels.length > 0 && (
        <section>
          <h2 className="realm-section-title">
            {t.hierarchy} <span>{levels.reduce((sum, level) => sum + level.members.length, 0)}</span>
          </h2>
          <RankTree levels={levels} graph={props.graph} articles={props.articles} dictionary={dictionary} onSelect={props.onSelect} />
        </section>
      )}
      <Tiles items={subgroups} title={t.subgroups} all={t.showAll} tile={nodeTile(groupSize)} />
      {isGroup && <Tiles items={itsPlaces} title={t.placesOf} all={t.showAll} tile={nodeTile((place) => (place.id === node.ties?.seat ? t.seat : entryFacts(place, dictionary)))} />}
      <Tiles items={persons} title={t.filterPersons} all={t.showAll} tile={nodeTile()} />
      <Tiles items={groupsHere} title={t.filterGroups} all={t.showAll} tile={nodeTile((group) => entryFacts(group, dictionary, group.ties?.seat === node.id ? t.seat : undefined))} />
      <Tiles items={inside} title={t.placesInside} all={t.showAll} tile={nodeTile()} />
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

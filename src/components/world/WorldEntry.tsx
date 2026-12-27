/**
 * An entry of the world register beside the list (plan
 * documentation/20261224_plan_world_tree.md, phase 2): its picture, the way
 * to it, and cards for the persons, organizations and places in it; quests,
 * shops and texts that name it below.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import Icon, { type IconName } from '../base/Icon';
import Tag from '../base/Tag';
import AiTag from '../campaign/assistant/AiTag';
import { PersonLinkSummary, type PersonLinkData } from './PersonLinks';
import WorldPicture, { useWorldPicture, type Articles } from './WorldPicture';
import { fightHref, rememberFightLabel } from './fightLinks';
import type { Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/quests';
import '../../i18n/parts/shops';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { OpenQuest } from '../../lib/quests';
import type { OpenShop } from '../../lib/shops';
import { formatMessage } from '../../lib/ui/format';
import { wikiCode } from '../../lib/wiki/graph';
import { matchesKind, worldIcon, worldPath, type WorldGraph, type WorldNode } from '../../lib/world';
import { sortedEntries } from '../../lib/world/folders';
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
/** Cards shown before "Show all" */
const SHOWN = 6;

function Cards({ nodes, articles, icon, title, all: allLabel, onSelect }: { nodes: readonly WorldNode[]; articles: Articles; icon: IconName; title: string; all: string; onSelect: (id: string) => void }) {
  const [all, setAll] = useState(false);
  if (nodes.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 font-serif text-base text-gold">
        <Icon name={icon} />
        <span>
          {title} <span className="ml-0.5 text-fg-muted">{nodes.length}</span>
        </span>
      </h3>
      <ul className="realm-world-cards">
        {(all ? nodes : nodes.slice(0, SHOWN)).map((node) => (
          <li key={node.id}>
            <button type="button" onClick={() => onSelect(node.id)}>
              <WorldPicture node={node} articles={articles} large />
              <span className="min-w-0">
                <b>{node.payload.title}</b>
                {node.payload.summary && <small>{node.payload.summary}</small>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!all && nodes.length > SHOWN && (
        <button type="button" className="realm-details-link text-sm" onClick={() => setAll(true)}>
          {formatMessage(allLabel, { count: nodes.length })}
        </button>
      )}
    </section>
  );
}

function EntryHead({ node, graph, articles, dictionary, onSelect, aiTag }: { node: WorldNode; graph: WorldGraph; articles: Articles; dictionary: Dictionary; onSelect: (id: string) => void; aiTag: ReactNode }) {
  const t = dictionary.world.page;
  const url = useWorldPicture(node, articles);
  const isPerson = matchesKind(node.payload.type, 'person');
  const wide = !!url && !isPerson;
  const above = worldPath(graph, node.id).slice(0, -1);
  return (
    <header className={wide ? 'realm-world-head realm-world-head--wide' : 'realm-world-head'}>
      {wide ? <img src={url} alt="" /> : <span className="realm-world-side">{url ? <img src={url} alt="" /> : <Icon name={worldIcon(node.payload.type)} />}</span>}
      <div>
        <p className="realm-world-way">
          {above.map((step) => (
            <span key={step.id}>
              <button type="button" onClick={() => onSelect(step.id)}>
                {step.payload.title}
              </button>
              <Icon name="chevron-right" />
            </span>
          ))}
          <span className="text-gold">{dictionary.codex.types[node.payload.type]}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-serif text-2xl font-bold text-heading">{node.payload.title}</h2>
          {node.visibility !== 'party' && <Tag variant="gold">{t.gmOnly}</Tag>}
          {aiTag}
        </div>
        {node.payload.summary && <p className="max-w-prose whitespace-pre-line text-sm text-fg">{node.payload.summary}</p>}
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
  const cards = { articles: props.articles, onSelect: props.onSelect, all: t.showAll };
  const confirmation = useConfirmation(dictionary.world.cancel);
  const askDelete = () =>
    confirmation.ask({ key: node.id, text: formatMessage(children.length > 0 ? t.deleteAskInside : t.deleteAsk, { name: node.payload.title }), label: t.delete, run: props.onDelete });
  return (
    <article className="space-y-4">
      <EntryHead {...props} aiTag={<AiTag lang={props.lang} marked={node.payload.ai} onRemove={props.onRemoveAi} />} />
      {(props.isDm || (node.payload.wikiId && props.codexHref)) && (
        <div className="flex flex-wrap items-center gap-2">
          {props.isDm && (
            <>
              <Button size="sm" variant="secondary" icon="pencil" onClick={props.onEdit}>
                {t.edit}
              </Button>
              <Button size="sm" variant="secondary" icon="plus" onClick={props.onAddInside}>
                {t.newInside}
              </Button>
            </>
          )}
          {node.payload.wikiId && props.codexHref && (
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={`${props.codexHref}?entry=${wikiCode(node.payload.wikiId)}`} title={t.openWiki}>
              <Icon name="book-open" />
              {dictionary.codex.title}
            </a>
          )}
          {props.isDm && <ActionMenu label={formatMessage(t.actions, { name: node.payload.title })} items={[{ id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: askDelete }]} />}
        </div>
      )}
      {confirmation.bar(node.id)}
      {props.isDm && props.links && matchesKind(node.payload.type, 'person') && (
        <div className="space-y-2">
          <PersonLinkSummary labels={dictionary.world.combat} data={props.links} secret={props.links.secrets.get(node.id)} />
          {(() => {
            const secret = props.links.secrets.get(node.id)?.payload;
            const href = fightHref(props.encountersHref, secret);
            return href ? (
              <a
                className="realm-details-link inline-flex items-center gap-1 text-sm"
                href={href}
                title={dictionary.world.combat.fightHint}
                onClick={() => rememberFightLabel(secret, node.payload.title)}
              >
                <Icon name="swords" />
                {dictionary.world.combat.fight}
              </a>
            ) : null;
          })()}
        </div>
      )}
      <Cards {...cards} nodes={inside.person} icon="user" title={t.filterPersons} />
      <Cards {...cards} nodes={inside.group} icon="users" title={t.filterGroups} />
      <Cards {...cards} nodes={inside.place} icon="map-pin" title={t.placesInside} />
      {props.questsHref && (
        <div className="space-y-1">
          <h3 className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-fg-muted">
            <Icon name="scroll-text" />
            {dictionary.quests.board}
          </h3>
          {props.board.length === 0 ? (
            <p className="text-sm text-fg-muted">{dictionary.quests.boardEmpty}</p>
          ) : (
            <ul className="space-y-1">
              {props.board.map((quest) => (
                <li key={quest.id}>
                  <a className="text-sm font-medium text-accent hover:underline" href={`${props.questsHref}?quest=${quest.id}`}>
                    {quest.payload.title}
                  </a>
                  {quest.payload.summary && <p className="text-xs text-fg-secondary">{quest.payload.summary}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {props.shopsHref && props.shops.length > 0 && (
        <div className="space-y-1">
          <h3 className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-fg-muted">
            <Icon name="store" />
            {dictionary.shops.board}
          </h3>
          <ul className="space-y-1">
            {props.shops.map((shop) => (
              <li key={shop.id}>
                <a className="text-sm font-medium text-accent hover:underline" href={`${props.shopsHref}?shop=${shop.id}`}>
                  {shop.payload.name}
                </a>
                {shop.payload.merchant.name && <p className="text-xs text-fg-secondary">{shop.payload.merchant.name}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {props.mentionedIn.length > 0 && (
        <div className="space-y-1">
          <h3 className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-fg-muted">
            <Icon name="at-sign" />
            {dictionary.mentions.mentionedIn}
          </h3>
          <ul className="space-y-1">
            {props.mentionedIn.map((source) => (
              <li key={source.key} className="flex items-center gap-2 text-sm">
                <Icon name={source.kind === 'quest' ? 'scroll-text' : 'notebook'} className="text-fg-muted" />
                <a className="text-accent hover:underline" href={source.href}>
                  {source.title}
                </a>
                <span className="text-2xs text-fg-muted">{source.kind === 'quest' ? dictionary.mentions.mentionedQuest : dictionary.mentions.mentionedJournal}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

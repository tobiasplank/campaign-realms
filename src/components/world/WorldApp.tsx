/**
 * World register page (phase W0): every member browses the places,
 * organizations and persons they may see; DM roles create, edit, link to
 * codex articles and take the codex geography over once. Everything is
 * decrypted in the browser.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import Tag from '../base/Tag';
import AiTag from '../campaign/assistant/AiTag';
import TextField from '../base/TextField';
import IdentityGate from '../identity/IdentityGate';
import WhereaboutsEditor from './WhereaboutsEditor';
import WorldBreadcrumb from './WorldBreadcrumb';
import WorldPicker from './WorldPicker';
import { useWorldGraph } from './useWorldGraph';
import { PersonLinkFields, PersonLinkSummary, usePersonLinks, type PersonLinkData } from './PersonLinks';
import { fightHref, rememberFightLabel } from './fightLinks';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
import '../../i18n/parts/journal';
import '../../i18n/parts/quests';
import '../../i18n/parts/shops';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { loadWiki } from '../../lib/wiki/store';
import { loadQuests, questBoard, type OpenQuest } from '../../lib/quests';
import { loadShops, shopsAt, type OpenShop } from '../../lib/shops';
import { loadPartyJournal } from '../../lib/journal/store';
import { mentionsOf } from '../../lib/mentions';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { wikiCode } from '../../lib/wiki/graph';
import { deleteWorldNode, descendantIds, importWorldNodes, planWikiImport, saveWorldNode, saveWorldSecret, searchWorld, worldIcon, worldTree, type WorldGraph, type WorldKind, type WorldNode, type WorldTreeNode, type WikiSource } from '../../lib/world';
import { WORLD_LIMITS, WORLD_PERSON_TYPES, WORLD_TYPES, type WorldType } from '../../lib/world/node';
import { NO_PERSON_LINKS, personLinksToSave, type PersonLinkValue } from '../../lib/world/secret';
import EmptyArt from '../base/EmptyArt';

// Loaded when they are shown (fix plan S8)
const CalendarPanel = later(() => import('../calendar/CalendarPanel'), { spinner: true });

const isPersonType = (type: WorldType): boolean => (WORLD_PERSON_TYPES as readonly string[]).includes(type);

interface WorldAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  /** Codex page when the module is on: linked articles open there */
  codexHref: string | null;
  /** Quest page when the module is on: places show their quest board */
  questsHref?: string | null;
  /** Shop page (shops module): shops at places and of merchants */
  shopsHref?: string | null;
  /** Journal page when the module is on: nodes list the entries that mention them */
  journalHref?: string | null;
  /** Encounters page (module on): persons with a sheet or stat block join fights from here */
  encountersHref?: string | null;
}

type Dictionary = TranslationDictionary;

/** A journal entry or quest whose texts may mention a node */
interface MentionSource {
  key: string;
  kind: 'journal' | 'quest';
  title: string;
  href: string;
  texts: string[];
}
type Editing = { mode: 'new'; parentId: string | null } | { mode: 'edit'; node: WorldNode };

export default function WorldApp(props: WorldAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <World {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

function World(props: WorldAppProps & { identity: Identity; dictionary: Dictionary }) {
  const { dictionary, identity } = props;
  const t = dictionary.world.page;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<WorldKind>('any');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [wiki, setWiki] = useState<WikiSource[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [tab, setTab] = useState<'register' | 'calendar' | 'whereabouts'>(() => (props.isDm && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'whereabouts' ? 'whereabouts' : 'register'));
  const world = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const graph = world.graph;
  const links = usePersonLinks(props.campaignId, keys, identity, props.lang, props.isDm);

  useEffect(() => {
    let active = true;
    ensureCampaignKeys(props.campaignId, identity)
      .then((campaignKeys) => active && setKeys(campaignKeys))
      .catch((err) => {
        console.error('[world] Opening the campaign keys failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [props.campaignId, identity]);

  // DM roles link nodes to codex articles and take the codex over
  useEffect(() => {
    if (!props.isDm || !props.codexHref || !keys) return;
    let active = true;
    loadWiki(props.campaignId, keys, identity)
      .then((load) => active && setWiki(load.items.map((item) => ({ id: item.id, visibility: item.visibility, payload: item.payload }))))
      .catch((err) => console.error('[world] Loading the codex failed:', err));
    return () => {
      active = false;
    };
  }, [props.isDm, props.codexHref, props.campaignId, keys, identity]);

  // Quests for the quest boards of places
  const [quests, setQuests] = useState<OpenQuest[]>([]);
  const [questRun, setQuestRun] = useState(0);
  useRealtime(props.campaignId, ['campaign_content'], () => setQuestRun((run) => run + 1), { enabled: Boolean((props.questsHref || props.journalHref || props.shopsHref) && keys), throttleMs: 1000 });
  useEffect(() => {
    if (!props.questsHref || !keys) return;
    let active = true;
    loadQuests(props.campaignId, keys, identity)
      .then((loaded) => active && setQuests(loaded))
      .catch((err) => console.error('[world] Loading the quests failed:', err));
    return () => {
      active = false;
    };
  }, [props.questsHref, props.campaignId, keys, identity, questRun]);

  // Shops at places and of merchants
  const [shops, setShops] = useState<OpenShop[]>([]);
  useEffect(() => {
    if (!props.shopsHref || !keys) return;
    let active = true;
    loadShops(props.campaignId, keys, identity)
      .then((loaded) => active && setShops(loaded))
      .catch((err) => console.error('[world] Loading the shops failed:', err));
    return () => {
      active = false;
    };
  }, [props.shopsHref, props.campaignId, keys, identity, questRun]);

  // Journal entries for "mentioned in"
  const [journal, setJournal] = useState<MentionSource[]>([]);
  useEffect(() => {
    if (!props.journalHref || !keys) return;
    let active = true;
    loadPartyJournal(props.campaignId, keys, identity)
      .then((loaded) => {
        if (!active) return;
        const comments = new Map<string, string[]>();
        for (const comment of loaded.comments) comments.set(comment.payload.entryId, [...(comments.get(comment.payload.entryId) ?? []), comment.payload.text]);
        setJournal(
          loaded.entries.map((entry) => ({
            key: `journal:${entry.id}`,
            kind: 'journal',
            title: entry.payload.title || dictionary.journal.entry.sessionReport,
            href: `${props.journalHref}#journal-entry-${entry.id}`,
            texts: [entry.payload.text, ...(comments.get(entry.id) ?? [])],
          })),
        );
      })
      .catch((err) => console.error('[world] Loading the journal failed:', err));
    return () => {
      active = false;
    };
  }, [props.journalHref, props.campaignId, keys, identity, questRun, dictionary]);
  const mentionSources = useMemo<MentionSource[]>(
    () => [
      ...journal,
      ...quests.map((quest) => ({ key: `quest:${quest.id}`, kind: 'quest' as const, title: quest.payload.title, href: `${props.questsHref}?quest=${quest.id}`, texts: [quest.payload.text] })),
    ],
    [journal, quests, props.questsHref],
  );

  const tree = useMemo(() => (graph ? worldTree(graph, kind) : []), [graph, kind]);
  const results = useMemo(() => (graph && query.trim() ? searchWorld(graph, query, kind) : []), [graph, query, kind]);
  const importPlan = useMemo(() => (graph && wiki ? planWikiImport(props.campaignId, wiki, graph) : []), [graph, wiki, props.campaignId]);
  const node = selected && graph ? graph.byId.get(selected) ?? null : null;

  const runImport = async () => {
    if (!keys || importPlan.length === 0) return;
    setImporting(true);
    let done = 0;
    try {
      await importWorldNodes(props.campaignId, importPlan, keys, identity, () => done++);
      showToast(formatMessage(t.imported, { count: done }), 'success');
    } catch (err) {
      console.error('[world] Taking the codex over failed:', err);
      showToast(done > 0 ? formatMessage(t.importPartial, { count: done }) : t.importFailed, 'danger');
    } finally {
      await world.reload();
      setImporting(false);
    }
  };

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;

  const row = (item: WorldNode, label: string, depth: number) => (
    <li key={item.id}>
      <button
        type="button"
        className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-hover ${selected === item.id ? 'bg-surface-hover text-accent' : 'text-fg'}`}
        style={{ paddingLeft: `${0.5 + depth * 1.25}rem` }}
        onClick={() => {
          setSelected(item.id);
          setEditing(null);
        }}
        aria-current={selected === item.id ? 'true' : undefined}
      >
        <Icon name={worldIcon(item.payload.type)} className="text-fg-muted" />
        <span className="truncate">{label}</span>
        <span className="ml-auto shrink-0 text-2xs text-fg-faint">{dictionary.codex.types[item.payload.type]}</span>
      </button>
    </li>
  );
  const renderTree = (nodes: WorldTreeNode[], depth: number): ReactElement[] => nodes.flatMap((entry) => [row(entry.node, entry.node.payload.title, depth), ...renderTree(entry.children, depth + 1)]);

  /** Nothing entered yet and no form open: the register is one stage */
  const emptyWorld = !!graph && graph.nodes.length === 0 && !editing;

  const filters: { value: WorldKind; label: string }[] = [
    { value: 'any', label: t.filterAll },
    { value: 'place', label: t.filterPlaces },
    { value: 'group', label: t.filterGroups },
    { value: 'person', label: t.filterPersons },
  ];

  return (
    <div className="space-y-4">
      <Tabs
        tabs={[
          { id: 'register', label: t.tabRegister, icon: 'globe' },
          { id: 'calendar', label: dictionary.calendar.tab, icon: 'calendar' },
          // DM roles set where parties and characters are (plan 20261220_plan_session_and_sheet_polish.md, phase 6)
          ...(props.isDm ? [{ id: 'whereabouts' as const, label: dictionary.world.whereabouts.tab, icon: 'map-pin' as const }] : []),
        ]}
        value={tab}
        onChange={setTab}
        label={t.tabsLabel}
        idPrefix="world"
      />
      <section {...tabPanelProps('world', 'calendar', tab === 'calendar')}>
        {tab === 'calendar' && keys && <CalendarPanel campaignId={props.campaignId} keys={keys} identity={identity} isDm={props.isDm} lang={props.lang} labels={dictionary.calendar} />}
      </section>
      {props.isDm && (
        <section {...tabPanelProps('world', 'whereabouts', tab === 'whereabouts')} className="realm-surface rounded-xl border border-line-subtle p-5">
          {tab === 'whereabouts' && keys && (
            <WhereaboutsEditor campaignId={props.campaignId} lang={props.lang} dictionary={dictionary} keys={keys} identity={identity} graph={graph} reloadGraph={world.reload} />
          )}
        </section>
      )}
      <section {...tabPanelProps('world', 'register', tab === 'register')} className="space-y-4">
      {emptyWorld && (
        <EmptyArt
          size="stage"
          art="empty-world"
          title={props.isDm ? t.emptyPage.title : t.emptyPage.playerTitle}
          action={
            props.isDm && (
              <>
                <Button variant="primary" icon="plus" onClick={() => setEditing({ mode: 'new', parentId: null })} disabled={!keys}>
                  {t.emptyPage.action}
                </Button>
                {importPlan.length > 0 && (
                  <Button variant="secondary" icon="link" busy={importing} onClick={() => void runImport()} title={t.importHint}>
                    {formatMessage(t.importCodex, { count: importPlan.length })}
                  </Button>
                )}
              </>
            )
          }
        >
          {props.isDm ? t.emptyPage.text : t.emptyPage.playerText}
        </EmptyArt>
      )}
      {!emptyWorld && (
      <>
      {props.isDm && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" icon="plus" onClick={() => setEditing({ mode: 'new', parentId: null })} disabled={!keys}>
            {t.newEntry}
          </Button>
          {importPlan.length > 0 && (
            <Button variant="secondary" icon="link" busy={importing} onClick={() => void runImport()} title={t.importHint}>
              {formatMessage(t.importCodex, { count: importPlan.length })}
            </Button>
          )}
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="space-y-3 rounded-xl border border-line realm-surface p-4" aria-label={t.listLabel}>
          <SegmentedControl options={filters} value={kind} onChange={setKind} label={t.filterLabel} />
          <SearchField label={dictionary.world.search} value={query} onChange={setQuery} placeholder={dictionary.world.search} clearLabel={dictionary.world.clearSearch} hideLabel />
          {!graph ? (
            <p className="text-xs text-fg-muted">{dictionary.world.loading}</p>
          ) : (
            <ul className="max-h-[70dvh] overflow-y-auto">
              {query.trim() ? results.map((item) => row(item, item.payload.title, 0)) : renderTree(tree, 0)}
            </ul>
          )}
          {graph && graph.nodes.length > 0 && (query.trim() ? results.length === 0 : tree.length === 0) && <p className="text-xs text-fg-muted">{dictionary.world.empty}</p>}
        </section>
        <section className="rounded-xl border border-line realm-surface p-5">
          {editing && keys && graph ? (
            <NodeForm
              key={editing.mode === 'edit' ? editing.node.id : `new-${editing.parentId ?? ''}`}
              editing={editing}
              graph={graph}
              lang={props.lang}
              wiki={wiki}
              links={links}
              dictionary={dictionary}
              onCancel={() => setEditing(null)}
              onSave={async (input, previous, personLinks) => {
                // The DM automat may have moved hidden links since the form opened: the same entry, only stored anew
                const now = previous ? graph.byId.get(previous.id) : undefined;
                const base = now && previous && now.visibility === previous.visibility && JSON.stringify(now.payload) === JSON.stringify(previous.payload) ? now : previous;
                const id = await saveWorldNode({ campaignId: props.campaignId, ...input }, base, keys, identity);
                if (links && personLinks) {
                  try {
                    await saveWorldSecret(props.campaignId, id, personLinks, links.secrets.get(id) ?? null, keys, identity);
                    await links.reload();
                  } catch (err) {
                    console.error('[world] Saving person links failed:', err);
                    showToast(dictionary.world.combat.saveFailed, 'danger');
                  }
                }
                // Players must not find a hidden place on a map: only then it counts as hidden
                const offMaps =
                  previous?.visibility !== 'party' ||
                  input.visibility === 'party' ||
                  (await import('../../lib/maps/marksStore')
                    .then(({ takeOffMaps }) => takeOffMaps(props.campaignId, id, keys, identity))
                    .catch((err: unknown) => {
                      console.error('[world] Taking a hidden place off the maps failed:', err instanceof Error ? err.name : 'unknown');
                      return false;
                    }));
                await world.reload();
                setEditing(null);
                setSelected(id);
                if (offMaps) showToast(t.saved, 'success');
                else showToast(formatMessage(t.stillOnMaps, { name: input.title }), 'warning');
              }}
            />
          ) : node && graph ? (
            <NodeDetails
              node={node}
              graph={graph}
              dictionary={dictionary}
              lang={props.lang}
              isDm={props.isDm}
              links={links}
              encountersHref={props.encountersHref ?? null}
              codexHref={props.codexHref}
              questsHref={props.questsHref ?? null}
              board={props.questsHref ? questBoard(quests, node.id, descendantIds(graph, node.id)) : []}
              shopsHref={props.shopsHref ?? null}
              shops={props.shopsHref ? [...new Set([...shopsAt(shops, node.id, descendantIds(graph, node.id)), ...shops.filter((shop) => shop.payload.merchant.worldId === node.id)])] : []}
              mentionedIn={mentionsOf(`world:${node.id}`, mentionSources, (source) => source.texts)}
              onSelect={setSelected}
              onEdit={() => setEditing({ mode: 'edit', node })}
              onRemoveAi={
                props.isDm && keys
                  ? async () => {
                      const { title, type, parentId, summary, wikiId } = node.payload;
                      await saveWorldNode({ campaignId: props.campaignId, title, type, parentId, summary, wikiId, visibility: node.visibility === 'party' ? 'party' : 'gm', ai: false }, node, keys, identity);
                      await world.reload();
                    }
                  : undefined
              }
              onAddInside={() => setEditing({ mode: 'new', parentId: node.id })}
              onDelete={async () => {
                try {
                  await deleteWorldNode(props.campaignId, node);
                  const secret = links?.secrets.get(node.id);
                  if (secret && keys) await saveWorldSecret(props.campaignId, node.id, NO_PERSON_LINKS, secret, keys, identity).catch(() => undefined);
                  setSelected(node.payload.parentId);
                  await world.reload();
                  showToast(t.deleted, 'success');
                } catch (err) {
                  console.error('[world] Deleting a node failed:', err);
                  showToast(t.deleteFailed, 'danger');
                }
              }}
            />
          ) : (
            <p className="text-sm text-fg-muted">{t.nothingSelected}</p>
          )}
        </section>
      </div>
      </>
      )}
      </section>
    </div>
  );
}

function NodeDetails(props: {
  node: WorldNode;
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
  const parent = node.payload.parentId ? props.graph.byId.get(node.payload.parentId) : undefined;
  return (
    <article className="space-y-4">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-serif text-xl font-bold text-heading">{node.payload.title}</h2>
          {node.visibility !== 'party' && <Tag variant="gold">{t.gmOnly}</Tag>}
          <AiTag lang={props.lang} marked={node.payload.ai} onRemove={props.onRemoveAi} />
        </div>
        <p className="text-xs text-fg-secondary">
          {dictionary.codex.types[node.payload.type]}
          {parent && (
            <>
              {' · '}
              <WorldBreadcrumb graph={props.graph} id={parent.id} labels={dictionary.world} />
            </>
          )}
        </p>
      </header>
      {node.payload.summary ? <p className="whitespace-pre-line text-sm text-fg">{node.payload.summary}</p> : <p className="text-sm text-fg-muted">{dictionary.world.noSummary}</p>}
      {props.isDm && props.links && isPersonType(node.payload.type) && (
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
      {node.payload.wikiId && props.codexHref && (
        <a className="inline-flex items-center gap-1 text-sm text-accent hover:underline" href={`${props.codexHref}?entry=${wikiCode(node.payload.wikiId)}`}>
          <Icon name="book-open" />
          {t.openWiki}
        </a>
      )}
      {children.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">{t.inside}</h3>
          <ul className="flex flex-wrap gap-2">
            {children.map((child) => (
              <li key={child.id}>
                <button type="button" className="realm-details-link inline-flex items-center gap-1 text-sm" onClick={() => props.onSelect(child.id)}>
                  <Icon name={worldIcon(child.payload.type)} />
                  {child.payload.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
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
      {props.isDm && (
        <div className="flex flex-wrap gap-2 border-t border-line-subtle pt-4">
          <Button size="sm" variant="secondary" icon="pencil" onClick={props.onEdit}>
            {t.edit}
          </Button>
          <Button size="sm" variant="ghost" icon="plus" onClick={props.onAddInside}>
            {t.newInside}
          </Button>
          <ConfirmButton size="sm" variant="danger" icon="trash" confirmLabel={t.deleteConfirm} onConfirm={props.onDelete}>
            {t.delete}
          </ConfirmButton>
          {children.length > 0 && <p className="w-full text-2xs text-fg-muted">{t.deleteHint}</p>}
        </div>
      )}
    </article>
  );
}

type NodeFormInput = { title: string; type: WorldType; parentId: string | null; summary: string; wikiId: string | null; visibility: 'party' | 'gm' };

function NodeForm(props: {
  editing: Editing;
  graph: WorldGraph;
  wiki: WikiSource[] | null;
  links: PersonLinkData | null;
  dictionary: Dictionary;
  lang: Locale;
  onCancel: () => void;
  /** `personLinks`: what `personLinksToSave` says; null leaves the stored links alone */
  onSave: (input: NodeFormInput, previous: WorldNode | null, personLinks: PersonLinkValue | null) => Promise<void>;
}) {
  const { dictionary, graph } = props;
  const t = dictionary.world.page;
  const labels = dictionary.world;
  const previous = props.editing.mode === 'edit' ? props.editing.node : null;
  const [title, setTitle] = useState(previous?.payload.title ?? '');
  const [type, setType] = useState<WorldType>(previous?.payload.type ?? 'city');
  const [parentId, setParentId] = useState<string | null>(previous ? previous.payload.parentId : props.editing.mode === 'new' ? props.editing.parentId : null);
  const [summary, setSummary] = useState(previous?.payload.summary ?? '');
  const [wikiId, setWikiId] = useState<string>(previous?.payload.wikiId ?? '');
  const [visibility, setVisibility] = useState<'party' | 'gm'>(previous && previous.visibility !== 'party' ? 'gm' : 'party');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The links may load after the form opened: until someone picks, the form follows what is stored
  const storedLinks = props.links ? ((previous && props.links.secrets.get(previous.id)?.payload) ?? null) : undefined;
  const [editedLinks, setEditedLinks] = useState<PersonLinkValue | null>(null);

  const wikiOptions = useMemo(() => {
    const collator = new Intl.Collator(props.lang, { sensitivity: 'base', numeric: true });
    const options = (props.wiki ?? [])
      .filter((item) => item.id === wikiId || !graph.byWikiId.has(item.id) || graph.byWikiId.get(item.id)?.id === previous?.id)
      .sort((a, b) => collator.compare(a.payload.title, b.payload.title))
      .map((item) => ({ value: item.id, label: item.payload.title }));
    // A linked article the reader can't open (or without the codex) keeps its value
    if (wikiId && !options.some((option) => option.value === wikiId)) options.unshift({ value: wikiId, label: t.wikiHidden });
    return [{ value: '', label: t.wikiNone }, ...options];
  }, [props.wiki, props.lang, graph, wikiId, previous?.id, t.wikiHidden, t.wikiNone]);

  const submit = async () => {
    if (!title.trim()) return setError(labels.titleRequired);
    if (previous && parentId && (parentId === previous.id || descendantIds(graph, previous.id).has(parentId))) return setError(t.parentLoop);
    setBusy(true);
    setError(null);
    try {
      await props.onSave({ title, type, parentId, summary, wikiId: wikiId || null, visibility }, previous, personLinksToSave(storedLinks, editedLinks, isPersonType(type)));
    } catch (err) {
      console.error('[world] Saving a node failed:', err);
      setError(err instanceof ContentRequestError && err.status === 403 ? labels.forbidden : t.saveFailed);
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2 className="font-serif text-xl font-bold text-heading">{previous ? t.editTitle : t.newTitle}</h2>
      {error && <Alert tone="danger">{error}</Alert>}
      <TextField label={labels.title} value={title} onChange={setTitle} maxLength={WORLD_LIMITS.title} required />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={labels.type} value={type} options={WORLD_TYPES.map((value) => ({ value, label: dictionary.codex.types[value] }))} onChange={setType} />
        <SelectField
          label={labels.visibility}
          value={visibility}
          options={[
            { value: 'party', label: labels.visibilityParty },
            { value: 'gm', label: labels.visibilityGm },
          ]}
          onChange={setVisibility}
        />
      </div>
      <WorldPicker label={labels.parent} graph={graph} value={parentId} onChange={setParentId} kind="any" labels={{ ...labels, none: t.topLevel }} types={dictionary.codex.types} />
      <TextField label={t.summary} value={summary} onChange={setSummary} rows={4} maxLength={WORLD_LIMITS.summary} showCounter />
      {(props.wiki || wikiId) && <SelectField label={t.wiki} value={wikiId} options={wikiOptions} onChange={setWikiId} hint={t.wikiHint} />}
      {props.links && isPersonType(type) && <PersonLinkFields labels={dictionary.world.combat} data={props.links} value={editedLinks ?? storedLinks ?? NO_PERSON_LINKS} onChange={setEditedLinks} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={busy}>
          {t.save}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel} disabled={busy}>
          {labels.cancel}
        </Button>
      </div>
    </form>
  );
}

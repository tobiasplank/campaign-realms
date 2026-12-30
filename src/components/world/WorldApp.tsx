/**
 * World register page (phase W0): every member browses the places,
 * organizations and persons they may see; DM roles create, edit, link to
 * codex articles and take the codex geography over once. Everything is
 * decrypted in the browser.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import TextField from '../base/TextField';
import IdentityGate from '../identity/IdentityGate';
import WhereaboutsEditor from './WhereaboutsEditor';
import type { MentionSource } from './WorldEntry';
import WorldFolders, { useFolders, WorldResults } from './WorldFolders';
import WorldPicker from './WorldPicker';
import { useWorldGraph } from './useWorldGraph';
import type { Articles } from './WorldPicture';
import { PersonLinkFields, usePersonLinks, type PersonLinkData } from './PersonLinks';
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
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import { whenIdle } from '../../lib/ui/whenIdle';
import { showToast } from '../../lib/ui/toast';
import { loadWiki } from '../../lib/wiki/store';
import { loadQuests, questBoard, type OpenQuest } from '../../lib/quests';
import { loadShops, shopsAt, type OpenShop } from '../../lib/shops';
import { loadPartyJournal } from '../../lib/journal/store';
import { mentionsOf } from '../../lib/mentions';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { WikiPayload } from '../../lib/wiki/entry';
import { deleteWorldNode, descendantIds, importWorldNodes, planWikiImport, saveWorldNode, saveWorldSecret, searchWorld, worldTree, type WorldGraph, type WorldKind, type WorldNode, type WikiSource } from '../../lib/world';
import { WORLD_LIMITS, WORLD_PERSON_TYPES, WORLD_TYPES, type WorldType } from '../../lib/world/node';
import { NO_PERSON_LINKS, personLinksToSave, type PersonLinkValue } from '../../lib/world/secret';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import '../../styles/world.css';
import { tellArea } from '../../lib/ui/campaignEvents';

// Loaded when they are shown (fix plan S8)
const WorldEntry = later(() => import('./WorldEntry'), { spinner: true });
const WorldTree = later(() => import('./WorldTree'), { spinner: true, className: 'min-h-64' });
const WorldFound = later(() => import('./WorldFound'), { ahead: true });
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

/** The family tree or the folders; the choice stays on this device */
type WorldView = 'tree' | 'folders';
const VIEW_KEY = 'realm.world.view';

function firstView(): WorldView {
  try {
    const stored = window.localStorage.getItem(VIEW_KEY);
    if (stored === 'tree' || stored === 'folders') return stored;
  } catch {
    // Storage unavailable: the default
  }
  // Phones start with what is quickest to look something up
  return window.matchMedia('(min-width: 40rem)').matches ? 'tree' : 'folders';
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
  const { keys, failed } = useCampaignKeys(props.campaignId, identity);
  const [picked, setPicked] = useState<WorldView>(firstView);
  const [filter, setKind] = useState<WorldKind>('any');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  /** Found in the family tree by the search */
  const [foundId, setFound] = useState<string | null>(null);
  /** An entry or form opened from the family tree: back leads there again */
  const [fromTree, setFromTree] = useState(false);
  /** The entry opened last, where the family tree starts */
  const [last, setLast] = useState<string | null>(null);
  // Entries and forms stand beside the folders
  const view: WorldView = selected || editing ? 'folders' : picked;
  const kind: WorldKind = view === 'tree' ? 'any' : filter;
  const [wiki, setWiki] = useState<(WikiSource & { payload: WikiPayload })[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [tab, setTab] = useState<'register' | 'calendar' | 'whereabouts'>(() => {
    const asked = new URLSearchParams(window.location.search).get('view');
    return asked === 'calendar' || (props.isDm && asked === 'whereabouts') ? asked : 'register';
  });
  // The calendar is an entry of the menu of its own
  useEffect(() => tellArea(tab === 'calendar' ? 'calendar' : 'world'), [tab]);
  const world = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const graph = world.graph;
  /** Someone else may delete or hide it meanwhile */
  const found = foundId && graph?.byId.has(foundId) ? foundId : null;
  const links = usePersonLinks(props.campaignId, keys, identity, props.lang, props.isDm);

  // Entries show the picture of their article; DM roles link the two and take the codex over
  useEffect(() => {
    if (!props.codexHref || !keys) return;
    let active = true;
    // Players need the articles only, for their pictures and first lines; DM roles also take links from the passages over
    loadWiki(props.campaignId, keys, identity, props.isDm ? undefined : ['wiki'])
      .then((load) => active && setWiki(load.items.map((item) => ({ id: item.id, visibility: item.visibility, payload: item.payload }))))
      .catch((err) => console.error('[world] Loading the codex failed:', err));
    return () => {
      active = false;
    };
  }, [props.codexHref, props.campaignId, keys, identity, props.isDm]);
  const articles: Articles = useMemo(() => new Map((wiki ?? []).map((item) => [item.id, item.payload])), [wiki]);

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
  const importPlan = useMemo(() => (props.isDm && graph && wiki ? planWikiImport(props.campaignId, wiki, graph) : []), [props.isDm, graph, wiki, props.campaignId]);
  const node = selected && graph ? graph.byId.get(selected) ?? null : null;
  const folders = useFolders(tree, graph, kind, selected ?? found);

  const choose = (id: string | null) => {
    if (id) setLast(id);
    setSelected(id);
    setEditing(null);
  };
  const back = () => {
    choose(null);
    if (fromTree) setPicked('tree');
    setFromTree(false);
  };

  // What was found or open is gone: the search starts anew, and the reader goes back to where the entry was opened
  const foundGone = !!foundId && !!graph && !found;
  useEffect(() => {
    if (!foundGone) return;
    setFound(null);
    setQuery('');
  }, [foundGone]);
  const openGone = !!selected && !!graph && !node && !editing;
  useEffect(() => {
    if (openGone) back();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the entry goes; `back` is new with every render
  }, [openGone]);

  // On its way before the first entry is chosen: the page scrolls to one that is there
  const anyEntry = !!graph && graph.nodes.length > 0;
  useEffect(() => (anyEntry ? whenIdle(WorldEntry.preload) : undefined), [anyEntry]);

  // Whoever chose an entry sees its top; on narrow screens it takes the place of the list and gives it back
  const list = useRef<HTMLElement>(null);
  const entry = useRef<HTMLElement>(null);
  const cameFrom = useRef<string | null>(null);
  const nodeId = node?.id ?? null;
  useEffect(() => {
    const before = cameFrom.current;
    cameFrom.current = nodeId;
    if (before === nodeId) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-entry="${nodeId ?? before}"]`);
    if (!nodeId) {
      // `preventScroll`: the row goes to the middle, not to the edge under the bar
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'center' });
      return;
    }
    if (list.current && list.current.offsetParent === null) {
      entry.current?.scrollIntoView({ block: 'start' });
      entry.current?.querySelector<HTMLElement>('.realm-world-back')?.focus({ preventScroll: true });
      return;
    }
    const scroller = row?.closest('.realm-world-scroll');
    if (row && scroller) {
      const [at, box] = [row.getBoundingClientRect(), scroller.getBoundingClientRect()];
      if (at.top < box.top || at.bottom > box.bottom) scroller.scrollBy({ top: at.top - box.top - box.height / 2, behavior: scrollBehavior() });
    }
    if (entry.current && entry.current.getBoundingClientRect().top < 0) entry.current.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  }, [nodeId]);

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

  const openFromTree = (id: string) => {
    setQuery('');
    setFound(null);
    setPicked('folders');
    setFromTree(true);
    choose(id);
  };
  const pickView = (next: WorldView) => {
    setPicked(next);
    setQuery('');
    setFound(null);
    setFromTree(false);
    if (next === 'tree') choose(null);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Storage unavailable: the choice lasts for this page only
    }
  };
  const entries = { articles, selected, dictionary, onSelect: choose };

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
        <KeyEmpty
          rows={['world']}
          size="stage"
          art="empty-world"
          title={props.isDm ? t.emptyPage.title : t.emptyPage.playerTitle}
          action={(first) =>
            props.isDm && (
              <>
                <Button variant="primary" icon="plus" onClick={() => setEditing({ mode: 'new', parentId: null })} disabled={!keys}>
                  {first ? t.emptyPage.action : t.newEntry}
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
        </KeyEmpty>
      )}
      {!emptyWorld && (
      <>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          options={[
            { value: 'tree', label: t.viewTree, icon: 'network' },
            { value: 'folders', label: t.viewFolders, icon: 'list-tree' },
          ]}
          value={view}
          onChange={pickView}
          label={t.viewLabel}
        />
        {view === 'tree' && graph && (
          <div className="relative min-w-0 max-sm:order-last basis-full sm:max-w-md sm:flex-1">
            <SearchField
              label={dictionary.world.search}
              value={found ? (graph.byId.get(found)?.payload.title ?? '') : query}
              onChange={(value) => {
                setFound(null);
                setQuery(value);
              }}
              placeholder={dictionary.world.search}
              clearLabel={dictionary.world.clearSearch}
              hideLabel
            />
            {query.trim() && !found && <WorldFound {...entries} results={results} graph={graph} onSelect={setFound} empty={dictionary.world.empty} />}
            <p role="status" className="sr-only">
              {found ? formatMessage(t.tree.found, { name: graph.byId.get(found)?.payload.title ?? '' }) : ''}
            </p>
          </div>
        )}
        {props.isDm && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {importPlan.length > 0 && (
              <Button variant="secondary" icon="link" busy={importing} onClick={() => void runImport()} title={t.importHint}>
                {formatMessage(t.importCodex, { count: importPlan.length })}
              </Button>
            )}
            <Button variant="primary" icon="plus" onClick={() => setEditing({ mode: 'new', parentId: null })} disabled={!keys}>
              <span className="max-sm:sr-only">{t.newEntry}</span>
            </Button>
          </div>
        )}
      </div>
      {view === 'tree' && !graph && <p className="text-xs text-fg-muted">{dictionary.world.loading}</p>}
      {view === 'tree' && graph && <WorldTree tree={tree} graph={graph} folders={folders} articles={articles} dictionary={dictionary} found={found} last={last} onOpen={openFromTree} />}
      {view === 'folders' && (
      <div className="realm-world-split grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]" data-entry-open={node !== null || editing !== null}>
        <section ref={list} className="realm-world-list scroll-mt-24 space-y-3 rounded-xl border border-line realm-surface p-4" aria-label={t.listLabel}>
          <SegmentedControl options={filters} value={kind} onChange={setKind} label={t.filterLabel} />
          <SearchField label={dictionary.world.search} value={query} onChange={setQuery} placeholder={dictionary.world.search} clearLabel={dictionary.world.clearSearch} hideLabel />
          {!graph ? (
            <p className="text-xs text-fg-muted">{dictionary.world.loading}</p>
          ) : (
            <div className="realm-world-scroll">{query.trim() ? <WorldResults {...entries} results={results} graph={graph} /> : <WorldFolders {...entries} tree={tree} folders={folders} />}</div>
          )}
          {graph && graph.nodes.length > 0 && (query.trim() ? results.length === 0 : tree.length === 0) && <p className="text-xs text-fg-muted">{dictionary.world.empty}</p>}
        </section>
        <section ref={entry} className="realm-world-entry scroll-mt-24 rounded-xl border border-line realm-surface p-5">
          {!editing && node && (
            <Button variant="ghost" size="sm" icon="arrow-left" className="realm-world-back" onClick={back}>
              {t.back}
            </Button>
          )}
          {editing && keys && graph ? (
            <NodeForm
              key={editing.mode === 'edit' ? editing.node.id : `new-${editing.parentId ?? ''}`}
              editing={editing}
              graph={graph}
              lang={props.lang}
              wiki={props.isDm ? wiki : null}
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
                choose(id);
                if (offMaps) showToast(t.saved, 'success');
                else showToast(formatMessage(t.stillOnMaps, { name: input.title }), 'warning');
              }}
            />
          ) : node && graph ? (
            <WorldEntry
              key={node.id}
              node={node}
              articles={articles}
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
              onSelect={choose}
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
                  // Without one the reader goes back once the entry is gone
                  if (node.payload.parentId) choose(node.payload.parentId);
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
      )}
      </>
      )}
      </section>
    </div>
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

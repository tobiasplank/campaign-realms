/**
 * World register page (phase W0): every member browses the places,
 * organizations and persons they may see; DM roles create, edit, link to
 * codex articles and take the codex geography over once. Everything is
 * decrypted in the browser.
 */
import { useBackStep } from '../base/useBackStep';
import { useUnsaved } from '../base/useUnsaved';
import { useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import ModuleNew from '../base/ModuleNew';
import { LoadingNote } from '../base/Placeholder';
import Button from '../base/Button';
import OtherHits from '../base/OtherHits';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import IdentityGate from '../identity/IdentityGate';
import type { MentionSource } from './WorldEntry';
import WorldAside from './WorldAside';
import WorldFolders, { useFolders, WorldResults } from './WorldFolders';
import { useWide } from '../../lib/ui/useWide';
import { useWorldGraph } from './useWorldGraph';
import type { Editing } from './NodeForm';
import type { Articles } from './WorldPicture';
import { usePersonLinks } from './PersonLinks';
import { getTranslations, type Locale } from '../../i18n';
import '../../styles/campaign.css';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
import '../../i18n/parts/journal';
import '../../i18n/parts/quests';
import '../../i18n/parts/shops';
import '../../i18n/parts/base';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { formatMessage } from '../../lib/ui/format';
import { otherHits } from '../../lib/ui/otherHits';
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
import { deleteWorldNode, descendantIds, importWorldNodes, planWikiImport, saveWorldNode, saveWorldSecret, searchWorld, worldTree, type WorldKind, type WikiSource } from '../../lib/world';
import { NO_PERSON_LINKS } from '../../lib/world/secret';
import { treeRoots } from '../../lib/world/treeLayout';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import '../../styles/world.css';

// Loaded when they are shown (fix plan S8)
const WhereaboutsEditor = later(() => import('./WhereaboutsEditor'), { spinner: true });
const WorldEntry = later(() => import('./WorldEntry'), { spinner: true });
const NodeForm = later(() => import('./NodeForm'), { spinner: true, failed: (props) => props.onCancel() });
const WorldTree = later(() => import('./WorldTree'), { spinner: true, className: 'min-h-64' });
const ShownMapWatch = later(() => import('../presentation/ShownMapWatch'), { start: 'idle' });
const WorldFound = later(() => import('./WorldFound'), { ahead: true });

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
  /** Maps can be presented: the DM hears when a hidden place still stands on one */
  presentsMaps?: boolean;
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

export default function WorldApp(props: WorldAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => (
        <>
          <World {...props} identity={identity} dictionary={dictionary} />
          {props.isDm && props.presentsMaps && <ShownMapWatch lang={props.lang} campaignId={props.campaignId} identity={identity} />}
        </>
      )}
    </IdentityGate>
  );
}

function World(props: WorldAppProps & { identity: Identity; dictionary: Dictionary }) {
  const { dictionary, identity } = props;
  const t = dictionary.world.page;
  const wide = useWide();
  const { keys, failed } = useCampaignKeys(props.campaignId, identity);
  const [picked, setPicked] = useState<WorldView>(firstView);
  const [kind, setKind] = useState<WorldKind>('any');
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
  const [wiki, setWiki] = useState<(WikiSource & { payload: WikiPayload })[] | null>(null);
  const [importing, setImporting] = useState(false);
  /** DM roles set where parties and characters are (plan 20261220_plan_session_and_sheet_polish.md, phase 6) */
  const [placing, setPlacing] = useState(() => props.isDm && new URLSearchParams(window.location.search).get('view') === 'whereabouts');
  /** Where the family tree puts its zoom: in the row of the filters */
  const [tools, setTools] = useState<HTMLElement | null>(null);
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
  const loose = useMemo(() => treeRoots(tree).loose.map((item) => item.node), [tree]);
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

  // The back button leads from an entry, a form or the whereabouts to where they were opened, not out of the world
  const inside = selected !== null || editing !== null || placing;
  const unsaved = useUnsaved(editing, () => setEditing(null), dictionary.ui.close);
  useBackStep(inside, () => {
    // A form over an entry closes first
    if (editing !== null) return unsaved.leave() || selected !== null || placing;
    setPlacing(false);
    back();
    return false;
  });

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
      entry.current?.querySelector<HTMLElement>('.realm-split__back')?.focus({ preventScroll: true });
      return;
    }
    const scroller = row?.closest('.realm-split__scroll');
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

  const elsewhere = graph && otherHits(query, filters, kind, (wanted) => searchWorld(graph, query, wanted));
  const others = elsewhere && (
    <OtherHits
      dictionary={dictionary}
      query={query}
      chosen={filters.find(({ value }) => value === kind)?.label ?? ''}
      hits={elsewhere}
      onShow={() => setKind(elsewhere.value)}
      onReset={() => {
        setQuery('');
        setKind('any');
      }}
    />
  );

  const newButton = (label: string) => (
    <Button variant="primary" className="w-full" onClick={() => setEditing({ mode: 'new', parentId: null })} disabled={!keys}>
      {label}
    </Button>
  );
  const newEntry = newButton(t.newEntry);
  const search = (
    <SearchField
      label={dictionary.world.search}
      value={found ? (graph?.byId.get(found)?.payload.title ?? '') : query}
      onChange={(value) => {
        setFound(null);
        setQuery(value);
      }}
      placeholder={dictionary.world.searchShort}
      clearLabel={dictionary.world.clearSearch}
      hideLabel
    />
  );
  const views: { value: WorldView; label: string }[] = [
    { value: 'tree', label: t.viewTree },
    { value: 'folders', label: t.viewFolders },
  ];
  const viewSwitch = (
    <SegmentedControl
      options={wide ? views : views.toReversed()}
      value={view}
      onChange={pickView}
      label={t.viewLabel}
    />
  );
  const filterRow = <SegmentedControl options={filters} value={kind} onChange={setKind} label={t.filterLabel} className="realm-segmented--filter" />;
  const whereabouts = props.isDm && (
    <Button variant="ghost" size="sm" icon="map-pin" onClick={() => setPlacing(true)} disabled={!keys}>
      {dictionary.world.whereabouts.tab}
    </Button>
  );
  const takeOver = importPlan.length > 0 ? { count: importPlan.length, busy: importing, run: () => void runImport() } : null;
  const aside = <WorldAside loose={loose} articles={articles} dictionary={dictionary} selected={view === 'tree' ? (found ?? last) : selected} isDm={props.isDm} takeOver={takeOver} onSelect={view === 'tree' ? openFromTree : choose} />;

  if (placing && keys)
    return (
      <div className="realm-world space-y-6" data-own-head>
        <header className="realm-on-picture space-y-2">
          <Button variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={() => setPlacing(false)}>
            {t.back}
          </Button>
          <h1 className="realm-module-header__title">{dictionary.world.whereabouts.tab}</h1>
          <p>{dictionary.world.whereabouts.intro}</p>
        </header>
        <WhereaboutsEditor campaignId={props.campaignId} lang={props.lang} dictionary={dictionary} keys={keys} identity={identity} graph={graph} reloadGraph={world.reload} />
      </div>
    );
  if (emptyWorld)
    return (
      <KeyEmpty
        rows={['world']}
        size="stage"
        art="empty-world"
        title={props.isDm ? t.emptyPage.title : t.emptyPage.playerTitle}
        action={(first) =>
          props.isDm && (
            <>
              {newButton(first ? t.emptyPage.action : t.newEntry)}
              {takeOver && (
                <Button variant="ghost" busy={importing} onClick={takeOver.run} title={t.importHint}>
                  {formatMessage(t.importCodex, { count: takeOver.count })}
                </Button>
              )}
            </>
          )
        }
      >
        {props.isDm ? t.emptyPage.text : t.emptyPage.playerText}
      </KeyEmpty>
    );
  if (view === 'tree')
    return (
      <div className="realm-world space-y-4" data-view="tree">
        <div className="realm-module-top">
          <div className="realm-module-search">
            {search}
            {query.trim() && !found && graph && <WorldFound {...entries} results={results} graph={graph} onSelect={setFound} empty={t.nothingFound} others={others} />}
            <p role="status" className="sr-only">
              {found ? formatMessage(t.tree.found, { name: graph?.byId.get(found)?.payload.title ?? '' }) : ''}
            </p>
          </div>
          {props.isDm && <div className="max-lg:hidden">{newEntry}</div>}
        </div>
        <div className="realm-world-bar">
          {viewSwitch}
          {filterRow}
          <div className="realm-world-tools" ref={setTools}>
            {whereabouts}
          </div>
        </div>
        {!graph ? (
          <LoadingNote>{dictionary.world.loading}</LoadingNote>
        ) : (
          <WorldTree tree={tree} graph={graph} folders={folders} articles={articles} dictionary={dictionary} found={found} last={last} onOpen={openFromTree} tools={tools} aside={aside} beside={loose.length > 0 || takeOver !== null} />
        )}
        {graph && tree.length === 0 && <p className="text-fg-secondary">{t.noneOfKind}</p>}
        {props.isDm && <ModuleNew>{newEntry}</ModuleNew>}
      </div>
    );
  const entryOpen = node !== null || editing !== null;
  return (
      <div className="realm-world realm-split" data-view="folders" data-entry-open={entryOpen} data-own-head={entryOpen || undefined}>
        <section ref={list} className="realm-split__list space-y-4" aria-label={t.listLabel}>
          {wide && viewSwitch}
          {search}
          {!wide && viewSwitch}
          {(query.trim() || kind !== 'any') && filterRow}
          {!graph ? (
            <LoadingNote>{dictionary.world.loading}</LoadingNote>
          ) : (
            <div className="realm-split__scroll grid gap-8">
              {query.trim() ? <WorldResults {...entries} results={results} graph={graph} /> : <WorldFolders {...entries} tree={tree} folders={folders} />}
              {query.trim() ? (others ?? (results.length === 0 && <p className="text-fg-secondary">{t.nothingFound}</p>)) : tree.length === 0 && <p className="text-fg-secondary">{t.noneOfKind}</p>}
              {!query.trim() && aside}
              {props.isDm && (
                <div className="flex flex-wrap gap-x-4">
                  {whereabouts}
                  {entryOpen && (
                    <Button variant="ghost" icon="plus" onClick={() => setEditing({ mode: 'new', parentId: null })} disabled={!keys}>
                      {t.newEntry}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {props.isDm && !entryOpen && <ModuleNew>{newEntry}</ModuleNew>}
        </section>
        <section ref={entry} className="realm-split__entry">
          {!editing && node && (
            <Button variant="ghost" size="sm" icon="arrow-left" className="realm-split__back -ml-2 mb-2" onClick={back}>
              {t.back}
            </Button>
          )}
          {editing && keys && graph ? (
            <div {...unsaved.watch}>
              <NodeForm
                key={editing.mode === 'edit' ? editing.node.id : `new-${editing.parentId ?? ''}`}
                editing={editing}
                graph={graph}
                lang={props.lang}
                wiki={props.isDm ? wiki : null}
                links={links}
                dictionary={dictionary}
                onCancel={unsaved.leave}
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
              {unsaved.question}
            </div>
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
            <div className="realm-on-picture space-y-4">
              <h1 className="realm-module-header__title">{t.title}</h1>
              <p>{t.nothingSelected}</p>
              {props.isDm && <div className="w-fit">{newEntry}</div>}
            </div>
          )}
        </section>
      </div>
  );
}

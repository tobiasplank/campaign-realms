/**
 * The codex (wiki plan, phases P3 and P4): the campaign's encrypted wiki.
 * Entries are campaign content of kind 'wiki', their secret passages rows of
 * kind 'wiki_fragment'; both are decrypted in the browser, and the views
 * (list, geography, organization, relations) are built from what the reader
 * can open. List and open entry stand side by side, on narrow screens one
 * after the other. Routing stays inside the island: ?entry=<code>,
 * ?edit=<code|new> and ?view=<view>.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ModuleNew from '../base/ModuleNew';
import { LoadingNote } from '../base/Placeholder';
import OtherHits from '../base/OtherHits';
import SearchField from '../base/SearchField';
import { useBackStep } from '../base/useBackStep';
import { useSplit } from '../base/useSplit';
import { useUnsaved } from '../base/useUnsaved';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { characterNames } from '../../lib/campaign/characterCards';
import { loadParties } from '../../lib/campaign/parties';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { localize } from '../../lib/srd/content';
import { audienceLabel, DM_ONLY } from '../../lib/wiki/audience';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { isObject } from '../../lib/validate';
import { unfilteredHits } from '../../lib/ui/otherHits';
import { filterCount, NO_FILTER, passesFilter, shownTo, type WikiFilter } from '../../lib/wiki/filter';
import { buildWikiGraph, searchWiki, type WikiItem } from '../../lib/wiki/graph';
import { articleRows, deleteWikiEntry, fetchWikiRecipients, loadWiki, saveWikiEntry, type OpenWikiItem } from '../../lib/wiki/store';
import type { EntryActions } from './EntryMenu';
import { showToast } from '../../lib/ui/toast';
import type { AudienceOptions } from './AudiencePicker';
import WikiComments from './WikiComments';
import { commentsOf, type OpenWikiComment } from '../../lib/wiki/comments';
import { editorsOf, fetchWikiEditors, type WikiEditors } from '../../lib/wiki/editors';
import { fetchUnlockRecipients, type UnlockRecipientsResponse } from '../../lib/campaignContent/unlocks';
import { characterReach, knowledgeOf } from '../../lib/wiki/knowledge';
import { fetchWikiReads, markWikiRead, newWikiEntries } from '../../lib/wiki/reads';
import CodexEntry from './CodexEntry';
import CodexHome, { FilterButton } from './CodexHome';
import { useRegister } from './useRegister';
import { saveProblem } from '../world/saveProblem';
import { useTogether } from '../world/useTogether';
import { codeFile } from '../../lib/ui/codeFile';
import { collected, hintsOf, type WorldHint } from '../../lib/world/hints';
import { ALL_KNOWN, parseRoute, routeQuery, type CodexRoute, type CodexView, type SecretView } from './shared';
import FormerNote from '../campaign/former/FormerNote';
import '../../styles/campaign.css';

// Loaded when they are shown (fix plan S8)
const CodexEditor = later(() => import('./CodexEditor'), { spinner: true });
const CodexTextEdit = later(() => import('./CodexTextEdit'), { spinner: true });
const CodexFilter = later(() => import('./CodexFilter'));
const HintRows = later(() => import('../world/HintRows'));
const PairDelete = later(() => import('../world/PairDelete'), { failed: (props) => props.onClose() });

interface CodexAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  /** Characters of the campaign: names for audiences (DM roles), the own ones for the knowledge view (players) */
  records: CampaignCharacterRecord[];
}

/** Steps of the browser's history since the list, so "Back" returns to it however far the reader went */
const STEPS = 'realmCodexSteps';
const stepsSinceList = (): number | null => {
  const state: unknown = window.history.state;
  const steps = isObject(state) ? state[STEPS] : null;
  return typeof steps === 'number' ? steps : null;
};

const LIVE_TABLES = ['campaign_content', 'wiki_editors', 'campaign_party_members'] as const;

function Codex({ identity, dictionary, ...props }: CodexAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.codex;
  const ownRecords = useMemo(() => props.records.filter((record) => record.owner.id === props.userId), [props.records, props.userId]);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [items, setItems] = useState<OpenWikiItem[] | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [fragmentIds, setFragmentIds] = useState<Set<string>>(new Set());
  const [comments, setComments] = useState<OpenWikiComment[]>([]);
  const [editors, setEditors] = useState<WikiEditors>({ editors: [], editable: [] });
  /** Parties the reader may address a comment to */
  const [commentParties, setCommentParties] = useState<string[]>([]);
  /** Party memberships of the player's parties (knowledge view) */
  const [memberships, setMemberships] = useState<UnlockRecipientsResponse['memberships']>([]);
  const [reads, setReads] = useState<Map<string, string>>(new Map());
  const [knowledge, setKnowledge] = useState<string>(() => window.localStorage.getItem(`codex-knowledge:${props.campaignId}`) ?? ALL_KNOWN);
  const [audiences, setAudiences] = useState<AudienceOptions>({ parties: [], characters: [] });
  const [failed, setFailed] = useState(false);
  const [route, setRoute] = useState<CodexRoute>(() => parseRoute(window.location.search));
  const [query, setQuery] = useState('');
  // The dashboard links here with ?new=1
  const [filter, setFilter] = useState<WikiFilter>(() => ({ ...NO_FILTER, onlyNew: new URLSearchParams(window.location.search).has('new') }));
  const [filterOpen, setFilterOpen] = useState(false);
  const wide = useSplit();
  /** The view the list stands in, also while an entry or the editor is open */
  const lastView = useRef<CodexView>('list');
  if (route.page !== 'edit') lastView.current = route.view ?? 'list';
  const view = lastView.current;
  /** The entry in the open editor: it stays with what was typed when someone deletes the entry meanwhile */
  const editing = useRef<OpenWikiItem | null>(null);

  const reload = useCallback(async () => {
    try {
      const campaignKeys = await ensureCampaignKeys(props.campaignId, identity);
      const [result, rights, readState] = await Promise.all([
        loadWiki(props.campaignId, campaignKeys, identity),
        fetchWikiEditors(props.campaignId).catch(() => null),
        fetchWikiReads(props.campaignId).catch(() => null),
      ]);
      setKeys(campaignKeys);
      if (readState) setReads(readState);
      setComments(result.comments);
      if (rights) setEditors(rights);
      setItems(result.items);
      setUnreadable(result.unreadable);
      setFragmentIds(result.fragmentIds);
      setFailed(false);
    } catch (err) {
      console.error('[codex] Loading the codex failed:', err);
      setFailed(true);
    }
  }, [props.campaignId, identity]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void reload());

  // Names of parties for everyone (comments); DM roles also choose audiences of characters
  useEffect(() => {
    if (!keys) return;
    let active = true;
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, props.lang);
    void Promise.all([
      loadParties(props.campaignId, keys, identity, (text) => localize(text, props.lang, ['en'])).catch(() => []),
      characterNames(props.campaignId, props.isDm ? props.records : ownRecords, identity).catch(() => new Map<string, string>()),
      props.isDm ? Promise.resolve(null) : fetchUnlockRecipients(props.campaignId).catch(() => null),
    ]).then(([parties, characters, own]) => {
      if (!active) return;
      setAudiences({
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, props.lang, ['en']) })).sort(byName),
        characters: [...characters].map(([id, name]) => ({ id, name })).sort(byName),
      });
      setCommentParties(props.isDm ? parties.map((party) => party.id) : [...new Set((own?.memberships ?? []).map((row) => row.partyId))]);
      setMemberships(own?.memberships ?? []);
    });
    return () => {
      active = false;
    };
  }, [props.isDm, props.campaignId, props.records, ownRecords, props.lang, keys, identity, items]);

  // The player's own characters; with two or more the wiki can show what one of them knows
  const ownCharacters = useMemo(
    () => (props.isDm ? [] : ownRecords.map((record) => ({ id: record.id, name: audiences.characters.find((character) => character.id === record.id)?.name ?? '' })).filter((character) => character.name)),
    [props.isDm, ownRecords, audiences],
  );
  const knownAs = ownCharacters.length >= 2 && ownCharacters.some((character) => character.id === knowledge) ? knowledge : ALL_KNOWN;
  const chooseKnowledge = (value: string) => {
    setKnowledge(value);
    window.localStorage.setItem(`codex-knowledge:${props.campaignId}`, value);
  };
  const world = useRegister(props.campaignId, keys, identity, props.lang);
  const { reload: reloadWorld, connect } = world;
  const refresh = useCallback(async () => {
    await Promise.all([reload(), reloadWorld()]);
  }, [reload, reloadWorld]);
  const together = useTogether(props.campaignId, keys, identity, props.lang, props.isDm, refresh);
  const settle = async () => {
    await together.settle();
    await refresh();
  };
  const [deleting, setDeleting] = useState<WikiItem | null>(null);
  const knownItems = useMemo(() => (!items || knownAs === ALL_KNOWN ? items : knowledgeOf(items, characterReach(knownAs, memberships))), [items, knownAs, memberships]);

  // Where an article belongs stands with its entry in the world
  const connected = useMemo(() => connect<WikiItem>(knownItems ?? []), [connect, knownItems]);

  // New is per member: everything any of their characters sees counts
  const newIds = useMemo(() => newWikiEntries(items ?? [], comments, reads, props.userId), [items, comments, reads, props.userId]);

  // Opening an entry marks it read
  const openedId = route.page === 'entry' ? items?.find((item) => item.code === route.code)?.id : undefined;
  useEffect(() => {
    if (!openedId || (!newIds.has(openedId) && reads.has(openedId))) return;
    let active = true;
    void markWikiRead(props.campaignId, openedId)
      .then((readAt) => {
        if (active) setReads((current) => new Map(current).set(openedId, readAt));
      })
      .catch((err: unknown) => console.error('[codex] Marking the entry read failed:', err));
    return () => {
      active = false;
    };
  }, [openedId, newIds, reads, props.campaignId]);

  const secretView: SecretView = useMemo(() => {
    const names = { parties: new Map(audiences.parties.map((party) => [party.id, party.name])), characters: new Map(audiences.characters.map((character) => [character.id, character.name])) };
    const labelOf = (audience: string) => audienceLabel(audience, names, { dmOnly: t.audience.dmOnly, unknown: t.audience.unknown });
    return {
      options: audiences,
      labelOf,
      title: props.isDm ? (audience: string) => (audience === DM_ONLY ? t.audience.dmOnly : formatMessage(t.secrets.visibleTo, { names: labelOf(audience) })) : () => t.secrets.shared,
      veilLabel: t.secrets.veilLabel,
    };
  }, [audiences, props.isDm, t]);

  /** The open editor asks before the browser's back button closes it */
  const guard = useRef<(() => boolean) | null>(null);
  /** The step of the browser's history that is shown */
  const open = useRef<{ state: unknown; address: string }>({ state: null, address: '' });
  useEffect(() => {
    open.current = { state: window.history.state, address: window.location.href };
  }, [route]);
  useEffect(() => {
    const onPop = () => {
      // An editor with something typed stays until the reader has answered
      if (guard.current?.()) {
        window.history.pushState(open.current.state, '', open.current.address);
        return;
      }
      setRoute(parseRoute(window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  /** The entry a comment is begun on; leaving it asks first */
  const [commentOn, setCommentOn] = useState<{ id: string } | null>(null);
  const onDraft = useCallback((id: string | null) => setCommentOn(id === null ? null : { id }), []);
  const asked = useRef<(() => void) | null>(null);
  const askComment = useRef<((go: () => void) => boolean) | null>(null);
  const comment = useUnsaved(
    commentOn,
    () => {
      setCommentOn(null);
      askComment.current = null;
      guard.current = null;
      asked.current?.();
    },
    dictionary.ui.close,
  );
  const { leave: leaveComment, watch: { onInput: commentTyped } } = comment;
  useEffect(() => {
    if (!commentOn) return;
    commentTyped();
    const ask = (go: () => void) => {
      asked.current = go;
      return leaveComment();
    };
    askComment.current = ask;
    guard.current = () => ask(() => window.history.back());
    return () => {
      askComment.current = null;
      guard.current = null;
    };
    // The functions of the hook only reach its refs and states
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new pair with every render would do the same
  }, [commentOn]);

  const navigate = useCallback((next: CodexRoute, replace = false) => {
    if (askComment.current?.(() => navigate(next, replace))) return;
    const target: CodexRoute = next.page === 'entry' && !next.view ? { ...next, view: lastView.current } : next;
    const url = `${window.location.pathname}${routeQuery(target)}`;
    const before = stepsSinceList();
    const steps = target.page === 'home' ? 0 : before === null ? null : before + (replace ? 0 : 1);
    if (replace) window.history.replaceState({ [STEPS]: steps }, '', url);
    else window.history.pushState({ [STEPS]: steps }, '', url);
    setRoute(target);
    setFilterOpen(false);
    window.scrollTo({ top: 0 });
  }, []);
  // The list the page began with counts as the first step
  useEffect(() => {
    if (parseRoute(window.location.search).page === 'home' && stepsSinceList() === null) window.history.replaceState({ [STEPS]: 0 }, '');
  }, []);
  const leaveEditor = () => {
    if (stepsSinceList()) window.history.back();
    else navigate(route.page === 'edit' && route.code ? { page: 'entry', code: route.code } : { page: 'home', view: lastView.current }, true);
  };
  const toList = () => {
    if (askComment.current?.(toList)) return;
    const steps = stepsSinceList();
    if (steps) window.history.go(-steps);
    else navigate({ page: 'home', view }, true);
  };

  /** Links inside the codex are handled without a page load */
  const openHref = useCallback((href: string) => navigate(parseRoute(new URL(href, window.location.href).search)), [navigate]);

  const graph = useMemo(() => buildWikiGraph(connected.items, props.lang), [connected, props.lang]);
  const found = useMemo(() => searchWiki(graph, query).filter((item) => passesFilter(item, filter, newIds)), [graph, query, filter, newIds]);
  // What one character knows is a filter as well: without it everything the player reads counts
  const wholeGraph = useMemo(() => (knownItems === items ? graph : buildWikiGraph(items ?? [], props.lang)), [graph, knownItems, items, props.lang]);
  const leftOut = useMemo(() => unfilteredHits(query, found.length, searchWiki(wholeGraph, query).length), [wholeGraph, query, found]);

  // Narrow: an entry takes the place of the list and gives it back
  const list = useRef<HTMLElement>(null);
  const entryArea = useRef<HTMLElement>(null);
  const cameFrom = useRef<string | null>(null);
  const openCode = route.page === 'entry' ? route.code : null;
  const loaded = items !== null;
  useEffect(() => {
    if (!loaded) return;
    const before = cameFrom.current;
    cameFrom.current = openCode;
    if (before === openCode || wide) return;
    if (openCode) {
      entryArea.current?.scrollIntoView({ block: 'start' });
      entryArea.current?.querySelector<HTMLElement>('.realm-split__back')?.focus({ preventScroll: true });
    } else {
      const id = before && graph.byCode.get(before)?.id;
      const row = id ? list.current?.querySelector<HTMLElement>(`[data-row="${id}"] a`) : null;
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'center' });
    }
  }, [openCode, wide, loaded, graph]);
  const filtered = useRef(false);
  useEffect(() => {
    if (filtered.current && !filterOpen && !wide) list.current?.querySelector<HTMLElement>('[data-codex-filter]')?.focus({ preventScroll: true });
    filtered.current = filterOpen;
  }, [filterOpen, wide]);
  useBackStep(filterOpen && !wide, () => {
    setFilterOpen(false);
    return false;
  });

  if (failed && !items) return <Alert tone="danger">{t.failed}</Alert>;
  if (!items || !keys) return <LoadingNote>{t.loading}</LoadingNote>;

  const entryOf = (id: string) => (props.isDm ? world.graph?.byWikiId.get(id) : undefined);
  const remove = async (item: WikiItem, both: boolean) => {
    const stored = items.find((entry) => entry.id === item.id);
    if (!stored) return;
    const node = entryOf(item.id);
    let pairs: typeof import('../../lib/world/pairs') | null = null;
    try {
      // Before the article goes: without this file its entry would stay as it is
      if (node) pairs = await codeFile(() => import('../../lib/world/pairs'));
      // The entry stays because a DM said so: it lets go of the article before that is gone
      if (node && pairs && !both) await pairs.letGo(props.campaignId, node, keys, identity);
      await deleteWikiEntry(props.campaignId, stored, commentsOf(comments, stored.id));
      showToast(t.editor.deleted);
      if (route.page !== 'home') navigate({ page: 'home', view }, true);
    } catch (err) {
      console.error('[codex] Deleting the entry failed:', err);
      showToast(saveProblem(err, dictionary, t.entry.deleteFailed), 'danger');
      return;
    }
    if (node && pairs && both)
      try {
        await pairs.deleteEntryAlone(props.campaignId, node, keys, identity);
      } catch (err) {
        console.error('[codex] Deleting the entry of a deleted article failed:', err);
        showToast(t.entry.worldLeft, 'warning');
      }
    await (node ? settle() : reload());
  };
  const entryActions: EntryActions = {
    paired: (item) => entryOf(item.id) !== undefined,
    canEdit: (item) => props.isDm || editors.editable.includes(item.id),
    onDelete: props.isDm ? async (item) => (entryOf(item.id) ? setDeleting(item) : remove(item, false)) : undefined,
  };
  const common = { t, lang: props.lang, graph, view, isDm: props.isDm, navigate, openHref, secretView };
  if (route.page !== 'edit') editing.current = null;
  const partyNames = new Map(audiences.parties.map((party) => [party.id, party.name]));
  const notice = unreadable > 0 && (
    <Alert tone="warning" className="mb-6">
      {unreadable === 1 ? t.unreadableOne : formatMessage(t.unreadable, { count: unreadable })}
    </Alert>
  );
  if (route.page === 'edit') {
    const stored = route.code ? items.find((item) => item.code === route.code) : undefined;
    const open = editing.current?.code === route.code ? editing.current : null;
    const current = stored ?? open;
    if (current && (props.isDm || open || editors.editable.includes(current.id))) editing.current = current;
    if (!props.isDm && current && editing.current === current)
      return <CodexTextEdit key={current.code} t={t} dictionary={dictionary} graph={graph} campaignId={props.campaignId} keys={keys} identity={identity} item={current} navigate={navigate} onLeave={leaveEditor} guard={guard} onSaved={reload} />;
    if (!props.isDm || (route.code !== null && !current)) return <Alert tone="warning">{t.entry.notFound}</Alert>;
    return (
      <CodexEditor
        key={route.code ?? 'new'}
        {...common}
        dictionary={dictionary}
        campaignId={props.campaignId}
        keys={keys}
        identity={identity}
        current={current}
        reserved={fragmentIds}
        editors={current ? editorsOf(editors.editors, current.id) : { parties: [], characters: [] }}
        onLeave={leaveEditor}
        guard={guard}
        world={world}
        left={current !== undefined && current !== null && (together.look?.left.includes(current.id) ?? false)}
        onSaved={settle}
      />
    );
  }

  const searching = query.trim().length > 0;
  const total = graph.items.length;
  const narrowed = filterCount(filter);
  const filters = narrowed + (knownAs === ALL_KNOWN ? 0 : 1);
  const empty = items.length === 0;
  const hidden = props.isDm ? graph.items.filter((item) => shownTo(item) === 'gm').length : 0;
  const about = empty
    ? t.list.none
    : searching || (view === 'list' && narrowed > 0)
      ? formatMessage(t.list.filtered, { shown: found.length, count: total })
      : view !== 'list'
        ? t.viewHints[view]
        : total === 1
          ? t.list.one
          : formatMessage(hidden > 0 ? t.list.countDm : t.list.count, { count: total, hidden });
  const summary = document.getElementById('codex-summary');
  const summaryLine = summary && createPortal(about, summary);
  const resetFilters = () => {
    setFilter(NO_FILTER);
    if (knownAs !== ALL_KNOWN) chooseKnowledge(ALL_KNOWN);
  };
  // The other views show the whole wiki; what one character knows narrows them too
  const filterLink = searching || view === 'list' || ownCharacters.length >= 2 ? { count: filters, open: () => setFilterOpen(true) } : null;
  const write = () => navigate({ page: 'edit', code: null });
  const filterView = filterOpen && (
    <CodexFilter
      t={t}
      isDm={props.isDm}
      asDialog={wide}
      filter={filter}
      onFilter={setFilter}
      characters={ownCharacters}
      knownAs={knownAs}
      onKnowledge={chooseKnowledge}
      newCount={newIds.size}
      found={found.length}
      total={total}
      onReset={resetFilters}
      onClose={() => setFilterOpen(false)}
    />
  );
  if (filterView && !wide) return filterView;

  const entryOpen = route.page === 'entry' && !wide;
  if (empty && !entryOpen)
    return (
      <>
        {summaryLine}
        {notice}
        <KeyEmpty
          rows={['wiki']}
          size="stage"
          art="empty-wiki"
          title={props.isDm ? t.emptyPage.title : t.emptyPage.playerTitle}
          action={(first) =>
            props.isDm && (
              <Button variant="primary" onClick={write}>
                {first ? t.emptyPage.action : t.newEntry}
              </Button>
            )
          }
        >
          {props.isDm ? t.emptyPage.text : t.emptyPage.playerText}
        </KeyEmpty>
      </>
    );

  // Wide: something always stands beside the list; only what the reader opened counts as read
  const current = route.page === 'entry' ? graph.byCode.get(route.code) : ((commentOn && graph.byId.get(commentOn.id)) ?? found[0] ?? graph.items[0]);
  const shown = current && items.find((item) => item.id === current.id);
  const hints = together.look?.hints ?? [];
  const context = keys && world.graph && { campaignId: props.campaignId, keys, identity, dictionary, graph: world.graph, onSettled: settle };
  const missing = shown ? hintsOf(hints, shown.id) : [];
  const wayToHint = (hint: WorldHint) => {
    const article = graph.byId.get(('article' in hint ? hint.article.id : hint.node.payload.wikiId) ?? '');
    return article ? () => navigate({ page: 'entry', code: article.code }) : null;
  };
  const search = <SearchField label={t.search} value={query} onChange={setQuery} placeholder={t.searchPlaceholder} clearLabel={t.encyclopedia.clear} hideLabel />;
  return (
    <>
      {summaryLine}
      {wide && (
        <div className="realm-module-top">
          <div className="realm-module-search">{search}</div>
          {filterLink && <FilterButton t={t} {...filterLink} />}
          {props.isDm && (
            <Button variant="primary" onClick={write}>
              {t.newEntry}
            </Button>
          )}
        </div>
      )}
      {notice}
      <div className="realm-split" data-entry-open={entryOpen} data-own-head={entryOpen || undefined}>
        <section ref={list} className="realm-split__list space-y-4" aria-label={t.list.label}>
          {!wide && search}
          <CodexHome
            {...common}
            current={wide ? current : undefined}
            newIds={newIds}
            actions={entryActions}
            found={found}
            searching={searching}
            others={leftOut && <OtherHits dictionary={dictionary} query={query} chosen={null} hits={leftOut} onShow={resetFilters} />}
            filter={filterLink}
            onView={(next) => {
              setQuery('');
              navigate({ page: 'home', view: next }, route.page === 'home');
            }}
            onReset={resetFilters}
          />
          {context && collected(hints).length > 0 && <HintRows {...context} hints={hints} wayTo={wayToHint} />}
          {props.isDm && !entryOpen && (
            <ModuleNew>
              <Button variant="primary" className="w-full" onClick={write}>
                {t.newEntry}
              </Button>
            </ModuleNew>
          )}
        </section>
        <section ref={entryArea} className="realm-split__entry">
          {entryOpen && current && (
            <Button variant="ghost" size="sm" icon="arrow-left" className="realm-split__back -ml-2 mb-2" onClick={toList}>
              {t.entry.back}
            </Button>
          )}
          {((wide && current) || route.page === 'entry') && (
            <CodexEntry
              key={current?.id ?? 'none'}
              {...common}
              item={current}
              onBack={toList}
              origin={{ campaignId: props.campaignId, keys, identity, lang: props.lang }}
              moved={shown?.moved.length ?? 0}
              actions={entryActions}
              entries={connected.entries}
              hints={context && missing.length > 0 && <HintRows {...context} hints={missing} />}
              onRemoveAi={
                props.isDm && shown
                  ? async () => {
                      // DM roles read every secret passage, so the article is stored again as it is, without the mark
                      const recipients = await fetchWikiRecipients(props.campaignId, identity);
                      const visibility = shown.visibility === 'party' || shown.visibility === 'selected' ? shown.visibility : 'gm';
                      await saveWikiEntry({ campaignId: props.campaignId, payload: { ...shown.payload, ai: false }, visibility, previous: shown, id: shown.id, reserved: fragmentIds }, recipients, keys, identity);
                      await reload();
                    }
                  : undefined
              }
              former={shown && <FormerNote rows={articleRows(shown)} isDm={props.isDm} />}
              comments={
                shown && (
                  <WikiComments
                    t={t}
                    lang={props.lang}
                    campaignId={props.campaignId}
                    entryId={shown.id}
                    keys={keys}
                    identity={identity}
                    isDm={props.isDm}
                    comments={commentsOf(comments, shown.id)}
                    parties={audiences.parties.filter((party) => commentParties.includes(party.id))}
                    partyNames={partyNames}
                    onChanged={reload}
                    onDraft={onDraft}
                  />
                )
              }
            />
          )}
        </section>
      </div>
      {filterView}
      {deleting && <PairDelete what="article" name={deleting.payload.title} dictionary={dictionary} onDelete={(both) => remove(deleting, both)} onClose={() => setDeleting(null)} />}
      {comment.question}
    </>
  );
}

export default function CodexApp(props: CodexAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Codex {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

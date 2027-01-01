/**
 * Quests (phase Q, plan 20261212_plan_alpha_launch sections 14 and 18): the
 * quest list of a campaign grouped by category, details and the DM editor.
 * DM roles write, release and set the status; every member reads the quests
 * shared with them, members outside an audience see a veil when the DM set
 * one. Characters accept single quests, leaders or deputies party quests.
 * The advance, partial rewards and the final reward open the distribution
 * wizard with the contractors.
 */
import { withRules } from '../base/withRules';
import { later } from '../base/Later';
import ModuleNew from '../base/ModuleNew';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { LoadingNote } from '../base/Placeholder';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import { SheetLinkProvider } from '../character/SheetLink';
import IdentityGate from '../identity/IdentityGate';
import { useBackStep } from '../base/useBackStep';
import { useUnsaved } from '../base/useUnsaved';
import { useWorldGraph } from '../world/useWorldGraph';
import { useCharacterPortraits } from '../encounters/useCharacterPortraits';
import { useCalendar } from '../calendar/useCalendar';
import { createRulesLabels } from '../character/labels';
import { exchangeItems } from '../../lib/items/exchangeItems';
import type { QuestDraft } from './QuestEditor';
import { SealedText } from './VeiledQuest';
import type { DetailsProps } from './questFacts';
import type { HoldingsReader } from './useQuestHoldings';
import PaperDialog from '../paper/LaterPaperDialog';
import QuestHome, { BoardPage, type HomeBoard } from './QuestHome';
import { NEW_BOARD, boardDraftOf, boardPlaceLabel, type BoardDraft } from './boardDraft';
import { paperLabels, questPaperContent, veiledPaperContent, type PaperEntry, type PaperScope } from './QuestBoards';
import { MentionProvider, useMentionDirectory } from '../mentions/mentions';
import { fetchRoster, EMPTY_ROSTER, type Roster } from '../../lib/campaign/roster';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { characterNames } from '../../lib/campaign/characterCards';
import { mayUse } from '../../lib/crypto/formerMembers';
import { loadParties } from '../../lib/campaign/parties';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { defaultCurrencyBook, type CurrencyBook } from '../../lib/campaign/currency';
import { loadCampaignContext } from '../../lib/characters/campaignContext';
import { characterContentSources } from '../../lib/campaignContent/characterContent';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { fetchUnlockRecipients } from '../../lib/campaignContent/unlocks';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { activeStages, type ConditionStage } from '../../lib/items/conditions';
import { loadConditionSettings } from '../../lib/items/conditionStore';
import { storeLootPrefill } from '../../lib/items/lootPrefill';
import { createRulesContent, type ContentSource, type RulesContent } from '../../lib/rules/srd521/content';
import { localize } from '../../lib/srd/content';
import type { GameDate } from '../../lib/calendar';
import { worldPath } from '../../lib/world';
import type { VisibilityOf } from '../../lib/world/links';
import { handedText } from './handedText';
import type { HandOverLine, QuestItemEntry } from '../../lib/quests/questItems';
import { boardPlaceOf, boardQuestPlace, questBoardOf } from '../../lib/quests/board';
import { placeKeys } from '../../lib/quests/placeKeys';
import type { QuestNames } from '../../lib/quests/search';
import { EMPTY_WHEREABOUTS, placeOfCharacter } from '../../lib/world/whereabouts';
import { deleteBoard, loadPlaces, type OpenBoard, type Places } from '../../lib/quests/places';
import type { OpenShop } from '../../lib/shops';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { INVENTORY_LIMITS } from '../../lib/campaign/inventory';
import { clip } from '../../lib/validate';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import '../../styles/campaign.css';
import '../../styles/writing.css';
import {
  MAIN_CATEGORY,
  SIDE_CATEGORY,
  deadlinePassed,
  hasReward,
  isReleased,
  questCategoryOf,
  questEnding,
  questPaperOf,
  reopenedStatus,
  sumRewards,
  type PaidPart,
  type QuestObjective,
  type QuestPayload,
  type QuestReward,
  type QuestSettingsPayload,
  type QuestEnding,
} from '../../lib/quests/quest';
import {
  QuestRequestError,
  acceptQuest,
  deleteQuest,
  fetchAcceptances,
  fetchQuestRecipients,
  loadQuestBook,
  questRows,
  questShare,
  releaseShare,
  rewardCharacters,
  saveQuest,
  saveQuestSettings,
  storedFragments,
  withdrawAcceptance,
  type OpenQuest,
  type QuestAcceptance,
  type QuestBook,
  type QuestRecipients,
  type QuestVisibility,
} from '../../lib/quests';

// Loaded when they are shown (fix plan S8)
const QuestDetails = later(() => import('./QuestDetails'), { spinner: true });
const DeadlineOffer = later(() => import('./DeadlineOffer'));
const QuestList = later(() => import('./QuestList'), { spinner: true });
const QuestPage = later(() => import('./QuestPage'), { spinner: true });
const QuestEditor = later(() => import('./QuestEditor'), { spinner: true });
const PlacesManager = later(() => import('./PlacesManager'), { spinner: true });
const BoardDialog = later(() => import('./BoardDialog'));

interface QuestsAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  isDm: boolean;
  records: CampaignCharacterRecord[];
  /** SRD items for reward choices and labels */
  sources: ContentSource[];
  codexHref: string | null;
  /** Distribution wizard (DM roles) */
  distributeHref: string | null;
  /** This page, for mentions of quests */
  questsHref: string;
  /** Boards may hang in a shop while the shops module is on */
  hasShops: boolean;
}

type Dictionary = TranslationDictionary;

export interface NamedOption {
  id: string;
  name: string;
}

/** Everything the list, details and editor need besides the quests */
export interface QuestContext {
  keys: CampaignKeys;
  parties: NamedOption[];
  characters: NamedOption[];
  memberships: QuestRecipients['memberships'];
  /** `disabled`: only a reward that has it already keeps it */
  items: { ref: string; label: string; disabled?: true }[];
  /** What a quest can be about: also items no character may use yet */
  questItems: { ref: string; label: string; disabled?: true }[];
  itemLabel: (ref: string) => string;
  /** The rules and the campaign's own, for the pictures of items */
  content: RulesContent;
  /** Who knows an item of the campaign, by its id */
  itemVisibility: VisibilityOf;
  stages: readonly ConditionStage[];
  book: CurrencyBook;
}

/** Passed deadlines asked about at once; the others wait behind a button */
const PASSED_SHOWN = 2;

const VIEWS = ['home', 'list', 'chronicle', 'manage', 'board'] as const;
type View = (typeof VIEWS)[number];

function readView(): { view: View; board: string | null } {
  if (typeof window === 'undefined') return { view: 'home', board: null };
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  return { view: (VIEWS as readonly string[]).includes(view ?? '') ? (view as View) : 'home', board: params.get('board') };
}

const SEEN_KEY = (campaignId: string) => `realm-quests-seen:${campaignId}`;
const MARKED_KEY = (campaignId: string) => `realm-quest-marks:${campaignId}`;

/** A stored list of ids; anything unexpected counts as empty */
function storedIds(key: string): Set<string> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

const LIVE_TABLES = ['campaign_content', 'campaign_party_members', 'campaign_party_settings', 'campaign_quest_acceptances'] as const;

function QuestsApp(props: QuestsAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => (
        <SheetLinkProvider records={props.records} userId={props.userId} campaignPublicId={props.campaignPublicId} dictionary={dictionary}>
          <Quests {...props} identity={identity} dictionary={dictionary} />
        </SheetLinkProvider>
      )}
    </IdentityGate>
  );
}

function Quests(props: QuestsAppProps & { identity: Identity; dictionary: Dictionary }) {
  const { dictionary, identity, isDm } = props;
  const t = dictionary.quests;
  const [context, setContext] = useState<QuestContext | null>(null);
  const [book, setBook] = useState<QuestBook | null>(null);
  const [acceptances, setAcceptances] = useState<QuestAcceptance[]>([]);
  const [roster, setRoster] = useState<Roster>(EMPTY_ROSTER);
  const quests = book?.quests ?? null;
  const [recipients, setRecipients] = useState<QuestRecipients | null>(null);
  const { keys: campaignKeys, failed: keysFailed } = useCampaignKeys(props.campaignId, identity);
  const [loadFailed, setFailed] = useState(false);
  const failed = loadFailed || keysFailed;
  const [query, setQuery] = useState('');
  /** The quest of the open page lies in front of it as its paper */
  const [onPaper, setOnPaper] = useState(false);
  const [selected, setSelected] = useState<string | null>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('quest')));
  const [editing, setEditing] = useState<{ quest: OpenQuest | null } | null>(null);
  /** The paper asked how its quest ends: its page goes on with that */
  const [askedEnd, setAskedEnd] = useState<{ questId: string; ending: QuestEnding; time: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [managing, setManaging] = useState(false);
  const [allPassed, setAllPassed] = useState(false);
  const [places, setPlaces] = useState<Places | null>(null);
  /** The board dialog: a new board or a stored one to edit */
  const [boardDialog, setBoardDialog] = useState<BoardDraft | null>(null);
  const [shops, setShops] = useState<OpenShop[] | null>(null);
  const [route, setRoute] = useState(readView);
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(null);
  /** Endings whose mark this device has seen come down: `<quest id>:<ending>` */
  const [marked, setMarked] = useState<ReadonlySet<string> | null>(null);
  /** Those the names were opened with, so names and rows change together */
  const keys = context?.keys ?? null;
  const { graph, reload: reloadGraph } = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const { calendar } = useCalendar(props.campaignId, keys, identity);
  const knownNames = useMemo(() => (context ? new Map(context.characters.map((character) => [character.id, character.name])) : undefined), [context]);
  const portraits = useCharacterPortraits(props.records, keys);
  const mentions = useMentionDirectory({
    campaignId: props.campaignId,
    keys,
    identity,
    lang: props.lang,
    dictionary,
    records: props.records,
    graph,
    quests: true,
    codexHref: props.codexHref,
    questsHref: props.questsHref,
    characterNames: knownNames,
  });

  // Names, items, stages and coins: loaded once, and again with new keys
  useEffect(() => {
    if (!campaignKeys) return;
    let active = true;
    (async () => {
      const byName = (a: NamedOption, b: NamedOption) => a.name.localeCompare(b.name, props.lang);
      const [parties, names, campaign, conditions, currencies, own] = await Promise.all([
        loadParties(props.campaignId, campaignKeys, identity, (text) => localize(text, props.lang, ['en'])).catch(() => []),
        characterNames(props.campaignId, props.records, identity).catch(() => new Map<string, string>()),
        loadCampaignContext(props.campaignId, campaignKeys, identity).catch(() => null),
        loadConditionSettings(props.campaignId, campaignKeys, identity)
          .then((loaded) => loaded.settings)
          .catch(() => null),
        loadCurrencyBook(props.campaignId, campaignKeys, identity).catch(() => null),
        isDm ? Promise.resolve(null) : fetchUnlockRecipients(props.campaignId).catch(() => null),
      ]);
      const content = createRulesContent(
        campaign ? characterContentSources(props.sources, campaign.library.ruleset.manifest, campaign.library.entries, campaign.revisions, { characterId: null, partyIds: [] }) : props.sources,
      );
      const visibilities = new Map(campaign?.library.entries.map((entry) => [entry.id, entry.visibility]));
      // A quest can be about an item no character may use yet, so its names come from everything the reader can open
      const known = campaign ? exchangeItems(props.sources, campaign).content : content;
      const labels = createRulesLabels(dictionary, props.lang, known);
      const optionsOf = (from: RulesContent) =>
        from
          .all('item')
          .map((entry) => ({ ref: entry.ref, label: labels.entry('item', entry.ref), ...(entry.disabled ? { disabled: true as const } : {}) }))
          .sort((a, b) => a.label.localeCompare(b.label, props.lang));
      if (!active) return;
      setContext({
        keys: campaignKeys,
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, props.lang, ['en']) })).sort(byName),
        characters: [...names].map(([id, name]) => ({ id, name })).sort(byName),
        memberships: own?.memberships ?? [],
        items: optionsOf(content),
        questItems: optionsOf(known),
        itemLabel: (ref) => labels.entry('item', ref),
        content: known,
        itemVisibility: (id) => visibilities.get(id),
        stages: activeStages(conditions),
        book: currencies?.book ?? defaultCurrencyBook(),
      });
    })().catch((err) => {
      console.error('[quests] Opening the quests failed:', err);
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [props.campaignId, props.records, props.sources, props.lang, campaignKeys, identity, isDm, dictionary]);

  const reload = useCallback(async () => {
    if (!keys) return;
    try {
      const [loaded, accepted, parties, people, placesLoaded, shopsLoaded] = await Promise.all([
        loadQuestBook(props.campaignId, keys, identity),
        fetchAcceptances(props.campaignId).catch(() => []),
        fetchRoster(props.campaignId).catch(() => EMPTY_ROSTER),
        isDm ? fetchQuestRecipients(props.campaignId, identity).catch(() => null) : Promise.resolve(null),
        loadPlaces(props.campaignId, keys, identity).catch(() => null),
        // DM roles also need them while the module is off: a board keeps its shop
        props.hasShops || isDm ? import('../../lib/shops').then(({ loadShops }) => loadShops(props.campaignId, keys, identity)).catch(() => null) : Promise.resolve(null),
      ]);
      setBook(loaded);
      setPlaces(placesLoaded);
      setShops(shopsLoaded);
      setAcceptances(accepted);
      setRoster(parties);
      if (people) setRecipients(people);
      setFailed(false);
    } catch (err) {
      console.error('[quests] Loading the quests failed:', err);
      setFailed(true);
    }
  }, [keys, props.campaignId, identity, isDm, props.hasShops]);

  useEffect(() => {
    void reload();
  }, [reload]);
  // Fetched right after the quests, so a paper opens with its text
  const loaded = quests !== null;
  useEffect(() => {
    if (loaded) QuestDetails.preload();
  }, [loaded]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void reload(), { enabled: keys !== null, throttleMs: 1000 });

  const partyNames = useMemo(() => new Map(context?.parties.map((party) => [party.id, party.name]) ?? []), [context]);
  const characterNameMap = useMemo(() => new Map(context?.characters.map((character) => [character.id, character.name]) ?? []), [context]);
  const current = quests?.find((quest) => quest.id === selected) ?? null;
  const currentVeil = current ? null : (book?.veiled.find((entry) => entry.questId === selected) ?? null);
  const settings = book?.settings ?? null;
  const categoryName = useCallback(
    (id: string) => {
      const entry = settings?.categories.find((category) => category.id === id);
      if (entry?.name) return entry.name;
      return id === SIDE_CATEGORY ? t.categories.side : t.categories.main;
    },
    [settings, t],
  );
  const reader = useMemo<HoldingsReader>(() => ({ campaignId: props.campaignId, identity, isDm, records: props.records }), [props.campaignId, identity, isDm, props.records]);
  const ownCharacters = useMemo(() => (context ? context.characters.filter((character) => props.records.some((record) => record.id === character.id && record.owner.id === props.userId)) : []), [context, props.records, props.userId]);
  useEffect(() => {
    setSeen(storedIds(SEEN_KEY(props.campaignId)));
    setMarked(storedIds(MARKED_KEY(props.campaignId)));
  }, [props.campaignId]);

  const go = (view: View, board: string | null = null) => {
    setRoute({ view, board });
    const url = new URL(window.location.href);
    if (view === 'home') url.searchParams.delete('view');
    else url.searchParams.set('view', view);
    if (board) url.searchParams.set('board', board);
    else url.searchParams.delete('board');
    url.searchParams.delete('quest');
    setSelected(null);
    window.history.replaceState(window.history.state, '', url);
  };

  const select = (id: string | null) => {
    setSelected(id);
    setAskedEnd(null);
    setOnPaper(false);
    if (id && seen && !seen.has(id)) {
      const next = new Set(seen);
      next.add(id);
      setSeen(next);
      window.localStorage.setItem(SEEN_KEY(props.campaignId), JSON.stringify([...next].slice(-500)));
    }
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('quest', id);
    else url.searchParams.delete('quest');
    window.history.replaceState(window.history.state, '', url);
  };

  // The back button leads from a form, a paper, a quest or a board to where it was opened, not out of the quests
  const unsaved = useUnsaved(editing, () => setEditing(null), dictionary.ui.close);
  /** How the open quest ends is asked in a view of its own */
  const innerPage = useRef<(() => boolean) | null>(null);
  const deeper = route.view === 'board' || route.view === 'manage';
  useBackStep(editing !== null || selected !== null || deeper, () => {
    if (editing !== null) return unsaved.leave() || selected !== null || deeper;
    if (onPaper) {
      setOnPaper(false);
      return true;
    }
    if (innerPage.current) {
      innerPage.current();
      return true;
    }
    if (selected !== null) {
      select(null);
      return deeper;
    }
    go('home');
    return false;
  });
  // The step before still names what was opened from it: the address says what shows now
  const showing = useRef({ route, selected });
  showing.current = { route, selected };
  useEffect(() => {
    let wait = 0;
    const back = () => {
      wait = window.setTimeout(() => {
        const { route: at, selected: quest } = showing.current;
        const url = new URL(window.location.href);
        for (const [name, value] of [['view', at.view === 'home' ? null : at.view], ['board', at.board], ['quest', quest]] as const) {
          if (value) url.searchParams.set(name, value);
          else url.searchParams.delete(name);
        }
        window.history.replaceState(window.history.state, '', url);
      });
    };
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('popstate', back);
      window.clearTimeout(wait);
    };
  }, []);

  const save = async (draft: QuestDraft, previous: OpenQuest | null) => {
    if (!context || !recipients) return;
    setBusy(true);
    try {
      // Offered on a board shown by place: stored for the characters there
      const board = places?.boards.find((entry) => entry.id === draft.payload.board);
      const payload = { ...draft.payload };
      delete payload.place;
      if (board && graph && places) {
        const place = boardQuestPlace(board, shops ?? [], placeKeys(graph, places.whereabouts, recipients));
        if (place) payload.place = place;
      } else if (payload.board && previous?.payload.place) {
        // A board this page can't read: who sees the quest stays as it is
        payload.place = previous.payload.place;
      }
      const id = await saveQuest(
        { campaignId: props.campaignId, id: previous?.id ?? uuidV7(), payload, visibility: draft.visibility, notes: draft.notes, hiddenObjectives: draft.hiddenObjectives, items: draft.items, previous, fragments: draft.fragments },
        recipients,
        context.keys,
        identity,
      );
      showToast(t.saved);
      setEditing(null);
      await reload();
      select(id);
    } catch (err) {
      console.error('[quests] Saving the quest failed:', err);
      showFailure(err, t.saveFailed, err instanceof ContentRequestError);
    } finally {
      setBusy(false);
    }
  };

  /** Quick changes from the details (status, objective states, reveal) */
  const patch = async (
    quest: OpenQuest,
    change: { payload?: Partial<QuestPayload>; hiddenObjectives?: QuestObjective[]; items?: QuestItemEntry[]; paid?: PaidPart[]; visibility?: QuestVisibility; ignoredDeadline?: GameDate },
  ): Promise<boolean> => {
    if (!context || !recipients) return false;
    setBusy(true);
    try {
      await saveQuest(
        {
          campaignId: props.campaignId,
          id: quest.id,
          payload: { ...quest.payload, ...change.payload },
          visibility: change.visibility ?? questShare(quest),
          notes: quest.secret?.payload.notes ?? '',
          hiddenObjectives: change.hiddenObjectives ?? quest.secret?.payload.objectives ?? [],
          previous: quest,
          ...(change.items ? { items: change.items } : {}),
          fragments: storedFragments(quest),
          ...(change.paid ? { paid: change.paid } : {}),
          ...(change.ignoredDeadline ? { ignoredDeadline: change.ignoredDeadline } : {}),
        },
        recipients,
        context.keys,
        identity,
      );
      await reload();
      return true;
    } catch (err) {
      console.error('[quests] Updating the quest failed:', err);
      showToast(t.saveFailed, 'danger');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const release = async (quest: OpenQuest) => {
    const status = quest.payload.status === 'draft' ? 'offered' : quest.payload.status;
    if (await patch(quest, { payload: { status }, visibility: releaseShare(quest) })) showToast(t.released);
  };

  /**
   * Opens the distribution wizard with reward parts; they are marked handed
   * out (and the status set) only when the distribution is confirmed. Without
   * anything to distribute they are marked at once.
   */
  const handOut = async (quest: OpenQuest, parts: { part: PaidPart; reward: QuestReward }[], ended?: { status: QuestEnding; endNote?: string }, handed: readonly QuestItemEntry[] = []) => {
    if (!context) return;
    const memberships = recipients?.memberships ?? context.memberships;
    const characters = rewardCharacters(quest.payload, memberships);
    const total = sumRewards(
      parts.map((entry) => entry.reward),
      characters.length,
    );
    if (hasReward(total) && !questRows(quest).every(mayUse)) {
      showToast(t.rewardUnconfirmed, 'warning');
      return;
    }
    if (!props.distributeHref || !hasReward(total)) {
      const paid = [...new Set([...(quest.secret?.payload.paid ?? []), ...parts.map((entry) => entry.part)])];
      if (await patch(quest, { paid, ...(ended ? { payload: ended } : {}) })) await takeItems(quest, handed);
      return;
    }
    storeLootPrefill(props.campaignId, {
      booking: { kind: 'quest', questId: quest.id, parts: parts.map((entry) => entry.part), ...ended, ...(handed.length > 0 ? { handOver: handOverLines(quest, handed) } : {}) },
      v: 1,
      title: formatMessage(t.rewardReason, { title: quest.payload.title }),
      characters,
      xp: total.xp,
      gear: [],
      items: total.items,
      coins: total.coins,
      ...(total.share === 'each' ? { share: 'each' as const } : {}),
    });
    window.location.assign(`${props.distributeHref}?loot=1`);
  };

  const accept = async (quest: OpenQuest, characterId: string | null, partyId: string | null) => {
    setBusy(true);
    try {
      await acceptQuest(props.campaignId, quest.id, characterId, partyId);
      showToast(t.acceptance.accepted);
      await reload();
    } catch (err) {
      console.error('[quests] Accepting the quest failed:', err);
      const code = err instanceof QuestRequestError ? err.code : undefined;
      showToast(code === 'quest_accepted' ? t.acceptance.taken : code === 'not_party_leader' ? t.acceptance.notLeader : t.acceptance.failed, code === 'quest_accepted' || code === 'not_party_leader' ? 'warning' : 'danger');
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (quest: OpenQuest, acceptance: QuestAcceptance) => {
    setBusy(true);
    try {
      await withdrawAcceptance(props.campaignId, quest.id);
    } catch (err) {
      console.error('[quests] Withdrawing the acceptance failed:', err);
      showToast(t.acceptance.failed, 'danger');
      setBusy(false);
      return;
    }
    setBusy(false);
    // Back on offer, without the contractor the acceptance added
    const contractors = {
      parties: quest.payload.contractors.parties.filter((id) => id !== acceptance.partyId),
      characters: acceptance.partyId ? quest.payload.contractors.characters : quest.payload.contractors.characters.filter((id) => id !== acceptance.characterId),
    };
    if (await patch(quest, { payload: { status: quest.payload.status === 'active' ? 'offered' : quest.payload.status, contractors } })) showToast(t.acceptance.withdrawn);
  };

  const saveCategories = async (next: QuestSettingsPayload) => {
    if (!context || !book) return false;
    setBusy(true);
    try {
      await saveQuestSettings(props.campaignId, next, book.settingsHandle, context.keys, identity);
      showToast(t.categoryManager.saved);
      await reload();
      return true;
    } catch (err) {
      console.error('[quests] Saving the categories failed:', err);
      showToast(t.saveFailed, 'danger');
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** What the ledger says about an item names the quest only where everyone who reads the ledger may know both */
  const handOverLines = (quest: OpenQuest, handed: readonly QuestItemEntry[]): HandOverLine[] =>
    handed.map(({ id, ref, need }) => {
      const known = quest.visibility === 'party' && quest.stored.items?.some((line) => line.id === id);
      return { ref, need: need ?? 1, reason: clip(known ? formatMessage(t.items.end.reason, { quest: quest.payload.title }) : t.items.end.reasonPlain, INVENTORY_LIMITS.reason) };
    });

  /** After the end is stored, so nobody loses anything for a quest that still runs */
  const takeItems = async (quest: OpenQuest, handed: readonly QuestItemEntry[]) => {
    if (handed.length === 0) return;
    setBusy(true);
    try {
      const gone = await (await import('../../lib/quests/questHoldings')).handOverItems(reader, handOverLines(quest, handed), quest.payload.contractors);
      const lacking = handedText(gone, (ref) => context?.itemLabel(ref) ?? t.items.title, t.items.end, props.lang);
      if (lacking) showToast(lacking, 'warning');
    } catch (err) {
      console.error('[quests] Handing the items over failed:', err);
      showToast(t.items.end.kept, 'warning');
    } finally {
      setBusy(false);
    }
  };

  /** Ends a quest; a completed one hands out the final reward, unless it was paid before it was reopened or the DM ends it without */
  const end = async (quest: OpenQuest, status: QuestEnding, sentence: string, { withoutReward = false, handed = [] }: { withoutReward?: boolean; handed?: QuestItemEntry[] } = {}) => {
    const endNote = sentence.trim() || undefined;
    if (status !== 'completed' || withoutReward) {
      if (await patch(quest, { payload: { status, endNote } })) await takeItems(quest, handed);
      return;
    }
    const paid = new Set(quest.secret?.payload.paid ?? []);
    await handOut(quest, paid.has('final') ? [] : [{ part: 'final', reward: quest.payload.reward }], { status, endNote }, handed);
  };

  const reopen = async (quest: OpenQuest) => {
    const accepted = acceptances.some((entry) => entry.questId === quest.id);
    if (await patch(quest, { payload: { status: reopenedStatus(accepted) } })) showToast(t.ending.reopened);
  };

  /** A passed deadline moved on, or left as it is */
  const extend = async (quest: OpenQuest, deadline: GameDate) => {
    if (await patch(quest, { payload: { deadline } })) showToast(t.deadlinePassed.extended);
  };
  const ignoreDeadline = async (quest: OpenQuest) => {
    if (quest.payload.deadline && (await patch(quest, { ignoredDeadline: quest.payload.deadline }))) showToast(t.deadlinePassed.ignored);
  };

  const remove = async (quest: OpenQuest) => {
    setBusy(true);
    try {
      if (context) await (await import('../../lib/presentation/store')).takeOff({ campaignId: props.campaignId, keys: context.keys, identity }, quest.id);
      await deleteQuest(props.campaignId, quest);
      showToast(t.deleted);
      select(null);
      await reload();
    } catch (err) {
      console.error('[quests] Deleting the quest failed:', err);
      showToast(t.deleteFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  // Boards, quest bag and places (plan 20261219_plan_ui_feedback_round, F3.2)
  const b = t.boards;
  const labels = useMemo(() => paperLabels(t), [t]);
  const memberships = useMemo(() => recipients?.memberships ?? context?.memberships ?? [], [recipients, context]);
  const overview = useMemo(() => {
    if (!context || !book) return null;
    const whereabouts = places?.whereabouts ?? EMPTY_WHEREABOUTS;
    const mine = new Set(ownCharacters.map((character) => character.id));
    const myParties = new Set(memberships.filter((row) => row.status === 'active' && mine.has(row.characterId)).map((row) => row.partyId));
    const readerPlaces = isDm
      ? [...Object.values(whereabouts.parties), ...Object.values(whereabouts.characters)]
      : [...mine].map((id) => placeOfCharacter(id, whereabouts, memberships)).filter((id): id is string => id !== null);
    const here = new Set(readerPlaces.flatMap((id) => (graph ? worldPath(graph, id).map((node) => node.id) : [id])));
    const scope: PaperScope = {
      dictionary,
      lang: props.lang,
      categoryName,
      graph,
      calendar: calendar?.payload ?? null,
      book: context.book,
      characterNames: characterNameMap,
      isDm,
      accepted: new Set(acceptances.map((row) => row.questId)),
      isNew: (id) => seen !== null && !seen.has(id),
      mine,
    };
    const entry = (quest: OpenQuest): PaperEntry => ({ id: quest.id, content: questPaperContent(quest, scope), label: quest.payload.title, onOpen: () => select(quest.id) });
    const boardIds = new Set(places?.boards.map((board) => board.id) ?? []);
    const boardOf = (quest: OpenQuest) => questBoardOf(quest.payload.board, boardIds);
    const accepted = new Map(acceptances.map((row) => [row.questId, row]));
    const concernsMe = (quest: OpenQuest) => {
      const acceptance = accepted.get(quest.id);
      const named = quest.payload.contractors.parties.length > 0 || quest.payload.contractors.characters.length > 0;
      // Handed over directly: for those it names, or everyone when it names nobody
      if (boardOf(quest) === null && (isDm || !named)) return true;
      if (isDm) return Boolean(acceptance) || quest.payload.contractors.parties.length > 0 || quest.payload.contractors.characters.length > 0;
      return (
        quest.payload.contractors.parties.some((id) => myParties.has(id)) ||
        quest.payload.contractors.characters.some((id) => mine.has(id)) ||
        Boolean(acceptance && ((acceptance.partyId && myParties.has(acceptance.partyId)) || (acceptance.characterId && mine.has(acceptance.characterId))))
      );
    };
    const all = book.quests;
    const bag = all.filter((quest) => (quest.payload.status === 'offered' || quest.payload.status === 'active') && isReleased(quest.payload, quest.visibility) && concernsMe(quest));
    const inBag = new Set(bag.map((quest) => quest.id));
    const onBoards = all.filter((quest) => !inBag.has(quest.id) && (quest.payload.status === 'offered' || (isDm && quest.payload.status === 'draft')) && typeof boardOf(quest) === 'string');
    const categoryOf = (quest: OpenQuest) => categoryName(questCategoryOf(quest.payload, book.settings));
    const makeBoard = (board: OpenBoard): HomeBoard => {
      const { id, payload: { name, show } } = board;
      const worldId = boardPlaceOf(board, shops ?? []);
      const quests = onBoards.filter((quest) => boardOf(quest) === id);
      const veils = id === veilBoard ? book.veiled : [];
      return {
        id,
        name,
        place: boardPlaceLabel(graph, board, shops ?? [], dictionary.world.unknown),
        show,
        here: worldId !== null && here.has(worldId),
        papers: [...quests.map(entry), ...veils.map((veil) => ({ id: veil.id, content: veiledPaperContent(veil.payload.paper, t), label: t.veiledQuest, onOpen: () => select(veil.questId) }))],
        categories: Object.fromEntries(quests.map((quest) => [quest.id, categoryOf(quest)])),
      };
    };
    // Veiled quests (the reader knows one exists, nothing more) hang on the first board shown,
    // or lie in the bag while there is none
    const stored = [...(places?.boards ?? [])].sort((x, y) => Number(x.payload.show === 'hidden') - Number(y.payload.show === 'hidden'));
    const veilBoard = stored[0]?.id ?? null;
    const boards = stored
      .map(makeBoard)
      .sort((x, y) => Number(y.here) - Number(x.here) || Number(x.show === 'hidden') - Number(y.show === 'hidden'));
    const offered = boards.reduce((sum, board) => sum + board.papers.length, 0);
    const looseVeils = veilBoard === null ? book.veiled.map((veil) => ({ id: veil.id, content: veiledPaperContent(veil.payload.paper, t), label: t.veiledQuest, onOpen: () => select(veil.questId) })) : [];
    return {
      bag: [...bag.map(entry), ...looseVeils],
      boards,
      scope,
      paperOf: (quest: OpenQuest) => questPaperContent(quest, scope),
      summary: isDm
        ? formatMessage(all.filter((quest) => quest.payload.status === 'draft').length === 1 ? b.summaryDmOne : b.summaryDm, { bag: bag.length, offered: all.filter((quest) => quest.payload.status === 'offered').length, drafts: all.filter((quest) => quest.payload.status === 'draft').length })
        : formatMessage(offered === 1 ? b.summaryOne : b.summary, { bag: bag.length, offered }),
      noticeCount: (boardId: string) => onBoards.filter((quest) => boardOf(quest) === boardId).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- select only writes state and the URL
  }, [context, book, places, shops, acceptances, memberships, ownCharacters, isDm, graph, calendar, dictionary, props.lang, categoryName, characterNameMap, seen, b, t]);
  const names = useMemo<QuestNames>(() => {
    const world = (id: string) => graph?.byId.get(id)?.payload.title ?? null;
    return {
      world,
      party: (id) => partyNames.get(id) ?? null,
      character: (id) => characterNameMap.get(id) ?? null,
      mention: (ref) => mentions.resolve(ref)?.name ?? '',
      item: (ref) => context?.itemLabel(ref) ?? '',
    };
  }, [graph, partyNames, characterNameMap, mentions, context]);

  if (failed && !quests) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!context || !quests || !book) return <LoadingNote>{t.loading}</LoadingNote>;

  if (editing) {
    // The board of the edited quest stays chosen when this page can't read it; else saving would hand the quest over to everyone
    const lostBoard = editing.quest?.payload.board && (!places || places.unreadable.includes(editing.quest.payload.board)) ? editing.quest.payload.board : null;
    const editorBoards = [...(places?.boards ?? []).map((board) => ({ id: board.id, name: board.payload.name })), ...(lostBoard ? [{ id: lostBoard, name: dictionary.quests.boards.unreadableBoard }] : [])];
    return (
      <MentionProvider value={mentions}>
      <div {...unsaved.watch}>
      <QuestEditor
        lang={props.lang}
        dictionary={dictionary}
        campaignId={props.campaignId}
        identity={identity}
        context={context}
        graph={graph}
        reloadGraph={reloadGraph}
        calendar={calendar?.payload ?? null}
        quest={editing.quest}
        settings={book?.settings ?? { v: 1, categories: [{ id: MAIN_CATEGORY, name: '' }] }}
        categoryName={categoryName}
        busy={busy || !recipients}
        onCancel={unsaved.leave}
        onSave={(draft) => void save(draft, editing.quest)}
        boards={editorBoards}
        newBoard={{ whereabouts: places?.whereabouts ?? EMPTY_WHEREABOUTS, recipients, shops: props.hasShops ? shops : null, onCreated: reload }}
      />
      </div>
      {unsaved.question}
      </MentionProvider>
    );
  }

  const ending = current ? questEnding(current.payload.status) : null;
  const markKey = current && ending ? `${current.id}:${ending}` : null;
  const markSeen = (key: string) => {
    const next = new Set(marked ?? []);
    next.add(key);
    setMarked(next);
    window.localStorage.setItem(MARKED_KEY(props.campaignId), JSON.stringify([...next].slice(-500)));
  };
  const detailsOf = (quest: OpenQuest): DetailsProps => ({
    quest,
    t,
    dictionary,
    lang: props.lang,
    isDm,
    context,
    graph,
    calendar: calendar?.payload ?? null,
    codexHref: props.codexHref,
    partyNames,
    characterNames: characterNameMap,
    portraits,
    busy: busy || (isDm && !recipients),
    canDistribute: props.distributeHref !== null,
    onEdit: () => setEditing({ quest: quest }),
    onRemoveAi: () => patch(quest, { payload: { ai: false } }),
    onPatch: (change) => void patch(quest, change),
    onEnd: (ending, note, options) => void end(quest, ending, note, options),
    onAskEnd: (ending) => {
      setRoute({ view: 'list', board: null });
      setQuery('');
      setOnPaper(false);
      setAskedEnd((before) => ({ questId: quest.id, ending, time: (before?.time ?? 0) + 1 }));
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'list');
      url.searchParams.delete('board');
      window.history.replaceState(window.history.state, '', url);
    },
    reader,
    shopName: (id) => shops?.find((shop) => shop.id === id)?.payload.name ?? null,
    onReopen: () => void reopen(quest),
    onExtend: (deadline) => void extend(quest, deadline),
    onIgnoreDeadline: () => void ignoreDeadline(quest),
    onDelete: () => void remove(quest),
    categoryName,
    acceptance: acceptances.find((entry) => entry.questId === quest.id) ?? null,
    roster,
    memberships: recipients?.memberships ?? context.memberships,
    ownCharacters,
    onRelease: () => void release(quest),
    onAccept: (characterId, partyId) => void accept(quest, characterId, partyId),
    onWithdraw: (acceptance) => void withdraw(quest, acceptance),
    onHandOut: (parts) => void handOut(quest, parts),
  });
  const views = ['home', 'list', 'chronicle'] as const;
  const shownView = route.view === 'board' || route.view === 'manage' ? 'home' : route.view;
  const editBoard = (id: string) => {
    const board = places?.boards.find((entry) => entry.id === id);
    if (board) setBoardDialog(boardDraftOf(board, shops));
  };
  const removeBoard = async (id: string) => {
    const board = places?.boards.find((entry) => entry.id === id);
    if (!board || !context) return;
    try {
      await deleteBoard(props.campaignId, board, shops ?? [], context.keys, identity);
      showToast(dictionary.quests.boards.boardDeleted);
      await reload();
    } catch (err) {
      console.error('[quests] Deleting a board failed:', err);
      showToast(dictionary.quests.boards.saveFailed, 'danger');
    }
  };
  const openBoard = route.view === 'board' ? overview?.boards.find((board) => board.id === route.board) : undefined;
  // Nothing at all yet: one stage with the main button in place of the list, or of an overview without boards
  const noQuests = quests.length === 0 && (book?.veiled.length ?? 0) === 0;
  const onStage = noQuests && (route.view === 'list' || (shownView === 'home' && !!overview && overview.boards.length === 0));
  // DM roles: open quests whose deadline the calendar passed, asked about on every view
  const passed = isDm && recipients && calendar ? quests.filter((quest) => isReleased(quest.payload, quest.visibility) && deadlinePassed(quest.payload, quest.secret?.payload ?? null, calendar.payload)) : [];
  const searching = query.trim() !== '';
  const newQuest = isDm && (
    <Button variant="primary" className="w-full" onClick={() => setEditing({ quest: null })}>
      {t.create}
    </Button>
  );
  // What is seldom needed: beside the tabs, on phones behind three dots, so the first quest stands high on the page
  const seldom: ActionMenuItem[] =
    isDm && !onStage && keys
      ? [
          ...(places ? [{ id: 'boards', label: b.views.manage, icon: 'scroll-text' as const, onSelect: () => go('manage') }] : []),
          {
            id: 'categories',
            label: t.categoryManager.open,
            icon: 'pencil',
            onSelect: () => {
              setQuery('');
              go('list');
              setManaging(true);
            },
          },
        ]
      : [];
  const summary = document.getElementById('quests-summary');
  const toolbar = (
    <>
      {summary && overview && createPortal(overview.summary, summary)}
      {!onStage && (
        <div className="realm-module-top">
          <div className={`realm-module-search ${shownView === 'list' || searching ? '' : 'max-lg:hidden'}`}>
            <SearchField value={query} onChange={setQuery} placeholder={t.searchShort} label={t.search} clearLabel={t.clearSearch} hideLabel />
          </div>
          <div className="max-lg:hidden">{newQuest}</div>
        </div>
      )}
      <div className="mb-6 flex items-center justify-between gap-x-6 gap-y-1 sm:flex-wrap">
        <SegmentedControl
          label={b.viewLabel}
          value={shownView}
          onChange={(view) => {
            setQuery('');
            setManaging(false);
            go(view);
          }}
          options={views.map((value) => ({ value, label: b.views[value] }))}
          className="realm-segmented--filter"
        />
        {isDm && !onStage && places && keys && (
          <div className="max-sm:hidden">
            <Button variant="ghost" size="sm" onClick={() => go('manage')}>
              {b.views.manage}
            </Button>
          </div>
        )}
        {seldom.length > 0 && (
          <div className="sm:hidden">
            <ActionMenu label={t.moreActions} items={seldom} />
          </div>
        )}
      </div>
      {passed.length > 0 && calendar && (
        <div className="mb-6 max-w-3xl space-y-2">
          {passed.slice(0, allPassed ? undefined : PASSED_SHOWN).map((quest) => (
            <DeadlineOffer
              key={quest.id}
              title={quest.payload.title}
              text={formatMessage(t.deadlinePassed.passedOf, { title: quest.payload.title })}
              calendar={calendar.payload}
              dictionary={dictionary}
              busy={busy}
              onFail={(note) => void end(quest, 'failed', note)}
              onExtend={(deadline) => void extend(quest, deadline)}
              onIgnore={() => void ignoreDeadline(quest)}
            />
          ))}
          <p className="flex flex-wrap items-center gap-x-4 text-fg-secondary">
            <span>{t.deadlinePassed.hint}</span>
            {passed.length > PASSED_SHOWN && !allPassed && (
              <Button variant="ghost" size="sm" onClick={() => setAllPassed(true)}>
                {formatMessage(t.deadlinePassed.all, { count: passed.length })}
              </Button>
            )}
          </p>
        </div>
      )}
    </>
  );

  const boardDialogView = isDm && keys && boardDialog && (
    <BoardDialog
      initial={boardDialog}
      campaignId={props.campaignId}
      dictionary={dictionary}
      keys={keys}
      identity={identity}
      graph={graph}
      reloadGraph={reloadGraph}
      whereabouts={places?.whereabouts ?? EMPTY_WHEREABOUTS}
      recipients={recipients}
      shops={shops}
      shopsOff={!props.hasShops}
      onSaved={async () => {
        await reload();
        setBoardDialog(null);
      }}
      onCancel={() => setBoardDialog(null)}
    />
  );

  if (onStage) {
    return (
      <>
        {toolbar}
        <KeyEmpty
          rows={['quest']}
          size="stage"
          art="empty-quests"
          title={isDm ? t.emptyPage.title : t.emptyPage.playerTitle}
          action={(first) =>
            isDm && (
              <>
                <Button variant="primary" onClick={() => setEditing({ quest: null })}>
                  {first ? t.emptyPage.action : t.create}
                </Button>
                {keys && shownView === 'home' && (
                  <Button variant="ghost" onClick={() => setBoardDialog(NEW_BOARD)}>
                    {b.createBoard}
                  </Button>
                )}
              </>
            )
          }
        >
          {isDm ? t.emptyPage.text : t.emptyPage.playerText}
        </KeyEmpty>
        {boardDialogView}
      </>
    );
  }

  // From the list a quest opens as a page, everywhere else as its paper
  const page = route.view === 'list' && current && overview ? { quest: current, paper: overview.paperOf(current) } : null;
  const list = overview && settings && keys && (searching || shownView !== 'home') && (
    <QuestList
      view={shownView === 'chronicle' ? 'chronicle' : 'list'}
      query={query}
      campaignId={props.campaignId}
      keys={keys}
      identity={identity}
      codexOn={props.codexHref !== null}
      scope={overview.scope}
      names={names}
      quests={quests}
      veiled={book.veiled}
      settings={settings}
      busy={busy || (isDm && !recipients)}
      onOpen={(id) => {
        if (searching) setRoute({ view: 'list', board: null });
        select(id);
      }}
      onRelease={isDm ? (quest) => void release(quest) : undefined}
      settingsHandle={book?.settingsHandle}
      onSaveCategories={isDm ? saveCategories : undefined}
      managing={managing}
      onManage={setManaging}
    />
  );
  const board = openBoard && !searching ? openBoard : null;
  return (
    <MentionProvider value={mentions}>
      {page ? (
        <QuestPage
          key={`${page.quest.id} ${askedEnd?.time ?? 0}`}
          endingAs={askedEnd?.questId === page.quest.id ? askedEnd.ending : null}
          {...detailsOf(page.quest)}
          campaignId={props.campaignId}
          identity={identity}
          paper={page.paper}
          paperLabels={labels}
          onOpenPaper={() => setOnPaper(true)}
          onBack={() => select(null)}
          inner={innerPage}
        />
      ) : route.view === 'manage' && isDm && places && keys ? (
        <PlacesManager
          campaignId={props.campaignId}
          dictionary={dictionary}
          keys={keys}
          identity={identity}
          graph={graph}
          reloadGraph={reloadGraph}
          places={places}
          shops={shops}
          shopsOff={!props.hasShops}
          recipients={recipients}
          parties={context.parties}
          characters={context.characters}
          noticeCount={overview?.noticeCount ?? (() => 0)}
          onChanged={reload}
          onBack={() => go('home')}
        />
      ) : board ? (
        <BoardPage board={board} b={b} labels={labels} onBack={() => go('home')} />
      ) : (
        <>
          {toolbar}
          {list ||
            (overview ? (
              <QuestHome
                b={b}
                labels={labels}
                isDm={isDm}
                bag={overview.bag}
                boards={overview.boards}
                onOpenBoard={(id) => go('board', id)}
                onCreateBoard={isDm && keys ? () => setBoardDialog(NEW_BOARD) : undefined}
                boardActions={isDm && keys ? { onEdit: editBoard, onDelete: removeBoard } : undefined}
              />
            ) : (
              <LoadingNote>{t.loading}</LoadingNote>
            ))}
          {newQuest && <ModuleNew>{newQuest}</ModuleNew>}
        </>
      )}
      <PaperDialog
        open={page ? onPaper : Boolean(current || currentVeil)}
        id={current?.id ?? currentVeil?.questId ?? null}
        title={current?.payload.title ?? t.veiledQuest}
        look={current ? questPaperOf(current.payload) : currentVeil?.payload.paper === 'charter' ? 'sealed-charter' : 'sealed'}
        ending={ending}
        markFresh={markKey !== null && marked !== null && !marked.has(markKey)}
        onMarked={() => markKey && markSeen(markKey)}
        onClose={() => (page ? setOnPaper(false) : select(null))}
        closeLabel={dictionary.ui.close}
      >
        {currentVeil ? <SealedText entry={currentVeil} t={t} /> : current && <QuestDetails {...detailsOf(current)} />}
      </PaperDialog>
      {boardDialogView}
    </MentionProvider>
  );
}

export default withRules(QuestsApp);

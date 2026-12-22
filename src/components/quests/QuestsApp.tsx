/**
 * Quests (phase Q, plan 20261212_plan_alpha_launch sections 14 and 18): the
 * quest list of a campaign grouped by category, details and the DM editor.
 * DM roles write, release and set the status; every member reads the quests
 * shared with them, members outside an audience see a veil when the DM set
 * one. Characters accept single quests, leaders or deputies party quests.
 * The advance, partial rewards and the final reward open the distribution
 * wizard with the contractors.
 */
import EmptyArt from '../base/EmptyArt';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon, { type IconName } from '../base/Icon';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import AiTag from '../campaign/assistant/AiTag';
import IdentityGate from '../identity/IdentityGate';
import { WorldLink } from '../world/WorldPicker';
import { useWorldGraph } from '../world/useWorldGraph';
import { useCalendar } from '../calendar/useCalendar';
import { createRulesLabels } from '../character/labels';
import CoinPurse from '../campaign/currency/CoinPurse';
import { formatPurse } from '../campaign/currency/labels';
import QuestEditor, { type QuestDraft } from './QuestEditor';
import QuestScroll from './QuestScroll';
import QuestHome, { BoardPage, type HomeBoard, type ShopLink } from './QuestHome';
import PlacesManager, { placePath } from './PlacesManager';
import { BoardDialog, NEW_BOARD, boardDraftOf, type BoardDraft } from './BoardForm';
import { paperLabels, questPaperContent, veiledPaperContent, type PaperEntry, type PaperScope } from './QuestBoards';
import { MentionProvider, MentionText, VeilProvider, useMentionDirectory } from '../mentions/mentions';
import { Veil } from '../codex/WikiDocView';
import TextField from '../base/TextField';
import { fetchRoster, EMPTY_ROSTER, type Roster } from '../../lib/campaign/roster';
import { audienceLabel } from '../../lib/wiki/audience';
import { passagesOf } from '../../lib/textFragments';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { characterNames } from '../../lib/campaign/characterCards';
import { loadParties } from '../../lib/campaign/parties';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { defaultCurrencyBook, type CurrencyBook } from '../../lib/campaign/currency';
import { loadCampaignContext } from '../../lib/characters/campaignCheck';
import { characterContentSources } from '../../lib/campaignContent/characterContent';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { fetchUnlockRecipients } from '../../lib/campaignContent/unlocks';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { activeStages, stageName, type ConditionStage } from '../../lib/items/conditions';
import { loadConditionSettings } from '../../lib/items/conditionStore';
import { storeLootPrefill } from '../../lib/items/loot';
import { createRulesContent, type ContentSource } from '../../lib/rules/srd521/content';
import { localize } from '../../lib/srd/content';
import { formatGameDate } from '../../lib/calendar';
import { parseWorldRef, worldPath } from '../../lib/world';
import { questBoardOf } from '../../lib/quests/board';
import { EMPTY_WHEREABOUTS, placeOfCharacter } from '../../lib/world/whereabouts';
import { deleteBoard, loadPlaces, placeKeys, type Places } from '../../lib/quests/places';
import { loadShops, type OpenShop } from '../../lib/shops';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import {
  MAIN_CATEGORY,
  OPEN_QUEST_STATUSES,
  QUEST_LIMITS,
  QUEST_STATUSES,
  SIDE_CATEGORY,
  daysLeft,
  duePayments,
  hasReward,
  isReleased,
  questCategoryOf,
  questKindOf,
  questPaperOf,
  sumRewards,
  type PaidPart,
  type QuestObjective,
  type QuestPayload,
  type QuestReward,
  type QuestSettingsPayload,
  type QuestStatus,
} from '../../lib/quests/quest';
import {
  QuestRequestError,
  acceptQuest,
  deleteQuest,
  fetchAcceptances,
  fetchQuestRecipients,
  loadQuestBook,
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
  type VeiledQuest,
} from '../../lib/quests';

interface QuestsAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  records: CampaignCharacterRecord[];
  /** SRD items for reward choices and labels */
  sources: ContentSource[];
  codexHref: string | null;
  /** Distribution wizard (DM roles) */
  distributeHref: string | null;
  /** This page, for mentions of quests */
  questsHref: string;
  /** The shop page, when the shops module is on */
  shopsHref: string | null;
}

type Dictionary = TranslationDictionary;
type Labels = Dictionary['quests'];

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
  items: { ref: string; label: string }[];
  itemLabel: (ref: string) => string;
  stages: readonly ConditionStage[];
  book: CurrencyBook;
}

const FILTERS = ['open', 'finished', 'drafts', 'all'] as const;
type Filter = (typeof FILTERS)[number];

const VIEWS = ['home', 'list', 'chronicle', 'manage', 'board'] as const;
type View = (typeof VIEWS)[number];

function readView(): { view: View; board: string | null } {
  if (typeof window === 'undefined') return { view: 'home', board: null };
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  return { view: (VIEWS as readonly string[]).includes(view ?? '') ? (view as View) : 'home', board: params.get('board') };
}

const SEEN_KEY = (campaignId: string) => `realm-quests-seen:${campaignId}`;

const LIVE_TABLES = ['campaign_content', 'campaign_party_members', 'campaign_party_settings', 'campaign_quest_acceptances'] as const;

export const STATUS_ICONS: Record<QuestStatus, IconName> = {
  draft: 'pencil',
  offered: 'scroll-text',
  active: 'flag',
  completed: 'check',
  failed: 'ban',
  abandoned: 'circle-pause',
};

const OBJECTIVE_ICONS: Record<QuestObjective['state'], IconName> = { open: 'circle', done: 'check', failed: 'ban' };

export default function QuestsApp(props: QuestsAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Quests {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

function matchesFilter(quest: QuestPayload, filter: Filter): boolean {
  if (filter === 'open') return OPEN_QUEST_STATUSES.includes(quest.status);
  if (filter === 'finished') return quest.status === 'completed' || quest.status === 'failed' || quest.status === 'abandoned';
  if (filter === 'drafts') return quest.status === 'draft';
  return true;
}

function Quests(props: QuestsAppProps & { identity: Identity; dictionary: Dictionary }) {
  const { dictionary, identity, isDm } = props;
  const t = dictionary.quests;
  const [context, setContext] = useState<QuestContext | null>(null);
  const [book, setBook] = useState<QuestBook | null>(null);
  const [acceptances, setAcceptances] = useState<QuestAcceptance[]>([]);
  const [roster, setRoster] = useState<Roster>(EMPTY_ROSTER);
  const [managing, setManaging] = useState(false);
  const quests = book?.quests ?? null;
  const [recipients, setRecipients] = useState<QuestRecipients | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('quest')));
  const [editing, setEditing] = useState<{ quest: OpenQuest | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [places, setPlaces] = useState<Places | null>(null);
  /** The board dialog: a new board or a stored one to edit */
  const [boardDialog, setBoardDialog] = useState<BoardDraft | null>(null);
  const [shops, setShops] = useState<OpenShop[]>([]);
  const [route, setRoute] = useState(readView);
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(null);
  const keys = context?.keys ?? null;
  const { graph, reload: reloadGraph } = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const { calendar } = useCalendar(props.campaignId, keys, identity);
  const knownNames = useMemo(() => (context ? new Map(context.characters.map((character) => [character.id, character.name])) : undefined), [context]);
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

  // Names, items, stages and coins: loaded once
  useEffect(() => {
    let active = true;
    (async () => {
      const campaignKeys = await ensureCampaignKeys(props.campaignId, identity);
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
      const labels = createRulesLabels(dictionary, props.lang, content);
      const items = content
        .list('item')
        .map((entry) => ({ ref: entry.ref, label: labels.entry('item', entry.ref) }))
        .sort((a, b) => a.label.localeCompare(b.label, props.lang));
      if (!active) return;
      setContext({
        keys: campaignKeys,
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, props.lang, ['en']) })).sort(byName),
        characters: [...names].map(([id, name]) => ({ id, name })).sort(byName),
        memberships: own?.memberships ?? [],
        items,
        itemLabel: (ref) => labels.entry('item', ref),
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
  }, [props.campaignId, props.records, props.sources, props.lang, identity, isDm, dictionary]);

  const reload = useCallback(async () => {
    if (!keys) return;
    try {
      const [loaded, accepted, parties, people, placesLoaded, shopsLoaded] = await Promise.all([
        loadQuestBook(props.campaignId, keys, identity),
        fetchAcceptances(props.campaignId).catch(() => []),
        fetchRoster(props.campaignId).catch(() => EMPTY_ROSTER),
        isDm ? fetchQuestRecipients(props.campaignId, identity).catch(() => null) : Promise.resolve(null),
        loadPlaces(props.campaignId, keys, identity).catch(() => null),
        props.shopsHref || isDm ? loadShops(props.campaignId, keys, identity).catch(() => []) : Promise.resolve([]),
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
  }, [keys, props.campaignId, identity, isDm, props.shopsHref]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void reload(), { enabled: keys !== null, throttleMs: 1000 });

  const partyNames = useMemo(() => new Map(context?.parties.map((party) => [party.id, party.name]) ?? []), [context]);
  const characterNameMap = useMemo(() => new Map(context?.characters.map((character) => [character.id, character.name]) ?? []), [context]);
  const visible = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (quests ?? [])
      .filter((quest) => matchesFilter(quest.payload, filter))
      .filter((quest) => {
        const text = `${quest.payload.title} ${quest.payload.summary}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .sort((a, b) => QUEST_STATUSES.indexOf(a.payload.status) - QUEST_STATUSES.indexOf(b.payload.status) || a.payload.title.localeCompare(b.payload.title, props.lang));
  }, [quests, filter, query, props.lang]);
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
  const ownCharacters = useMemo(() => (context ? context.characters.filter((character) => props.records.some((record) => record.id === character.id && record.owner.id === props.userId)) : []), [context, props.records, props.userId]);
  const veiledVisible = useMemo(() => (filter === 'drafts' || filter === 'finished' ? [] : (book?.veiled ?? [])), [book, filter]);
  const groups = useMemo(() => {
    if (!settings) return [];
    return settings.categories
      .map((category) => ({
        category,
        quests: visible.filter((quest) => questCategoryOf(quest.payload, settings) === category.id),
        veiled: veiledVisible.filter((entry) => (settings.categories.some((other) => other.id === entry.payload.category) ? entry.payload.category : MAIN_CATEGORY) === category.id),
      }))
      .filter((group) => group.quests.length > 0 || group.veiled.length > 0);
  }, [settings, visible, veiledVisible]);

  useEffect(() => {
    try {
      setSeen(new Set(JSON.parse(window.localStorage.getItem(SEEN_KEY(props.campaignId)) ?? '[]') as string[]));
    } catch {
      setSeen(new Set());
    }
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
    window.history.replaceState(null, '', url);
  };

  const select = (id: string | null) => {
    setSelected(id);
    if (id && seen && !seen.has(id)) {
      const next = new Set(seen);
      next.add(id);
      setSeen(next);
      window.localStorage.setItem(SEEN_KEY(props.campaignId), JSON.stringify([...next].slice(-500)));
    }
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('quest', id);
    else url.searchParams.delete('quest');
    window.history.replaceState(null, '', url);
  };

  const save = async (draft: QuestDraft, previous: OpenQuest | null) => {
    if (!context || !recipients) return;
    setBusy(true);
    try {
      // Offered on a board shown by place: stored for the characters there
      const board = places?.boards.find((entry) => entry.id === draft.payload.board);
      const payload = { ...draft.payload };
      delete payload.place;
      if (board && board.payload.show === 'place' && board.payload.worldId && graph && places) payload.place = placeKeys(graph, places.whereabouts, recipients)(board.payload.worldId);
      const id = await saveQuest(
        { campaignId: props.campaignId, id: previous?.id ?? uuidV7(), payload, visibility: draft.visibility, notes: draft.notes, hiddenObjectives: draft.hiddenObjectives, previous, fragments: draft.fragments },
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
      showToast(err instanceof ContentRequestError && err.message ? err.message : t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  /** Quick changes from the details (status, objective states, reveal) */
  const patch = async (
    quest: OpenQuest,
    change: { payload?: Partial<QuestPayload>; hiddenObjectives?: QuestObjective[]; paid?: PaidPart[]; visibility?: QuestVisibility },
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
          fragments: storedFragments(quest),
          ...(change.paid ? { paid: change.paid } : {}),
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
  const handOut = async (quest: OpenQuest, parts: { part: PaidPart; reward: QuestReward }[], status?: QuestStatus) => {
    if (!context) return;
    const memberships = recipients?.memberships ?? context.memberships;
    const characters = rewardCharacters(quest.payload, memberships);
    const total = sumRewards(
      parts.map((entry) => entry.reward),
      characters.length,
    );
    if (!props.distributeHref || !hasReward(total)) {
      const paid = [...new Set([...(quest.secret?.payload.paid ?? []), ...parts.map((entry) => entry.part)])];
      await patch(quest, { paid, ...(status ? { payload: { status } } : {}) });
      return;
    }
    const booked = status === 'completed' || status === 'failed' || status === 'abandoned' || status === 'active' ? status : undefined;
    storeLootPrefill(props.campaignId, {
      booking: { kind: 'quest', questId: quest.id, parts: parts.map((entry) => entry.part), ...(booked ? { status: booked } : {}) },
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
      showToast(code === 'quest_accepted' ? t.acceptance.taken : code === 'not_party_leader' ? t.acceptance.notLeader : t.acceptance.failed, 'danger');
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
    if (!context || !book) return;
    setBusy(true);
    try {
      await saveQuestSettings(props.campaignId, next, book.settingsHandle, context.keys, identity);
      showToast(t.categoryManager.saved);
      setManaging(false);
      await reload();
    } catch (err) {
      console.error('[quests] Saving the categories failed:', err);
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const complete = async (quest: OpenQuest) => {
    const paid = new Set(quest.secret?.payload.paid ?? []);
    await handOut(quest, paid.has('final') ? [] : [{ part: 'final', reward: quest.payload.reward }], 'completed');
  };

  const remove = async (quest: OpenQuest) => {
    setBusy(true);
    try {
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
  const labels = useMemo(() => paperLabels(b), [b]);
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
      isNew: (id) => seen !== null && !seen.has(id),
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
    const finished = all.filter((quest) => quest.payload.status === 'completed' || quest.payload.status === 'failed' || quest.payload.status === 'abandoned');
    const categoryOf = (quest: OpenQuest) => categoryName(questCategoryOf(quest.payload, book.settings));
    const makeBoard = (id: string, name: string, worldId: string | null, show: HomeBoard['show']): HomeBoard => {
      const quests = onBoards.filter((quest) => boardOf(quest) === id);
      const veils = id === veilBoard ? book.veiled : [];
      return {
        id,
        name,
        place: placePath(graph, worldId),
        show,
        here: worldId !== null && here.has(worldId),
        papers: [...quests.map(entry), ...veils.map((veil) => ({ id: veil.id, content: veiledPaperContent(veil, b), label: t.veiledQuest, onOpen: () => select(veil.questId) }))],
        categories: Object.fromEntries(quests.map((quest) => [quest.id, categoryOf(quest)])),
        fresh: quests.filter((quest) => quest.payload.status === 'offered' && seen !== null && !seen.has(quest.id)).length,
      };
    };
    // Veiled quests (the reader knows one exists, nothing more) hang on the first board shown,
    // or lie in the bag while there is none
    const stored = [...(places?.boards ?? [])].sort((x, y) => Number(x.payload.show === 'hidden') - Number(y.payload.show === 'hidden'));
    const veilBoard = stored[0]?.id ?? null;
    const boards = stored
      .map((board) => makeBoard(board.id, board.payload.name, board.payload.worldId, board.payload.show))
      .sort((x, y) => Number(y.here) - Number(x.here) || Number(x.show === 'hidden') - Number(y.show === 'hidden'));
    // Whose bag it is: the reader's party, or the character without one
    const owners = [
      ...new Set(
        ownCharacters.map((character) => {
          const party = memberships.find((row) => row.characterId === character.id && row.status === 'active')?.partyId;
          return party ? (partyNames.get(party) ?? t.unknown) : character.name;
        }),
      ),
    ];
    const placeName = (id: string | null | undefined) => (id ? (graph?.byId.get(id)?.payload.title ?? null) : null);
    const shopLinks: ShopLink[] = shops
      .filter((shop) => shop.payload.worldId !== null && here.has(shop.payload.worldId) && (isDm || shop.payload.open))
      .map((shop) => ({ id: shop.id, name: shop.payload.name, detail: placePath(graph, shop.payload.worldId) ?? '', href: props.shopsHref ? `${props.shopsHref}?shop=${shop.id}` : null }));
    const firstPlace = placeName(readerPlaces[0]);
    const offered = boards.reduce((sum, board) => sum + board.papers.length, 0);
    const looseVeils = veilBoard === null ? book.veiled.map((veil) => ({ id: veil.id, content: veiledPaperContent(veil, b), label: t.veiledQuest, onOpen: () => select(veil.questId) })) : [];
    return {
      bag: [...bag.map(entry), ...looseVeils],
      bagTitle: owners.length === 1 && !isDm ? formatMessage(b.bagOf, { name: owners[0] }) : b.bag,
      boards,
      finished: finished.map(entry),
      shops: shopLinks,
      shopsTitle: firstPlace && new Set(readerPlaces).size === 1 ? formatMessage(b.shopsAt, { place: firstPlace }) : b.shopsNear,
      summary: isDm
        ? formatMessage(b.summaryDm, { bag: bag.length, offered: all.filter((quest) => quest.payload.status === 'offered').length, drafts: all.filter((quest) => quest.payload.status === 'draft').length })
        : formatMessage(b.summary, { bag: bag.length, offered }),
      noticeCount: (boardId: string) => onBoards.filter((quest) => boardOf(quest) === boardId).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- select only writes state and the URL
  }, [context, book, places, shops, acceptances, memberships, ownCharacters, isDm, graph, calendar, dictionary, props.lang, props.shopsHref, categoryName, characterNameMap, partyNames, seen, b, t]);

  if (failed && !quests) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!context || !quests) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  if (editing) {
    return (
      <MentionProvider value={mentions}>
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
        onCancel={() => setEditing(null)}
        onSave={(draft) => void save(draft, editing.quest)}
        boards={(places?.boards ?? []).map((board) => ({ id: board.id, name: board.payload.name }))}
        newBoard={{ whereabouts: places?.whereabouts ?? EMPTY_WHEREABOUTS, recipients, onCreated: reload }}
      />
      </MentionProvider>
    );
  }

  const filters = FILTERS.filter((value) => isDm || value !== 'drafts');
  const details = (
    <>
      {current ? (
        <QuestDetails
          quest={current}
          t={t}
          dictionary={dictionary}
          lang={props.lang}
          isDm={isDm}
          context={context}
          graph={graph}
          calendar={calendar?.payload ?? null}
          codexHref={props.codexHref}
          partyNames={partyNames}
          characterNames={characterNameMap}
          busy={busy || (isDm && !recipients)}
          canDistribute={props.distributeHref !== null}
          onEdit={() => setEditing({ quest: current })}
          onRemoveAi={() => patch(current, { payload: { ai: false } })}
          onPatch={(change) => void patch(current, change)}
          onComplete={() => void complete(current)}
          onDelete={() => void remove(current)}
          categoryName={categoryName}
          acceptance={acceptances.find((entry) => entry.questId === current.id) ?? null}
          roster={roster}
          memberships={recipients?.memberships ?? context.memberships}
          ownCharacters={ownCharacters}
          onRelease={() => void release(current)}
          onAccept={(characterId, partyId) => void accept(current, characterId, partyId)}
          onWithdraw={(acceptance) => void withdraw(current, acceptance)}
          onHandOut={(parts) => void handOut(current, parts)}
        />
      ) : currentVeil ? (
        <VeiledDetails entry={currentVeil} t={t} dictionary={dictionary} categoryName={categoryName} />
      ) : null}
    </>
  );
  const views: View[] = isDm ? ['home', 'list', 'chronicle', 'manage'] : ['home', 'list', 'chronicle'];
  const shownView = route.view === 'board' ? 'home' : route.view;
  const editBoard = (id: string) => {
    const board = places?.boards.find((entry) => entry.id === id);
    if (board) setBoardDialog(boardDraftOf(board));
  };
  const removeBoard = async (id: string) => {
    const board = places?.boards.find((entry) => entry.id === id);
    if (!board) return;
    try {
      await deleteBoard(props.campaignId, board);
      showToast(dictionary.quests.boards.boardDeleted);
      await reload();
    } catch (err) {
      console.error('[quests] Deleting a board failed:', err);
      showToast(dictionary.quests.boards.saveFailed, 'danger');
    }
  };
  const openBoard = route.view === 'board' ? overview?.boards.find((board) => board.id === route.board) : undefined;
  // Nothing at all yet: one stage with the main button in place of the list, or of an overview without boards and shops
  const noQuests = quests.length === 0 && (book?.veiled.length ?? 0) === 0;
  const onStage = noQuests && (route.view === 'list' || (shownView === 'home' && !!overview && overview.boards.length === 0 && overview.shops.length === 0));
  const toolbar = (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <SegmentedControl label={b.viewLabel} value={shownView} onChange={(view) => go(view)} options={views.map((value) => ({ value, label: b.views[value as Exclude<View, 'board'>] }))} />
      {isDm && !onStage && (
        <Button variant="primary" icon="plus" onClick={() => setEditing({ quest: null })} className="ml-auto">
          {t.create}
        </Button>
      )}
    </div>
  );

  const boardDialogView = isDm && keys && (
    <BoardDialog
      open={boardDialog !== null}
      initial={boardDialog ?? undefined}
      campaignId={props.campaignId}
      dictionary={dictionary}
      keys={keys}
      identity={identity}
      graph={graph}
      reloadGraph={reloadGraph}
      whereabouts={places?.whereabouts ?? EMPTY_WHEREABOUTS}
      recipients={recipients}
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
        <EmptyArt
          size="stage"
          art="empty-quests"
          title={isDm ? t.emptyPage.title : t.emptyPage.playerTitle}
          action={
            isDm && (
              <>
                <Button variant="primary" icon="plus" onClick={() => setEditing({ quest: null })}>
                  {t.emptyPage.action}
                </Button>
                {keys && shownView === 'home' && (
                  <Button variant="secondary" icon="plus" onClick={() => setBoardDialog(NEW_BOARD)}>
                    {b.createBoard}
                  </Button>
                )}
              </>
            )
          }
        >
          {isDm ? t.emptyPage.text : t.emptyPage.playerText}
        </EmptyArt>
        {boardDialogView}
      </>
    );
  }

  if (route.view !== 'list') {
    return (
      <MentionProvider value={mentions}>
        {toolbar}
        {route.view === 'manage' && isDm && places && keys ? (
          <PlacesManager
            campaignId={props.campaignId}
            dictionary={dictionary}
            keys={keys}
            identity={identity}
            graph={graph}
            reloadGraph={reloadGraph}
            places={places}
            shops={shops}
            recipients={recipients}
            parties={context.parties}
            characters={context.characters}
            noticeCount={overview?.noticeCount ?? (() => 0)}
            onChanged={reload}
          />
        ) : route.view === 'chronicle' && overview ? (
          <BoardPage
            board={{ id: 'chronicle', name: b.chronicleTitle, place: null, show: 'always', here: false, papers: overview.finished, categories: {}, fresh: 0 }}
            b={b}
            labels={labels}
            hint={overview.finished.length === 0 ? b.chronicleEmpty : b.chronicleHint}
            onBack={() => go('home')}
          />
        ) : openBoard ? (
          <BoardPage board={openBoard} b={b} labels={labels} onBack={() => go('home')} />
        ) : overview ? (
          <QuestHome
            b={b}
            labels={labels}
            isDm={isDm}
            summary={overview.summary}
            bagTitle={overview.bagTitle}
            bag={overview.bag}
            finished={overview.finished.length}
            onChronicle={() => go('chronicle')}
            boards={overview.boards}
            onOpenBoard={(id) => go('board', id)}
            onCreateBoard={isDm && keys ? () => setBoardDialog(NEW_BOARD) : undefined}
            boardActions={isDm && keys ? { onEdit: editBoard, onDelete: removeBoard } : undefined}
            shopsTitle={overview.shopsTitle}
            shops={overview.shops}
          />
        ) : (
          <p className="text-sm text-fg-muted">{t.loading}</p>
        )}
        <QuestScroll
          open={Boolean(current || currentVeil)}
          id={current?.id ?? currentVeil?.questId ?? null}
          title={current?.payload.title ?? t.veiledQuest}
          paper={current ? questPaperOf(current.payload) : 'sealed'}
          image={current?.payload.image}
          onClose={() => select(null)}
          closeLabel={dictionary.ui.close}
        >
          {details}
        </QuestScroll>
        {boardDialogView}
      </MentionProvider>
    );
  }

  return (
    <MentionProvider value={mentions}>
    {toolbar}
    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section className="space-y-3" aria-label={t.listLabel}>
        <div className="flex flex-wrap items-center gap-2">
          <SearchField value={query} onChange={setQuery} placeholder={t.search} label={t.search} clearLabel={t.clearSearch} hideLabel className="min-w-0 flex-1" />
        </div>
        <SegmentedControl label={t.filterLabel} value={filter} onChange={setFilter} options={filters.map((value) => ({ value, label: t.filters[value] }))} />
        {isDm && (
          <Button variant="ghost" size="sm" icon="tags" onClick={() => setManaging((open) => !open)} aria-expanded={managing}>
            {t.categoryManager.open}
          </Button>
        )}
        {managing && settings && <CategoryManager settings={settings} t={t} categoryName={categoryName} busy={busy} onSave={(next) => void saveCategories(next)} onCancel={() => setManaging(false)} />}
        {groups.length === 0 ? (
          <p className="rounded-lg border border-line-subtle bg-surface p-4 text-sm text-fg-muted">{t.noMatches}</p>
        ) : (
          groups.map((group) => (
            <div key={group.category.id} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">{categoryName(group.category.id)}</h3>
              <ul className="space-y-2">
                {group.quests.map((quest) => (
                  <li key={quest.id}>
                    <button
                      type="button"
                      onClick={() => select(quest.id)}
                      aria-current={quest.id === selected ? 'true' : undefined}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${quest.id === selected ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface hover:bg-surface-hover'}`}
                    >
                      <span className="flex items-start gap-2">
                        <Icon name={STATUS_ICONS[quest.payload.status]} className="mt-0.5 text-fg-muted" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-heading">{quest.payload.title}</span>
                          {quest.payload.summary && <span className="block truncate text-xs text-fg-secondary">{quest.payload.summary}</span>}
                          <span className="mt-1 block text-2xs text-fg-muted">
                            {t.statuses[quest.payload.status]} · {t.kinds[questKindOf(quest.payload)]}
                          </span>
                        </span>
                        {isDm && !isReleased(quest.payload, quest.visibility) && <Tag variant="neutral">{t.notReleased}</Tag>}
                      </span>
                    </button>
                  </li>
                ))}
                {group.veiled.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => select(entry.questId)}
                      aria-current={entry.questId === selected ? 'true' : undefined}
                      className={`w-full rounded-lg border border-dashed p-3 text-left transition-colors ${entry.questId === selected ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface hover:bg-surface-hover'}`}
                    >
                      <span className="flex items-start gap-2">
                        <Icon name="eye-off" className="mt-0.5 text-fg-muted" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-fg-secondary">{t.veiledQuest}</span>
                          {entry.payload.hint && <span className="block truncate text-xs text-fg-muted">{entry.payload.hint}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      <section aria-live="polite">
        {current || currentVeil ? details : <p className="rounded-lg border border-line-subtle bg-surface p-6 text-sm text-fg-muted">{t.pickHint}</p>}
      </section>
    </div>
    </MentionProvider>
  );
}

interface DetailsProps {
  quest: OpenQuest;
  t: Labels;
  dictionary: Dictionary;
  lang: Locale;
  isDm: boolean;
  context: QuestContext;
  graph: ReturnType<typeof useWorldGraph>['graph'];
  calendar: import('../../lib/calendar').CalendarPayload | null;
  codexHref: string | null;
  partyNames: ReadonlyMap<string, string>;
  characterNames: ReadonlyMap<string, string>;
  busy: boolean;
  canDistribute: boolean;
  onEdit: () => void;
  /** DM roles: stores the quest without its AI mark */
  onRemoveAi: () => Promise<boolean>;
  onPatch: (change: { payload?: Partial<QuestPayload>; hiddenObjectives?: QuestObjective[] }) => void;
  onComplete: () => void;
  onDelete: () => void;
  categoryName: (id: string) => string;
  acceptance: QuestAcceptance | null;
  roster: Roster;
  memberships: QuestRecipients['memberships'];
  /** The reader's own characters in the campaign */
  ownCharacters: NamedOption[];
  onRelease: () => void;
  onAccept: (characterId: string | null, partyId: string | null) => void;
  onWithdraw: (acceptance: QuestAcceptance) => void;
  onHandOut: (parts: { part: PaidPart; reward: QuestReward }[]) => void;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">{title}</h3>
      {children}
    </div>
  );
}

function QuestDetails(props: DetailsProps) {
  const { quest, t, dictionary, isDm, context } = props;
  const payload = quest.payload;
  const unknown = t.unknown;
  const nameOfParty = (id: string) => props.partyNames.get(id) ?? unknown;
  const nameOfCharacter = (id: string) => props.characterNames.get(id) ?? unknown;
  const hidden = quest.secret?.payload.objectives ?? [];
  const left = daysLeft(props.calendar, props.calendar?.current ?? null, payload.deadline);
  const stageLabel = (id: string | undefined) => {
    const stage = id ? context.stages.find((entry) => entry.id === id) : undefined;
    return stage ? stageName(stage, dictionary.itemConditions.stages) : null;
  };
  const involvedName = (entry: QuestPayload['involved'][number]) => {
    if (entry.ref?.startsWith('party:')) return nameOfParty(entry.ref.slice(6));
    const worldId = parseWorldRef(entry.ref);
    if (worldId) return props.graph?.byId.get(worldId)?.payload.title ?? (entry.name || unknown);
    return entry.name || unknown;
  };
  const cycle = (objective: QuestObjective): QuestObjective => ({ ...objective, state: objective.state === 'open' ? 'done' : objective.state === 'done' ? 'failed' : 'open' });
  const audience = payload.audience
    ? [...(payload.audience === 'gm' ? [] : payload.audience.split(' ').map((token) => (token.startsWith('p:') ? nameOfParty(token.slice(2)) : nameOfCharacter(token.slice(2)))))].join(', ')
    : null;
  const released = isReleased(payload, quest.visibility);
  const kind = questKindOf(payload);
  const due = isDm ? duePayments(payload, quest.secret?.payload ?? null, props.acceptance !== null) : [];
  const paid = new Set(quest.secret?.payload.paid ?? []);
  const names = { parties: props.partyNames, characters: props.characterNames };
  const veilScope = useMemo(
    () => ({
      passages: passagesOf(quest.fragments),
      hints: payload.veils,
      veilLabel: dictionary.secretPassages.veilLabel,
      secretTitle: (id: string) => {
        const fragment = quest.fragments.find((entry) => entry.id === id);
        return fragment ? formatMessage(dictionary.secretPassages.onlyFor, { audience: audienceLabel(fragment.payload.audience, names, { dmOnly: dictionary.codex.audience.dmOnly, unknown }) }) : undefined;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts are fixed for the page
    [quest.fragments, payload.veils, dictionary, props.partyNames, props.characterNames],
  );
  const rewardLines = (reward: QuestReward) => {
    const line = [
      ...(reward.xp > 0 ? [formatMessage(t.rewardXp, { xp: reward.xp.toLocaleString(props.lang) })] : []),
      ...(Object.keys(reward.coins).length > 0 ? [formatPurse(reward.coins, context.book, dictionary.currencies, props.lang)] : []),
      ...reward.items.map((item) => {
        const stage = stageLabel(item.condition);
        return `${item.quantity > 1 ? `${item.quantity} x ` : ''}${context.itemLabel(item.ref)}${stage ? ` (${stage})` : ''}`;
      }),
    ].join(', ');
    return reward.share === 'each' && line ? formatMessage(t.rewardEach, { reward: line }) : line;
  };

  return (
    <article className="space-y-5 rounded-lg border border-line-subtle bg-surface p-5">
      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-serif text-xl font-bold text-heading">{payload.title}</h2>
            <AiTag lang={props.lang} marked={payload.ai} onRemove={isDm ? props.onRemoveAi : undefined} />
          </div>
          {isDm && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" icon="pencil" onClick={props.onEdit} disabled={props.busy}>
                {t.edit}
              </Button>
              <ConfirmButton variant="danger" size="sm" icon="trash" confirmLabel={t.confirmDelete} onConfirm={props.onDelete} disabled={props.busy}>
                {t.delete}
              </ConfirmButton>
            </div>
          )}
        </div>
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
          <Icon name={STATUS_ICONS[payload.status]} />
          {t.statuses[payload.status]}
          {left !== null && (payload.status === 'offered' || payload.status === 'active') && (
            <Tag variant={left < 0 ? 'danger' : left <= 3 ? 'warning' : 'neutral'}>{left < 0 ? t.overdue : formatMessage(t.daysLeft, { count: left })}</Tag>
          )}
        </p>
        <p className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
          <span>{t.kinds[kind]}</span>
          <span>·</span>
          <span>{props.categoryName(payload.category ?? MAIN_CATEGORY)}</span>
          {isDm && !released && <Tag variant="warning">{t.notReleased}</Tag>}
        </p>
        {isDm && (
          <p className="text-2xs text-fg-muted">
            {!released
              ? t.notReleasedHint
              : quest.visibility === 'party'
                ? t.visibleAll
                : quest.visibility === 'selected' && audience
                  ? formatMessage(t.visibleTo, { names: audience })
                  : t.visibleDm}
            {released && payload.veil ? ` ${t.veiledForOthers}` : ''}
          </p>
        )}
        {isDm && !released && (
          <Button variant="primary" size="sm" icon="send" onClick={props.onRelease} disabled={props.busy}>
            {t.release}
          </Button>
        )}
      </header>

      {isDm && (
        <div className="flex flex-wrap items-end gap-3 rounded-md border border-line-subtle bg-surface-sunken p-3">
          <SelectField
            label={t.statusLabel}
            value={payload.status}
            onChange={(status) => props.onPatch({ payload: { status } })}
            options={QUEST_STATUSES.map((status) => ({ value: status, label: t.statuses[status] }))}
            disabled={props.busy}
          />
          {payload.status !== 'completed' && (
            <Button variant="primary" icon="check" onClick={props.onComplete} disabled={props.busy}>
              {props.canDistribute && hasReward(payload.reward) ? t.completeDistribute : t.complete}
            </Button>
          )}
        </div>
      )}

      {payload.summary && <p className="text-sm font-medium text-fg">{payload.summary}</p>}
      {payload.text && (
        <VeilProvider value={veilScope}>
          <MentionText text={payload.text} className="text-sm text-fg" />
        </VeilProvider>
      )}

      {released && (payload.status === 'offered' || props.acceptance) && (
        <Acceptance
          quest={quest}
          t={t}
          isDm={isDm}
          busy={props.busy}
          acceptance={props.acceptance}
          roster={props.roster}
          memberships={props.memberships}
          ownCharacters={props.ownCharacters}
          parties={context.parties}
          nameOfParty={nameOfParty}
          nameOfCharacter={nameOfCharacter}
          onAccept={props.onAccept}
          onWithdraw={props.onWithdraw}
        />
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        {(payload.origin.worldId || payload.origin.text) && (
          <Section title={t.origin}>
            <p className="text-sm">
              {payload.origin.worldId ? <WorldLink graph={props.graph} id={payload.origin.worldId} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} /> : null}
              {payload.origin.text && <span className="block text-fg-secondary">{payload.origin.text}</span>}
            </p>
          </Section>
        )}
        {(payload.contractors.parties.length > 0 || payload.contractors.characters.length > 0) && (
          <Section title={t.contractors}>
            <ul className="space-y-1 text-sm text-fg">
              {payload.contractors.parties.map((id) => (
                <li key={id} className="flex items-center gap-2">
                  <Icon name="users" className="text-fg-muted" />
                  {nameOfParty(id)}
                </li>
              ))}
              {payload.contractors.characters.map((id) => (
                <li key={id} className="flex items-center gap-2">
                  <Icon name="user" className="text-fg-muted" />
                  {nameOfCharacter(id)}
                </li>
              ))}
            </ul>
          </Section>
        )}
        {payload.involved.length > 0 && (
          <Section title={t.involved}>
            <ul className="space-y-1 text-sm text-fg">
              {payload.involved.map((entry, index) => (
                <li key={`${entry.ref ?? entry.name}-${index}`} className="flex items-center gap-2">
                  <Icon name={entry.role === 'rival' ? 'swords' : 'heart-handshake'} className="text-fg-muted" />
                  <span>{involvedName(entry)}</span>
                  <span className="text-2xs text-fg-muted">{t.roles[entry.role]}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {payload.deadline && props.calendar && (
          <Section title={t.deadline}>
            <p className="text-sm text-fg">{formatGameDate(props.calendar, payload.deadline, dictionary.calendar.formats)}</p>
          </Section>
        )}
      </div>

      {(payload.objectives.length > 0 || (isDm && hidden.length > 0)) && (
        <Section title={t.objectives}>
          <ul className="space-y-1">
            {payload.objectives.map((objective) => (
              <li key={objective.id} className="flex items-start gap-2 text-sm">
                {isDm ? (
                  <button
                    type="button"
                    className="mt-0.5 text-fg-muted hover:text-accent"
                    aria-label={formatMessage(t.objectiveCycle, { state: t.objectiveStates[objective.state] })}
                    title={t.objectiveStates[objective.state]}
                    disabled={props.busy}
                    onClick={() => props.onPatch({ payload: { objectives: payload.objectives.map((entry) => (entry.id === objective.id ? cycle(entry) : entry)) } })}
                  >
                    <Icon name={OBJECTIVE_ICONS[objective.state]} />
                  </button>
                ) : (
                  <Icon name={OBJECTIVE_ICONS[objective.state]} className="mt-0.5 text-fg-muted" aria-label={t.objectiveStates[objective.state]} />
                )}
                <span className="min-w-0 flex-1">
                  <span className={objective.state === 'open' ? 'text-fg' : 'text-fg-muted line-through'}>{objective.text}</span>
                  {objective.reward && (
                    <span className="block text-2xs text-fg-muted">
                      {formatMessage(t.partialReward, { reward: rewardLines(objective.reward) })}
                      {isDm && paid.has(objective.id) ? ` · ${t.handedOut}` : ''}
                    </span>
                  )}
                </span>
              </li>
            ))}
            {isDm &&
              hidden.map((objective) => (
                <li key={objective.id} className="flex flex-wrap items-start gap-2 text-sm">
                  <Icon name="eye-off" className="mt-0.5 text-fg-faint" aria-label={t.hiddenObjective} />
                  <span className="flex-1 text-fg-secondary">{objective.text}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="eye"
                    disabled={props.busy}
                    onClick={() => props.onPatch({ payload: { objectives: [...payload.objectives, objective] }, hiddenObjectives: hidden.filter((entry) => entry.id !== objective.id) })}
                  >
                    {t.reveal}
                  </Button>
                </li>
              ))}
          </ul>
        </Section>
      )}

      {payload.advance && (
        <Section title={t.advance}>
          <p className="text-sm text-fg">
            {rewardLines(payload.advance)}
            {isDm && paid.has('advance') ? <span className="text-2xs text-fg-muted"> · {t.handedOut}</span> : null}
          </p>
          <p className="text-2xs text-fg-muted">{t.advanceHint}</p>
        </Section>
      )}

      {isDm && due.length > 0 && props.canDistribute && (
        <div className="space-y-2 rounded-md border border-line-gold bg-surface-sunken p-3">
          <p className="text-sm font-medium text-fg">{t.dueTitle}</p>
          <ul className="space-y-1 text-xs text-fg-secondary">
            {due.map((entry) => (
              <li key={entry.part}>
                {entry.part === 'advance' ? t.advance : formatMessage(t.dueObjective, { objective: entry.objective?.text ?? '' })}: {rewardLines(entry.reward)}
              </li>
            ))}
          </ul>
          <Button variant="primary" size="sm" icon="coins" onClick={() => props.onHandOut(due)} disabled={props.busy}>
            {t.handOut}
          </Button>
        </div>
      )}

      {(hasReward(payload.reward) || payload.reward.text) && (
        <Section title={t.reward}>
          <ul className="space-y-1 text-sm text-fg">
            {payload.reward.share === 'each' && hasReward(payload.reward) && <li className="text-xs font-medium text-fg-secondary">{dictionary.quests.form.shareEachHint}</li>}
            {payload.reward.xp > 0 && <li>{formatMessage(t.rewardXp, { xp: payload.reward.xp.toLocaleString(props.lang) })}</li>}
            {Object.keys(payload.reward.coins).length > 0 && (
              <li>
                <CoinPurse purse={payload.reward.coins} book={context.book} labels={dictionary.currencies} lang={props.lang} />
              </li>
            )}
            {payload.reward.items.map((item, index) => {
              const stage = stageLabel(item.condition);
              return (
                <li key={`${item.ref}-${index}`}>
                  {item.quantity > 1 ? `${item.quantity} x ` : ''}
                  {context.itemLabel(item.ref)}
                  {stage ? ` (${stage})` : ''}
                </li>
              );
            })}
            {payload.reward.text && <li className="whitespace-pre-line text-fg-secondary">{payload.reward.text}</li>}
          </ul>
        </Section>
      )}

      {isDm && quest.secret?.payload.notes && (
        <Section title={t.notes}>
          <p className="whitespace-pre-line rounded-md border border-line-subtle bg-surface-sunken p-3 text-sm text-fg-secondary">{quest.secret.payload.notes}</p>
        </Section>
      )}
    </article>
  );
}

function Acceptance(props: {
  quest: OpenQuest;
  t: Labels;
  isDm: boolean;
  busy: boolean;
  acceptance: QuestAcceptance | null;
  roster: Roster;
  memberships: QuestRecipients['memberships'];
  ownCharacters: NamedOption[];
  parties: NamedOption[];
  nameOfParty: (id: string) => string;
  nameOfCharacter: (id: string) => string;
  onAccept: (characterId: string | null, partyId: string | null) => void;
  onWithdraw: (acceptance: QuestAcceptance) => void;
}) {
  const { t, acceptance, isDm } = props;
  const a = t.acceptance;
  const kind = questKindOf(props.quest.payload);
  // Parties the reader may accept for: their character leads it or is its deputy
  const leading = useMemo(() => {
    const own = new Set(props.ownCharacters.map((character) => character.id));
    return props.roster.settings.flatMap((settings) => {
      const actor = [settings.leaderCharacterId, settings.deputyCharacterId].find((id) => id && own.has(id) && props.memberships.some((row) => row.partyId === settings.partyId && row.characterId === id && row.status === 'active'));
      return actor ? [{ partyId: settings.partyId, characterId: actor }] : [];
    });
  }, [props.ownCharacters, props.roster, props.memberships]);
  const choices = kind === 'single' ? (isDm ? props.ownCharacters.length > 0 ? props.ownCharacters : [] : props.ownCharacters) : [];
  const [character, setCharacter] = useState(choices[0]?.id ?? '');
  const partyChoices = kind === 'party' ? (isDm ? props.parties.map((party) => ({ partyId: party.id, characterId: null as string | null })) : leading) : [];
  const [party, setParty] = useState(partyChoices[0]?.partyId ?? '');

  if (acceptance) {
    const who = acceptance.partyId
      ? formatMessage(a.byParty, { party: props.nameOfParty(acceptance.partyId), character: acceptance.characterId ? props.nameOfCharacter(acceptance.characterId) : a.dm })
      : formatMessage(a.byCharacter, { character: acceptance.characterId ? props.nameOfCharacter(acceptance.characterId) : a.dm });
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3">
        <p className="flex items-center gap-2 text-sm text-fg">
          <Icon name="handshake" className="text-accent" />
          {who}
        </p>
        {isDm && (
          <ConfirmButton variant="ghost" size="sm" icon="undo" confirmLabel={a.withdrawConfirm} onConfirm={() => props.onWithdraw(acceptance)} disabled={props.busy}>
            {a.withdraw}
          </ConfirmButton>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-md border border-line-subtle bg-surface-sunken p-3">
      <p className="text-xs text-fg-secondary">{kind === 'single' ? a.singleHint : a.partyHint}</p>
      {kind === 'single' && choices.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          {choices.length > 1 && <SelectField label={a.character} value={character} onChange={setCharacter} options={choices.map((entry) => ({ value: entry.id, label: entry.name }))} />}
          <Button variant="primary" size="sm" icon="handshake" onClick={() => props.onAccept(character || choices[0].id, null)} disabled={props.busy}>
            {choices.length === 1 ? formatMessage(a.acceptAs, { character: choices[0].name }) : a.accept}
          </Button>
        </div>
      )}
      {kind === 'party' && partyChoices.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          {partyChoices.length > 1 && <SelectField label={a.party} value={party} onChange={setParty} options={partyChoices.map((entry) => ({ value: entry.partyId, label: props.nameOfParty(entry.partyId) }))} />}
          <Button
            variant="primary"
            size="sm"
            icon="handshake"
            onClick={() => {
              const chosen = partyChoices.find((entry) => entry.partyId === party) ?? partyChoices[0];
              props.onAccept(chosen.characterId, chosen.partyId);
            }}
            disabled={props.busy}
          >
            {partyChoices.length === 1 ? formatMessage(a.acceptFor, { party: props.nameOfParty(partyChoices[0].partyId) }) : a.accept}
          </Button>
        </div>
      )}
      {((kind === 'single' && choices.length === 0) || (kind === 'party' && partyChoices.length === 0)) && <p className="text-2xs text-fg-muted">{kind === 'single' ? a.noCharacter : a.noLead}</p>}
    </div>
  );
}

function VeiledDetails({ entry, t, dictionary, categoryName }: { entry: VeiledQuest; t: Labels; dictionary: Dictionary; categoryName: (id: string) => string }) {
  return (
    <article className="space-y-4 rounded-lg border border-dashed border-line-subtle bg-surface p-5">
      <h2 className="flex items-center gap-2 font-serif text-xl font-bold text-fg-secondary">
        <Icon name="eye-off" />
        {t.veiledQuest}
      </h2>
      <p className="text-2xs text-fg-muted">
        {t.kinds[entry.payload.kind]} · {categoryName(entry.payload.category)}
      </p>
      <Veil size={4} block seed={entry.questId} hint={entry.payload.hint || undefined} label={dictionary.secretPassages.veilLabel} />
      <p className="text-xs text-fg-muted">{t.veiledHint}</p>
    </article>
  );
}

function CategoryManager({ settings, t, categoryName, busy, onSave, onCancel }: { settings: QuestSettingsPayload; t: Labels; categoryName: (id: string) => string; busy: boolean; onSave: (next: QuestSettingsPayload) => void; onCancel: () => void }) {
  const c = t.categoryManager;
  const [rows, setRows] = useState(() => settings.categories.map((category) => ({ id: category.id, name: category.name || categoryName(category.id) })));
  const builtIn = (id: string) => id === MAIN_CATEGORY || id === SIDE_CATEGORY;
  const save = () => {
    const categories = rows
      .filter((row) => row.name.trim() || builtIn(row.id))
      .map((row) => {
        const name = row.name.trim().slice(0, QUEST_LIMITS.categoryName);
        // Built-in names stay translated until renamed
        return { id: row.id, name: builtIn(row.id) && (!name || name === categoryName(row.id)) && !settings.categories.find((entry) => entry.id === row.id)?.name ? '' : name };
      });
    onSave({ v: 1, categories });
  };
  return (
    <div className="space-y-3 rounded-lg border border-line-subtle bg-surface p-3">
      <p className="text-2xs text-fg-muted">{c.hint}</p>
      {rows.map((row) => (
        <div key={row.id} className="flex items-end gap-2">
          <TextField label={row.id === MAIN_CATEGORY ? c.main : c.name} value={row.name} onChange={(name) => setRows((list) => list.map((entry) => (entry.id === row.id ? { ...entry, name } : entry)))} maxLength={QUEST_LIMITS.categoryName} className="min-w-0 flex-1" />
          {row.id !== MAIN_CATEGORY && <Button type="button" variant="ghost" icon="trash" aria-label={c.remove} onClick={() => setRows((list) => list.filter((entry) => entry.id !== row.id))} />}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {rows.length < QUEST_LIMITS.categories && (
          <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setRows((list) => [...list, { id: uuidV7(), name: '' }])}>
            {c.add}
          </Button>
        )}
        <Button type="button" variant="primary" size="sm" icon="save" onClick={save} busy={busy}>
          {c.save}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {c.cancel}
        </Button>
      </div>
      <p className="text-2xs text-fg-muted">{c.removeHint}</p>
    </div>
  );
}

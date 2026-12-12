/**
 * Quests (phase Q, plan 20261212_plan_alpha_launch section 14): the quest
 * list of a campaign with details, and the DM editor. DM roles write and set
 * the status; every member reads the quests shared with them. Completing a
 * quest opens the distribution wizard with the reward and the contractors.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon, { type IconName } from '../base/Icon';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import IdentityGate from '../identity/IdentityGate';
import { WorldLink } from '../world/WorldPicker';
import { useWorldGraph } from '../world/useWorldGraph';
import { useCalendar } from '../calendar/useCalendar';
import { createRulesLabels } from '../character/labels';
import { formatPurse } from '../campaign/currency/labels';
import QuestEditor, { type QuestDraft } from './QuestEditor';
import { MentionProvider, MentionText, useMentionDirectory } from '../mentions/mentions';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { characterNames } from '../../lib/campaign/characterCards';
import { loadParties } from '../../lib/campaign/parties';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { STANDARD_CURRENCY, coinKey, defaultCurrencyBook, type CurrencyBook } from '../../lib/campaign/currency';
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
import { parseWorldRef } from '../../lib/world';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { OPEN_QUEST_STATUSES, QUEST_STATUSES, daysLeft, hasReward, type QuestObjective, type QuestPayload, type QuestStatus } from '../../lib/quests/quest';
import { deleteQuest, fetchQuestRecipients, loadQuests, rewardCharacters, saveQuest, type OpenQuest, type QuestRecipients } from '../../lib/quests';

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

const LIVE_TABLES = ['campaign_content', 'campaign_party_members'] as const;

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
  const [quests, setQuests] = useState<OpenQuest[] | null>(null);
  const [recipients, setRecipients] = useState<QuestRecipients | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('quest')));
  const [editing, setEditing] = useState<{ quest: OpenQuest | null } | null>(null);
  const [busy, setBusy] = useState(false);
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
      const [loaded, people] = await Promise.all([loadQuests(props.campaignId, keys, identity), isDm ? fetchQuestRecipients(props.campaignId, identity).catch(() => null) : Promise.resolve(null)]);
      setQuests(loaded);
      if (people) setRecipients(people);
      setFailed(false);
    } catch (err) {
      console.error('[quests] Loading the quests failed:', err);
      setFailed(true);
    }
  }, [keys, props.campaignId, identity, isDm]);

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

  const select = (id: string | null) => {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('quest', id);
    else url.searchParams.delete('quest');
    window.history.replaceState(null, '', url);
  };

  const save = async (draft: QuestDraft, previous: OpenQuest | null) => {
    if (!context || !recipients) return;
    setBusy(true);
    try {
      const id = await saveQuest(
        { campaignId: props.campaignId, id: previous?.id ?? uuidV7(), payload: draft.payload, visibility: draft.visibility, notes: draft.notes, hiddenObjectives: draft.hiddenObjectives, previous },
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
  const patch = async (quest: OpenQuest, change: { payload?: Partial<QuestPayload>; hiddenObjectives?: QuestObjective[] }) => {
    if (!context || !recipients) return;
    setBusy(true);
    try {
      await saveQuest(
        {
          campaignId: props.campaignId,
          id: quest.id,
          payload: { ...quest.payload, ...change.payload },
          visibility: quest.payload.audience ? 'selected' : quest.visibility === 'party' ? 'party' : 'gm',
          notes: quest.secret?.payload.notes ?? '',
          hiddenObjectives: change.hiddenObjectives ?? quest.secret?.payload.objectives ?? [],
          previous: quest,
        },
        recipients,
        context.keys,
        identity,
      );
      await reload();
    } catch (err) {
      console.error('[quests] Updating the quest failed:', err);
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const complete = async (quest: OpenQuest) => {
    if (!context) return;
    await patch(quest, { payload: { status: 'completed' } });
    if (!props.distributeHref || !hasReward(quest.payload.reward)) return;
    const memberships = recipients?.memberships ?? context.memberships;
    storeLootPrefill(props.campaignId, {
      v: 1,
      title: formatMessage(t.rewardReason, { title: quest.payload.title }),
      characters: rewardCharacters(quest.payload, memberships),
      xp: quest.payload.reward.xp,
      gear: [],
      items: quest.payload.reward.items,
      coins: quest.payload.reward.coins,
    });
    window.location.assign(`${props.distributeHref}?loot=1`);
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
        busy={busy || !recipients}
        onCancel={() => setEditing(null)}
        onSave={(draft) => void save(draft, editing.quest)}
      />
      </MentionProvider>
    );
  }

  const filters = FILTERS.filter((value) => isDm || value !== 'drafts');
  return (
    <MentionProvider value={mentions}>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section className="space-y-3" aria-label={t.listLabel}>
        <div className="flex flex-wrap items-center gap-2">
          <SearchField value={query} onChange={setQuery} placeholder={t.search} label={t.search} clearLabel={t.clearSearch} hideLabel className="min-w-0 flex-1" />
          {isDm && (
            <Button variant="primary" icon="plus" onClick={() => setEditing({ quest: null })}>
              {t.create}
            </Button>
          )}
        </div>
        <SegmentedControl label={t.filterLabel} value={filter} onChange={setFilter} options={filters.map((value) => ({ value, label: t.filters[value] }))} />
        {visible.length === 0 ? (
          <p className="rounded-lg border border-line-subtle bg-surface p-4 text-sm text-fg-muted">{quests.length === 0 ? (isDm ? t.emptyDm : t.empty) : t.noMatches}</p>
        ) : (
          <ul className="space-y-2">
            {visible.map((quest) => (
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
                      <span className="mt-1 block text-2xs text-fg-muted">{t.statuses[quest.payload.status]}</span>
                    </span>
                    {quest.payload.status === 'draft' && <Tag variant="neutral">{t.statuses.draft}</Tag>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-live="polite">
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
            onPatch={(change) => void patch(current, change)}
            onComplete={() => void complete(current)}
            onDelete={() => void remove(current)}
          />
        ) : (
          <p className="rounded-lg border border-line-subtle bg-surface p-6 text-sm text-fg-muted">{t.pickHint}</p>
        )}
      </section>
    </div>
    </MentionProvider>
  );
}

interface DetailsProps {
  quest: OpenQuest;
  t: Labels;
  dictionary: Dictionary;
  lang: string;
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
  onPatch: (change: { payload?: Partial<QuestPayload>; hiddenObjectives?: QuestObjective[] }) => void;
  onComplete: () => void;
  onDelete: () => void;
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
  const coins = Object.fromEntries(Object.entries(payload.reward.coins).map(([id, amount]) => [coinKey(STANDARD_CURRENCY, id), amount]));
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

  return (
    <article className="space-y-5 rounded-lg border border-line-subtle bg-surface p-5">
      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="font-serif text-xl font-bold text-heading">{payload.title}</h2>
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
        {isDm && (
          <p className="text-2xs text-fg-muted">
            {quest.visibility === 'party' ? t.visibleAll : quest.visibility === 'selected' && audience ? formatMessage(t.visibleTo, { names: audience }) : t.visibleDm}
          </p>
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
      {payload.text && <MentionText text={payload.text} className="text-sm text-fg" />}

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
                <span className={objective.state === 'open' ? 'text-fg' : 'text-fg-muted line-through'}>{objective.text}</span>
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

      {(hasReward(payload.reward) || payload.reward.text) && (
        <Section title={t.reward}>
          <ul className="space-y-1 text-sm text-fg">
            {payload.reward.xp > 0 && <li>{formatMessage(t.rewardXp, { xp: payload.reward.xp.toLocaleString(props.lang) })}</li>}
            {Object.keys(coins).length > 0 && <li>{formatPurse(coins, context.book, dictionary.currencies, props.lang)}</li>}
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

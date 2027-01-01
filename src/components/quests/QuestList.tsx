/**
 * Quests as a list (redesign, plan 20261230_plan_redesign_foundation.md):
 * grouped by category, what a search found with the place of the hit, and
 * the chronicle of ended quests. Loaded when one of them shows.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import SegmentedControl from '../base/SegmentedControl';
import TextField from '../base/TextField';
import { onlyFor, QuestSign, type PaperScope } from './QuestBoards';
import { QuestPicture, useArticles } from './questPictures';
import { STATUS_ICONS } from './statusIcons';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { formatGameDay } from '../../lib/calendar';
import type { OpenQuest, VeiledQuest } from '../../lib/quests';
import { MAIN_CATEGORY, OPEN_QUEST_STATUSES, QUEST_ENDINGS, QUEST_LIMITS, QUEST_STATUSES, SIDE_CATEGORY, isReleased, questCategoryOf, questEnding, shownStatus, type QuestEnding, type QuestSettingsPayload } from '../../lib/quests/quest';
import { findInQuest, type QuestHit, type QuestNames } from '../../lib/quests/search';
import { formatMessage } from '../../lib/ui/format';
import FormerNote from '../campaign/former/FormerNote';
import type { ContentHandle } from '../../lib/campaignContent/client';
import '../../styles/campaign.css';

const FILTERS = ['open', 'finished', 'drafts', 'all'] as const;
type Filter = (typeof FILTERS)[number];

interface QuestListProps {
  /** The list, or the chronicle; words in the search show their hits in place of both */
  view: 'list' | 'chronicle';
  query: string;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  codexOn: boolean;
  scope: PaperScope;
  names: QuestNames;
  quests: readonly OpenQuest[];
  veiled: readonly VeiledQuest[];
  settings: QuestSettingsPayload;
  busy: boolean;
  onOpen: (questId: string) => void;
  /** DM roles */
  onRelease?: (quest: OpenQuest) => void;
  /** The row of the categories, DM roles say here who stands for it */
  settingsHandle?: ContentHandle | null;
  onSaveCategories?: (next: QuestSettingsPayload) => Promise<boolean>;
  /** Their names and order stand open; the button to it lies in the page's menu on phones */
  managing: boolean;
  onManage: (open: boolean) => void;
}

function matchesFilter({ payload: { status } }: OpenQuest, filter: Filter): boolean {
  if (filter === 'open') return OPEN_QUEST_STATUSES.includes(status);
  if (filter === 'finished') return questEnding(status) !== null;
  return filter === 'all' || status === 'draft';
}

/** How it stands, in a few words: "Active, 2 of 4 objectives" */
function standing(quest: OpenQuest, scope: PaperScope): string {
  const { quests: t, calendar } = scope.dictionary;
  const { payload } = quest;
  if (payload.status === 'draft') return `${t.statuses.draft}, ${t.list.dmOnly}`;
  const done = payload.objectives.filter((objective) => objective.state === 'done').length;
  const status = shownStatus(payload.status, scope.accepted.has(quest.id));
  const goals = status === 'active' && payload.objectives.length > 0 && formatMessage(t.list.goals, { done, total: payload.objectives.length });
  const until = !questEnding(payload.status) && payload.deadline && scope.calendar && formatMessage(t.boards.until, { date: formatGameDay(scope.calendar, payload.deadline, calendar.formats) });
  const whose = onlyFor(quest, scope);
  return [t.statuses[status], !isReleased(payload, quest.visibility) && t.list.dmOnly, goals || until, whose && whose.charAt(0).toLocaleLowerCase(scope.lang) + whose.slice(1)].filter(Boolean).join(', ');
}

export default function QuestList(props: QuestListProps) {
  const { scope, quests, settings } = props;
  const t = scope.dictionary.quests;
  const l = t.list;
  const [filter, setFilter] = useState<Filter>('open');
  const [ending, setEnding] = useState<QuestEnding | 'all'>('all');
  const { managing, onManage } = props;
  const articles = useArticles(props.campaignId, props.keys, props.identity, props.codexOn);
  const query = props.query.trim();
  const sorted = useMemo(
    () => [...quests].sort((a, b) => QUEST_STATUSES.indexOf(a.payload.status) - QUEST_STATUSES.indexOf(b.payload.status) || a.payload.title.localeCompare(b.payload.title, scope.lang)),
    [quests, scope.lang],
  );
  const row = (quest: OpenQuest, detail: React.ReactNode) => (
    <PictureRow
      key={quest.id}
      picture={<QuestPicture payload={quest.payload} graph={scope.graph} articles={articles} icon={STATUS_ICONS[quest.payload.status]} />}
      name={quest.payload.title}
      detail={detail}
      onOpen={() => props.onOpen(quest.id)}
      end={
        props.onRelease && !isReleased(quest.payload, quest.visibility) ? (
          <Button variant="ghost" size="sm" onClick={() => props.onRelease?.(quest)} disabled={props.busy}>
            {t.release}
          </Button>
        ) : (
          <Icon name="chevron-right" className="text-fg-secondary" />
        )
      }
    />
  );
  const veil = (entry: VeiledQuest) => (
    <PictureRow key={entry.id} picture={<QuestSign icon="eye-off" />} name={t.veiledQuest} detail={entry.payload.hint || undefined} onOpen={() => props.onOpen(entry.questId)} end={<Icon name="chevron-right" className="text-fg-secondary" />} />
  );
  const rows = (children: React.ReactNode) => <ul className="realm-surface realm-list-rule realm-picture-rows">{children}</ul>;

  if (query) {
    const hits = sorted.map((quest) => ({ quest, hit: findInQuest(quest, query, props.names) })).filter((entry): entry is { quest: OpenQuest; hit: QuestHit } => entry.hit !== null);
    return (
      <section className="space-y-3" aria-label={t.listLabel}>
        <p role="status" className="text-fg-secondary">
          {hits.length === 0 ? t.noMatches : formatMessage(hits.length === 1 ? l.foundOne : l.found, { count: hits.length, query })}
        </p>
        {hits.length > 0 && rows(hits.map(({ quest, hit }) => row(quest, `${t.statuses[shownStatus(quest.payload.status, scope.accepted.has(quest.id))]}, ${formatMessage(l.hits[hit.in], { text: hit.text ?? '' })}`)))}
      </section>
    );
  }

  if (props.view === 'chronicle') {
    const finished = sorted.filter((quest) => questEnding(quest.payload.status) !== null);
    const used = QUEST_ENDINGS.filter((value) => finished.some((quest) => quest.payload.status === value));
    // The last quest of an ending may be reopened: then everything shows again
    const chosen = ending !== 'all' && used.includes(ending) ? ending : 'all';
    if (finished.length === 0) return <p className="text-fg-secondary">{t.boards.chronicleEmpty}</p>;
    return (
      <section className="space-y-4" aria-label={t.boards.chronicleTitle}>
        {used.length > 1 && (
          <SegmentedControl label={l.endings} value={chosen} onChange={setEnding} options={[{ value: 'all' as const, label: t.boards.chips.all }, ...used.map((value) => ({ value, label: t.statuses[value] }))]} className="realm-segmented--filter" />
        )}
        {rows(
          finished
            .filter((quest) => chosen === 'all' || quest.payload.status === chosen)
            .map((quest) =>
              row(
                quest,
                <>
                  <b className="realm-quest-ending" data-end={quest.payload.status}>
                    {t.statuses[quest.payload.status]}
                  </b>
                  {quest.payload.endNote && <i className="block font-serif text-sm">{quest.payload.endNote}</i>}
                </>,
              ),
            ),
        )}
      </section>
    );
  }

  const listed = sorted.filter((quest) => matchesFilter(quest, filter));
  const veiled = filter === 'open' || filter === 'all' ? props.veiled : [];
  const known = new Set(settings.categories.map((category) => category.id));
  const groups = settings.categories
    .map(({ id }) => ({
      id,
      quests: listed.filter((quest) => questCategoryOf(quest.payload, settings) === id),
      veiled: veiled.filter((entry) => (known.has(entry.payload.category) ? entry.payload.category : MAIN_CATEGORY) === id),
    }))
    .filter((group) => group.quests.length + group.veiled.length > 0);
  return (
    <section className="space-y-6" aria-label={t.listLabel}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <SegmentedControl label={t.filterLabel} value={filter} onChange={setFilter} options={FILTERS.filter((value) => scope.isDm || value !== 'drafts').map((value) => ({ value, label: t.filters[value] }))} className="realm-segmented--filter" />
        {props.onSaveCategories && !managing && (
          <div className="max-sm:hidden">
            <Button variant="ghost" size="sm" icon="pencil" onClick={() => onManage(true)}>
              {t.categoryManager.open}
            </Button>
          </div>
        )}
      </div>
      {managing && props.onSaveCategories && (
        <CategoryManager
          handle={props.settingsHandle}
          settings={settings}
          t={t}
          categoryName={scope.categoryName}
          busy={props.busy}
          onSave={(next) => void props.onSaveCategories?.(next).then((saved) => saved && onManage(false))}
          onCancel={() => onManage(false)}
        />
      )}
      {groups.length === 0 && <p className="text-fg-secondary">{t.noMatches}</p>}
      {groups.map((group) => (
        <section key={group.id}>
          <h2 className="realm-section-title">
            {scope.categoryName(group.id)} <span>{group.quests.length + group.veiled.length}</span>
          </h2>
          {rows([...group.quests.map((quest) => row(quest, standing(quest, scope))), ...group.veiled.map(veil)])}
        </section>
      ))}
    </section>
  );
}

function CategoryManager({ handle, settings, t, categoryName, busy, onSave, onCancel }: { handle?: ContentHandle | null; settings: QuestSettingsPayload; t: PaperScope['dictionary']['quests']; categoryName: (id: string) => string; busy: boolean; onSave: (next: QuestSettingsPayload) => void; onCancel: () => void }) {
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
    <div className="max-w-2xl space-y-4">
      <FormerNote rows={[handle]} isDm />
      <p className="text-fg-secondary">{c.hint}</p>
      {rows.map((row) => (
        <div key={row.id} className="flex items-end gap-2">
          <TextField label={row.id === MAIN_CATEGORY ? c.main : c.name} value={row.name} onChange={(name) => setRows((list) => list.map((entry) => (entry.id === row.id ? { ...entry, name } : entry)))} maxLength={QUEST_LIMITS.categoryName} className="min-w-0 flex-1" />
          {row.id !== MAIN_CATEGORY && <Button variant="ghost" icon="trash" aria-label={c.remove} onClick={() => setRows((list) => list.filter((entry) => entry.id !== row.id))} />}
        </div>
      ))}
      <p className="text-2xs text-fg-secondary">{c.removeHint}</p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Button variant="primary" onClick={save} busy={busy}>
          {c.save}
        </Button>
        {rows.length < QUEST_LIMITS.categories && (
          <Button variant="ghost" icon="plus" onClick={() => setRows((list) => [...list, { id: uuidV7(), name: '' }])}>
            {c.add}
          </Button>
        )}
        <Button variant="ghost" onClick={onCancel}>
          {c.cancel}
        </Button>
      </div>
    </div>
  );
}

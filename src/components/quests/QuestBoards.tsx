/**
 * Quest board, quest bag (cloth) and board miniatures (plan
 * 20261219_plan_ui_feedback_round, F3.2), and how a quest becomes the
 * content of its paper.
 */
import type { ReactNode } from 'react';
import Icon from '../base/Icon';
import { STATUS_ICONS } from './QuestDetails';
import QuestPaperView, { type PaperContent, type PaperLabels } from './QuestPaper';
import { formatPurse } from '../campaign/currency/labels';
import { formatGameDate, type CalendarPayload } from '../../lib/calendar';
import type { CurrencyBook } from '../../lib/campaign/currency';
import { MAIN_CATEGORY, questEnding, questKindOf, questPaperOf } from '../../lib/quests/quest';
import type { OpenQuest, VeiledQuest } from '../../lib/quests';
import type { WorldGraph } from '../../lib/world';
import { formatMessage } from '../../lib/ui/format';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/items';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';

type Dictionary = TranslationDictionary;
export type BoardLabels = Dictionary['quests']['boards'];

export interface PaperEntry {
  id: string;
  content: PaperContent;
  label: string;
  onOpen?: () => void;
}

export const paperLabels = ({ boards: b, statuses }: Dictionary['quests']): PaperLabels => ({ wanted: b.wanted, wantedSub: b.wantedSub, endings: statuses, sealedText: b.sealedText });

export interface PaperScope {
  dictionary: Dictionary;
  lang: string;
  categoryName: (id: string) => string;
  graph: WorldGraph | null;
  calendar: CalendarPayload | null;
  book: CurrencyBook;
  characterNames: ReadonlyMap<string, string>;
  isDm: boolean;
  /** Offered quests the reader hasn't opened yet */
  isNew: (questId: string) => boolean;
}

/** Short reward line: coins, else experience */
function rewardShort(quest: OpenQuest, scope: PaperScope): string {
  const reward = quest.payload.reward;
  if (Object.keys(reward.coins).length > 0) return formatPurse(reward.coins, scope.book, scope.dictionary.currencies, scope.lang);
  if (reward.xp > 0) return formatMessage(scope.dictionary.quests.boards.xp, { xp: reward.xp.toLocaleString(scope.lang) });
  return '';
}

export function originName(quest: OpenQuest, graph: WorldGraph | null): string {
  const { worldId, text } = quest.payload.origin;
  return (worldId ? graph?.byId.get(worldId)?.payload.title : undefined) ?? text;
}

/** What the paper of a quest shows */
export function questPaperContent(quest: OpenQuest, scope: PaperScope): PaperContent {
  const b = scope.dictionary.quests.boards;
  const payload = quest.payload;
  const status = payload.status;
  const origin = originName(quest, scope.graph);
  const category = scope.categoryName(payload.category ?? MAIN_CATEGORY);
  const deadline = payload.deadline && scope.calendar ? formatMessage(b.until, { date: formatGameDate(scope.calendar, payload.deadline, scope.dictionary.calendar.formats) }) : null;
  const single = questKindOf(payload) === 'single';
  const audienceNames = (payload.audience && payload.audience !== 'gm' ? payload.audience.split(' ') : [])
    .filter((token) => token.startsWith('c:'))
    .map((token) => scope.characterNames.get(token.slice(2)))
    .filter((name): name is string => Boolean(name));
  const forNames = payload.contractors.characters.map((id) => scope.characterNames.get(id)).filter((name): name is string => Boolean(name));
  const recipient = (forNames.length > 0 ? forNames : audienceNames).join(', ');
  const paper = questPaperOf(payload);
  return {
    paper,
    state: questEnding(status) ?? 'open',
    kicker: [category, origin].filter(Boolean).join(' · '),
    title: payload.title,
    body: payload.summary,
    footLeft: deadline ?? (single ? b.forSingle : b.forParty),
    footRight: rewardShort(quest, scope),
    progress: payload.objectives.length > 0 ? { done: payload.objectives.filter((objective) => objective.state === 'done').length, total: payload.objectives.length } : null,
    image: payload.image ?? null,
    badge: status === 'draft' && scope.isDm ? { label: b.draft, tone: 'draft' } : status === 'offered' && scope.isNew(quest.id) ? { label: b.isNew, tone: 'new' } : null,
    forLabel: paper === 'letter' && recipient ? formatMessage(b.onlyFor, { name: recipient }) : null,
    sign: paper === 'letter' ? origin || null : null,
  };
}

/** Someone else's quest: a sealed roll for charters, a sealed letter for everything else */
export function veiledPaperContent(entry: VeiledQuest, { boards: b }: Dictionary['quests']): PaperContent {
  return { paper: entry.payload.paper ?? 'letter', state: 'sealed', kicker: '', title: b.states.sealed, body: entry.payload.hint || b.sealedText };
}

function Papers({ papers, labels, lying }: { papers: PaperEntry[]; labels: PaperLabels; lying?: boolean }) {
  return (
    <>
      {papers.map((entry) => (
        <QuestPaperView key={entry.id} id={entry.id} content={entry.content} labels={labels} lying={lying} label={entry.label} onOpen={entry.onOpen} />
      ))}
    </>
  );
}

export function QuestBoard({ name, papers, labels, empty, mini = false }: { name: string; papers: PaperEntry[]; labels: PaperLabels; empty: string; mini?: boolean }) {
  return (
    <div className={`realm-board ${mini ? 'realm-board--mini' : ''}`} aria-hidden={mini ? 'true' : undefined}>
      <div className="realm-board__wood">
        <div className="realm-board__plaque">{name}</div>
        {papers.length === 0 ? (
          <p className="realm-board__empty">{empty}</p>
        ) : (
          <div className="realm-board__papers">
            <Papers papers={papers} labels={labels} />
          </div>
        )}
      </div>
    </div>
  );
}

export function QuestCloth({ title, papers, labels, empty, footer }: { title: string; papers: PaperEntry[]; labels: PaperLabels; empty: string; footer?: ReactNode }) {
  return (
    <div className="realm-cloth">
      <span className="realm-cloth__fold" style={{ left: '33%' }} aria-hidden="true" />
      <span className="realm-cloth__fold" style={{ left: '66%' }} aria-hidden="true" />
      <p className="realm-cloth__label">{title}</p>
      {papers.length === 0 ? (
        <p className="realm-cloth__empty">{empty}</p>
      ) : (
        <div className="realm-cloth__papers">
          <Papers papers={papers} labels={labels} lying />
        </div>
      )}
      {footer && <div className="realm-cloth__foot">{footer}</div>}
    </div>
  );
}

/** Papers as a plain list (phones, or by choice) */
export function PaperList({ papers, b, endings }: { papers: PaperEntry[]; b: BoardLabels; endings: PaperLabels['endings'] }) {
  if (papers.length === 0) return null;
  return (
    <ul className="space-y-2">
      {papers.map((entry) => (
        <li key={entry.id}>
          <button
            type="button"
            onClick={entry.onOpen}
            disabled={!entry.onOpen}
            className="realm-surface flex w-full items-start gap-3 rounded-lg border border-line-subtle p-3 text-left transition-colors hover:bg-surface-hover"
          >
            <Icon name={entry.content.state === 'sealed' ? 'mail' : entry.content.state === 'open' ? 'scroll-text' : STATUS_ICONS[entry.content.state]} className="mt-0.5 text-fg-muted" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-heading">{entry.content.title}</span>
              {entry.content.body && <span className="block truncate text-xs text-fg-secondary">{entry.content.body}</span>}
              <span className="mt-1 block text-2xs text-fg-muted">
                {[entry.content.state === 'sealed' ? null : b.papers[entry.content.paper], entry.content.state === 'sealed' ? b.states.sealed : entry.content.state !== 'open' ? endings[entry.content.state] : null, entry.content.footRight].filter(Boolean).join(' · ')}
              </span>
            </span>
            {entry.content.badge && <span className="realm-qp-list__badge rounded-full px-2 py-0.5 text-2xs font-semibold">{entry.content.badge.label}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

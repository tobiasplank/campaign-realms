/**
 * Quest board and quest bag (cloth) (plan 20261219_plan_ui_feedback_round,
 * F3.2), and how a quest becomes the content of its paper.
 */
import Icon, { type IconName } from '../base/Icon';
import PictureRow from '../base/PictureRow';
import { STATUS_ICONS } from './statusIcons';
import QuestPaperView, { paperTag, type PaperContent, type PaperLabels } from './QuestPaper';
import { formatPurse } from '../campaign/currency/labels';
import { formatGameDay, type CalendarPayload } from '../../lib/calendar';
import type { CurrencyBook } from '../../lib/campaign/currency';
import { MAIN_CATEGORY, categoryOfOne, questEnding, questKindOf, questPaperOf, type QuestReward, type QuestVeilPayload } from '../../lib/quests/quest';
import type { OpenQuest } from '../../lib/quests';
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
  /** The reader's own characters: a quest only for one of them says "you" */
  mine: ReadonlySet<string>;
  /** Quests someone has accepted */
  accepted: ReadonlySet<string>;
  /** Offered quests the reader hasn't opened yet */
  isNew: (questId: string) => boolean;
}

/** Short reward line: coins, else experience */
export function rewardShort(reward: QuestReward, scope: Pick<PaperScope, 'book' | 'dictionary' | 'lang'>): string {
  if (Object.keys(reward.coins).length > 0) return formatPurse(reward.coins, scope.book, scope.dictionary.currencies, scope.lang);
  if (reward.xp > 0) return formatMessage(scope.dictionary.quests.boards.xp, { xp: reward.xp.toLocaleString(scope.lang) });
  return '';
}

export function originName(quest: OpenQuest, graph: WorldGraph | null): string {
  const { worldId, text } = quest.payload.origin;
  return (worldId ? graph?.byId.get(worldId)?.payload.title : undefined) ?? text;
}

/** Meant for single characters: "Only for you" or their names; quests for parties and everyone say nothing */
export function onlyFor({ payload }: OpenQuest, scope: Pick<PaperScope, 'dictionary' | 'characterNames' | 'mine' | 'lang'>): string | null {
  const audience = payload.audience && payload.audience !== 'gm' ? payload.audience.split(' ') : [];
  const named = payload.contractors.characters.length > 0 ? payload.contractors.characters : audience.every((token) => token.startsWith('c:')) ? audience.map((token) => token.slice(2)) : [];
  if (payload.contractors.parties.length > 0 || named.length === 0) return null;
  const b = scope.dictionary.quests.boards;
  if (named.every((id) => scope.mine.has(id))) return b.onlyForYou;
  const names = named.map((id) => scope.characterNames.get(id)).filter((name): name is string => Boolean(name));
  return names.length > 0 ? formatMessage(b.onlyFor, { name: new Intl.ListFormat(scope.lang).format(names) }) : null;
}

/** What the paper of a quest shows */
export function questPaperContent(quest: OpenQuest, scope: PaperScope): PaperContent {
  const b = scope.dictionary.quests.boards;
  const payload = quest.payload;
  const status = payload.status;
  const origin = originName(quest, scope.graph);
  const category = categoryOfOne(scope.categoryName(payload.category ?? MAIN_CATEGORY), scope.dictionary.quests);
  const deadline = payload.deadline && scope.calendar ? formatMessage(b.until, { date: formatGameDay(scope.calendar, payload.deadline, scope.dictionary.calendar.formats) }) : null;
  const single = questKindOf(payload) === 'single';
  const paper = questPaperOf(payload);
  return {
    paper,
    state: questEnding(status) ?? 'open',
    kicker: [category, origin].filter(Boolean).join(' · '),
    title: payload.title,
    body: payload.summary,
    footLeft: deadline ?? (single ? b.forSingle : b.forParty),
    footRight: rewardShort(payload.reward, scope),
    progress: payload.objectives.length > 0 ? { done: payload.objectives.filter((objective) => objective.state === 'done').length, total: payload.objectives.length } : null,
    image: payload.image ?? null,
    badge: status === 'draft' && scope.isDm ? { label: b.draft } : status === 'offered' && scope.isNew(quest.id) ? { label: b.isNew } : null,
    forLabel: onlyFor(quest, scope),
    sign: paper === 'letter' ? origin || null : null,
  };
}

/** Someone else's quest: a sealed roll for charters, a sealed letter for everything else; its title stands below, veils from before had none */
export function veiledPaperContent({ title = '', hint, paper }: Pick<QuestVeilPayload, 'title' | 'hint' | 'paper'>, { boards: b }: Dictionary['quests']): PaperContent {
  return { paper: paper ?? 'letter', state: 'sealed', kicker: '', title, badge: { label: b.states.sealed }, body: hint || (title ? '' : b.sealedText) };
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

export function QuestBoard({ papers, labels, empty }: { papers: PaperEntry[]; labels: PaperLabels; empty: string }) {
  return (
    <div className="realm-board">
      {papers.length === 0 ? (
        <p className="realm-board__empty">{empty}</p>
      ) : (
        <div className="realm-board__papers">
          <Papers papers={papers} labels={labels} />
        </div>
      )}
    </div>
  );
}

export function QuestCloth({ papers, labels, empty }: { papers: PaperEntry[]; labels: PaperLabels; empty: string }) {
  return (
    <div className="realm-cloth">
      {papers.length === 0 ? (
        <p className="realm-cloth__empty">{empty}</p>
      ) : (
        <div className="realm-cloth__papers">
          <Papers papers={papers} labels={labels} lying />
        </div>
      )}
    </div>
  );
}

/** Papers as a plain list, by choice */
export function PaperList({ papers, b, endings }: { papers: PaperEntry[]; b: BoardLabels; endings: PaperLabels['endings'] }) {
  return (
    <ul className="realm-surface realm-list-rule realm-picture-rows">
      {papers.map(({ id, content, onOpen }) => (
        <PictureRow
          key={id}
          picture={<QuestSign icon={content.state === 'sealed' ? 'mail' : content.state === 'open' ? 'scroll-text' : STATUS_ICONS[content.state]} />}
          name={content.title || b.states.sealed}
          detail={
            content.state === 'sealed'
              ? [content.title && b.states.sealed, content.body].filter(Boolean).join(' · ')
              : [content.state === 'open' ? null : endings[content.state], paperTag(content), content.footRight, content.body].filter(Boolean).join(', ')
          }
          onOpen={onOpen}
          end={<Icon name="chevron-right" className="text-fg-secondary" />}
        />
      ))}
    </ul>
  );
}

/** In place of a picture: what it is, drawn as a sign */
export const QuestSign = ({ icon }: { icon: IconName }) => (
  <span className="realm-picture-rows__picture realm-quest-sign">
    <Icon name={icon} />
  </span>
);

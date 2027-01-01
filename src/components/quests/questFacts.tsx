/**
 * What a quest says besides its own words (names, what is owed, who sees it),
 * worked out once for its paper (`QuestDetails`) and its page (`QuestPage`).
 */
import { useMemo } from 'react';
import type { CharacterPicture } from '../encounters/useCharacterPortraits';
import { later } from '../base/Later';
import { formatPurse } from '../campaign/currency/labels';
import type { useWorldGraph } from '../world/useWorldGraph';
import type { NamedOption, QuestContext } from './QuestsApp';
import type { HoldingsReader } from './useQuestHoldings';
import { originName } from './QuestBoards';
import type { Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/items';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { CalendarPayload, GameDate } from '../../lib/calendar';
import type { Roster } from '../../lib/campaign/roster';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { stageName } from '../../lib/items/conditions';
import { passagesOf } from '../../lib/textFragments';
import { formatMessage } from '../../lib/ui/format';
import type { QuestItemEntry } from '../../lib/quests/questItems';
import { audienceLabel } from '../../lib/wiki/audience';
import { parseWorldRef } from '../../lib/world';
import type { OpenQuest, QuestAcceptance, QuestRecipients } from '../../lib/quests';
import { daysLeft, duePayments, isReleased, questKindOf, type PaidPart, type QuestEnding, type QuestObjective, type QuestPayload, type QuestReward } from '../../lib/quests/quest';

type Dictionary = TranslationDictionary;
type Labels = Dictionary['quests'];

export interface DetailsProps {
  quest: OpenQuest;
  t: Labels;
  dictionary: Dictionary;
  lang: Locale;
  isDm: boolean;
  context: QuestContext;
  graph: ReturnType<typeof useWorldGraph>['graph'];
  calendar: CalendarPayload | null;
  codexHref: string | null;
  partyNames: ReadonlyMap<string, string>;
  characterNames: ReadonlyMap<string, string>;
  portraits: ReadonlyMap<string, CharacterPicture>;
  busy: boolean;
  canDistribute: boolean;
  onEdit: () => void;
  /** DM roles: stores the quest without its AI mark */
  onRemoveAi: () => Promise<boolean>;
  onPatch: (change: { payload?: Partial<QuestPayload>; hiddenObjectives?: QuestObjective[]; items?: QuestItemEntry[] }) => void;
  /** Ends the quest; `completed` hands out what is still owed first, `handed` leaves the inventories afterwards */
  onEnd: (ending: QuestEnding, note: string, options?: { withoutReward?: boolean; handed?: QuestItemEntry[] }) => void;
  /** Asks on the page of the quest how it ends, where its items have their place */
  onAskEnd: (ending: QuestEnding) => void;
  /** Whose inventories are counted for its items */
  reader: HoldingsReader;
  /** Null for a shop that is gone or can't be read */
  shopName: (id: string) => string | null;
  onReopen: () => void;
  onExtend: (deadline: GameDate) => void;
  onIgnoreDeadline: () => void;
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

const CombatantAvatar = later(() => import('../encounters/CombatantAvatar'));

/** A character's picture; a click opens its sheet (FB-12) */
export function CharacterFace({ characterId, name, portraits }: { characterId: string; name: string; portraits: ReadonlyMap<string, CharacterPicture> }) {
  return <CombatantAvatar combatant={{ kind: 'pc', side: 'players', image: null, characterId, health: 'unhurt' }} portraits={portraits} size="sm" sheetOf={name} />;
}

/** The next state of an objective: open, done, failed, and open again */
export const cycle = (objective: QuestObjective): QuestObjective => ({ ...objective, state: objective.state === 'open' ? 'done' : objective.state === 'done' ? 'failed' : 'open' });

export function useQuestFacts(props: DetailsProps) {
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
  const audience = payload.audience
    ? [...(payload.audience === 'gm' ? [] : payload.audience.split(' ').map((token) => (token.startsWith('p:') ? nameOfParty(token.slice(2)) : nameOfCharacter(token.slice(2)))))].join(', ')
    : null;
  /** Releasing shows the quest to people the page can't name right now */
  const unnamed = (payload.audience ?? '').split(' ').some((token) => token.startsWith('c:') && !props.characterNames.has(token.slice(2))) ? playersUnread() : null;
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
        return `${item.quantity > 1 ? `${item.quantity} × ` : ''}${context.itemLabel(item.ref)}${stage ? ` (${stage})` : ''}`;
      }),
    ].join(', ');
    return reward.share === 'each' && line ? formatMessage(t.rewardEach, { reward: line }) : line;
  };
  const origin = originName(quest, props.graph);
  return { nameOfParty, nameOfCharacter, hidden, left, stageLabel, involvedName, audience, unnamed, released, kind, due, paid, veilScope, origin, rewardLines };
}

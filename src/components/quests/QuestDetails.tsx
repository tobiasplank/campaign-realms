/**
 * One quest in full: on its opened paper (`PaperDialog`) or beside the plain
 * list. The same parts in both; on paper the title, buttons and questions
 * take the look of the paper, and an ended quest carries its mark (plan
 * 20261221_plan_next_stage/02, phase 6). DM roles release, end, reopen and
 * delete it here, players accept it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ActionMenuItem } from '../base/ActionMenu';
import SheetLink from '../character/SheetLink';
import type { CharacterPicture } from '../encounters/useCharacterPortraits';
import { later } from '../base/Later';
import Icon, { type IconName } from '../base/Icon';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import AiTag from '../campaign/assistant/AiTag';
import CoinPurse from '../campaign/currency/CoinPurse';
import { formatPurse } from '../campaign/currency/labels';
import { Veil } from '../codex/WikiDocView';
import { MentionText, VeilProvider } from '../mentions/mentions';
import { usePaper } from '../paper/context';
import PaperButton, { PaperAsk, PaperMenu } from '../paper/PaperButton';
import { PaperInk, PaperMark } from '../paper/PaperMark';
import { WorldLink } from '../world/WorldPicker';
import type { useWorldGraph } from '../world/useWorldGraph';
import DeadlineOffer from './DeadlineOffer';
import { useQuestImage } from './QuestPaper';
import type { NamedOption, QuestContext } from './QuestsApp';
import type { Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/items';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { formatGameDate, type CalendarPayload, type GameDate } from '../../lib/calendar';
import type { Roster } from '../../lib/campaign/roster';
import { stageName } from '../../lib/items/conditions';
import { passagesOf } from '../../lib/textFragments';
import { formatMessage } from '../../lib/ui/format';
import { audienceLabel } from '../../lib/wiki/audience';
import { parseWorldRef } from '../../lib/world';
import type { OpenQuest, QuestAcceptance, QuestRecipients, VeiledQuest } from '../../lib/quests';
import {
  MAIN_CATEGORY,
  QUEST_ENDINGS,
  QUEST_LIMITS,
  daysLeft,
  deadlinePassed,
  duePayments,
  hasReward,
  isReleased,
  keepsVeil,
  questEnding,
  questKindOf,
  type PaidPart,
  type QuestEnding,
  type QuestImage,
  type QuestObjective,
  type QuestPayload,
  type QuestReward,
  type QuestStatus,
} from '../../lib/quests/quest';

type Dictionary = TranslationDictionary;
type Labels = Dictionary['quests'];

export const STATUS_ICONS: Record<QuestStatus, IconName> = {
  draft: 'pencil',
  offered: 'scroll-text',
  active: 'flag',
  completed: 'check',
  failed: 'ban',
  abandoned: 'close',
  void: 'link-off',
  expired: 'hourglass',
};

const OBJECTIVE_ICONS: Record<QuestObjective['state'], IconName> = { open: 'circle', done: 'check', failed: 'ban' };

/** The question open below the buttons */
type Ask = { kind: 'delete' } | { kind: 'note' } | { kind: 'end'; ending: QuestEnding };

interface DetailsProps {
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
  onPatch: (change: { payload?: Partial<QuestPayload>; hiddenObjectives?: QuestObjective[] }) => void;
  /** Ends the quest; `completed` hands out what is still owed first */
  onEnd: (ending: QuestEnding, note: string) => void;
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">{title}</h3>
      {children}
    </div>
  );
}

const CombatantAvatar = later(() => import('../encounters/CombatantAvatar'));

/** A character's picture; a click opens its sheet (FB-12) */
function CharacterFace({ characterId, name, portraits }: { characterId: string; name: string; portraits: ReadonlyMap<string, CharacterPicture> }) {
  return <CombatantAvatar combatant={{ kind: 'pc', side: 'players', image: null, characterId, health: 'unhurt' }} portraits={portraits} size="sm" sheetOf={name} />;
}

function Picture({ image }: { image: QuestImage }) {
  const url = useQuestImage(image);
  if (!url) return null;
  return (
    <figure className={`realm-paper__img ${image.ink ? 'realm-paper__img--ink' : ''}`}>
      <img src={url} alt="" />
    </figure>
  );
}

export default function QuestDetails(props: DetailsProps) {
  const { quest, t, dictionary, isDm, context } = props;
  const payload = quest.payload;
  const paper = usePaper();
  const ending = questEnding(payload.status);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState('');
  const acts = useRef<HTMLDivElement>(null);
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

  const e = t.ending;
  const origin = (payload.origin.worldId ? props.graph?.byId.get(payload.origin.worldId)?.payload.title : undefined) ?? payload.origin.text;
  const picture = payload.image ? <Picture image={payload.image} /> : null;
  // Every answer changes the quest, so the open question goes with the stored state it asked about
  useEffect(() => setAsk(null), [payload.status, payload.endNote]);
  const start = (next: Ask) => {
    setNote(next.kind === 'note' ? (payload.endNote ?? '') : '');
    setAsk(next);
  };
  const stop = () => {
    setAsk(null);
    acts.current?.querySelector<HTMLElement>('button')?.focus();
  };
  const endItems: ActionMenuItem[] = (released && !ending ? QUEST_ENDINGS : [])
    .filter((value) => value !== 'completed' || payload.status !== 'active')
    .map((value) => ({ id: value, label: e.actions[value], hint: e.hints[value], icon: STATUS_ICONS[value], onSelect: () => start({ kind: 'end', ending: value }) }));
  const menu: ActionMenuItem[] = [
    ...(released && payload.status === 'offered' ? [{ id: 'active', label: e.setActive, icon: 'flag' as const, onSelect: () => props.onPatch({ payload: { status: 'active' } }) }] : []),
    ...(released && payload.status === 'active' && !props.acceptance ? [{ id: 'offered', label: e.setOffered, icon: 'scroll-text' as const, onSelect: () => props.onPatch({ payload: { status: 'offered' } }) }] : []),
    ...endItems,
    ...(ending ? [{ id: 'note', label: payload.endNote ? e.changeNote : e.addNote, icon: 'pencil' as const, onSelect: () => start({ kind: 'note' }) }] : []),
    { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: () => start({ kind: 'delete' }) },
  ];

  return (
    <article className={paper ? 'space-y-5' : 'space-y-5 rounded-lg border border-line-subtle bg-surface p-5'}>
      <PaperInk ending={paper ? ending : null} className="space-y-5">
        {paper ? (
          <header className="realm-paper__head">
            {paper === 'wanted' && (
              <>
                <p className="realm-paper__headline">{t.boards.wanted}</p>
                <p className="realm-paper__kicker">{t.boards.wantedSub}</p>
                {picture}
              </>
            )}
            {(paper === 'charter' || paper === 'notice') && <p className="realm-paper__kicker">{[props.categoryName(payload.category ?? MAIN_CATEGORY), origin].filter(Boolean).join(' · ')}</p>}
            <h2>{payload.title}</h2>
            {paper !== 'wanted' && picture}
            <AiTag lang={props.lang} marked={payload.ai} onRemove={isDm ? props.onRemoveAi : undefined} />
          </header>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-serif text-xl font-bold text-heading">{payload.title}</h2>
            <AiTag lang={props.lang} marked={payload.ai} onRemove={isDm ? props.onRemoveAi : undefined} />
          </div>
        )}
        <div className={`space-y-1 ${paper && paper !== 'letter' && paper !== 'note' ? 'text-center [&>p]:justify-center' : ''}`}>
          <p className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
            <Icon name={STATUS_ICONS[payload.status]} />
            {t.statuses[payload.status]}
            {left !== null && !ending && payload.status !== 'draft' && (
              <Tag variant={left < 0 ? 'danger' : left <= 3 ? 'warning' : 'neutral'}>{left < 0 ? t.overdue : formatMessage(t.daysLeft, { count: left })}</Tag>
            )}
          </p>
          <p className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
            <span>{t.kinds[kind]}</span>
            {paper !== 'charter' && paper !== 'notice' && (
              <>
                <span>·</span>
                <span>{props.categoryName(payload.category ?? MAIN_CATEGORY)}</span>
              </>
            )}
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
              {released && payload.veil && keepsVeil(payload.status) ? ` ${t.veiledForOthers}` : ''}
            </p>
          )}
          {/* In the plain list the ending is a line of text; on paper it is the mark below */}
          {!paper && ending && payload.endNote && <p className="text-sm italic text-fg">{payload.endNote}</p>}
        </div>

        {payload.summary && <p className={`text-sm text-fg ${paper ? 'realm-paper__text' : 'font-medium'}`}>{payload.summary}</p>}
        {payload.text && (
          <VeilProvider value={veilScope}>
            <MentionText text={payload.text} className="realm-paper__text text-sm text-fg" />
          </VeilProvider>
        )}
        {paper === 'letter' && origin && <p className="realm-paper__sign">{origin}</p>}
        {isDm && props.calendar && deadlinePassed(payload, quest.secret?.payload ?? null, props.calendar) && (
          <DeadlineOffer
            text={t.deadlinePassed.passed}
            calendar={props.calendar}
            dictionary={dictionary}
            busy={props.busy}
            onExpire={(sentence) => props.onEnd('expired', sentence)}
            onExtend={props.onExtend}
            onIgnore={props.onIgnoreDeadline}
          />
        )}

        {released && !ending && (payload.status === 'offered' || props.acceptance) && (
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

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-5">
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
                  <li key={id} className="flex flex-wrap items-center gap-2">
                    <Icon name="users" className="text-fg-muted" />
                    {nameOfParty(id)}
                    <span className="flex flex-wrap gap-1">
                      {props.memberships
                        .filter((member) => member.partyId === id && member.status === 'active' && props.characterNames.has(member.characterId))
                        .map((member) => (
                          <CharacterFace key={member.characterId} characterId={member.characterId} name={nameOfCharacter(member.characterId)} portraits={props.portraits} />
                        ))}
                    </span>
                  </li>
                ))}
                {payload.contractors.characters.map((id) => (
                  <li key={id} className="flex items-center gap-2">
                    <CharacterFace characterId={id} name={nameOfCharacter(id)} portraits={props.portraits} />
                    <SheetLink characterId={id} name={nameOfCharacter(id)}>
                      {nameOfCharacter(id)}
                    </SheetLink>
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
                      className="-m-1 rounded p-1 pt-1.5 text-fg-muted hover:text-accent"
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
                    <PaperButton
                      icon="eye"
                      disabled={props.busy}
                      onClick={() => props.onPatch({ payload: { objectives: [...payload.objectives, objective] }, hiddenObjectives: hidden.filter((entry) => entry.id !== objective.id) })}
                    >
                      {t.reveal}
                    </PaperButton>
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
            <PaperButton look={ending || payload.status === 'offered' ? 'main' : 'second'} icon="coins" onClick={() => props.onHandOut(due)} disabled={props.busy}>
              {t.handOut}
            </PaperButton>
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
      </PaperInk>
      {paper && ending && <PaperMark ending={ending} label={t.statuses[ending]} note={payload.endNote} />}

      {isDm && (
        <div ref={acts} className="space-y-4">
          <div className="realm-paper__acts">
            {!released ? (
              <PaperButton look="main" icon="send" onClick={props.onRelease} disabled={props.busy}>
                {t.release}
              </PaperButton>
            ) : payload.status === 'active' ? (
              <PaperButton look="main" icon="check" onClick={() => start({ kind: 'end', ending: 'completed' })} disabled={props.busy}>
                {t.complete}
              </PaperButton>
            ) : (
              ending && (
                <PaperButton look="main" icon="undo" onClick={props.onReopen} disabled={props.busy}>
                  {e.reopen}
                </PaperButton>
              )
            )}
            <PaperButton icon="pencil" onClick={props.onEdit} disabled={props.busy}>
              {t.edit}
            </PaperButton>
            <PaperMenu label={t.moreActions} items={menu} disabled={props.busy} />
          </div>
          {ask?.kind === 'delete' && <PaperAsk danger question={t.deleteQuestion} confirm={t.delete} cancel={t.form.cancel} icon="trash" busy={props.busy} onConfirm={props.onDelete} onCancel={stop} />}
          {ask?.kind === 'end' && (
            <PaperAsk
              question={e.questions[ask.ending]}
              confirm={ask.ending === 'completed' && props.canDistribute && hasReward(payload.reward) && !paid.has('final') ? t.completeDistribute : e.actions[ask.ending]}
              cancel={t.form.cancel}
              icon={STATUS_ICONS[ask.ending]}
              busy={props.busy}
              onConfirm={() => props.onEnd(ask.ending, note)}
              onCancel={stop}
            >
              <TextField label={e.note} value={note} onChange={setNote} maxLength={QUEST_LIMITS.endNote} hint={e.noteHint} />
            </PaperAsk>
          )}
          {ask?.kind === 'note' && (
            <PaperAsk question={e.noteTitle} confirm={e.saveNote} cancel={t.form.cancel} icon="save" busy={props.busy} onConfirm={() => props.onPatch({ payload: { endNote: note.trim() || undefined } })} onCancel={stop}>
              <TextField label={e.note} value={note} onChange={setNote} maxLength={QUEST_LIMITS.endNote} hint={e.noteHint} />
            </PaperAsk>
          )}
        </div>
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
  const [asking, setAsking] = useState(false);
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
      <div className="space-y-3 rounded-md border border-line-subtle bg-surface-sunken p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm text-fg">
            <Icon name="handshake" className="text-accent" />
            {who}
          </p>
          {isDm && !asking && (
            <PaperButton icon="undo" onClick={() => setAsking(true)} disabled={props.busy}>
              {a.withdraw}
            </PaperButton>
          )}
        </div>
        {asking && (
          <PaperAsk
            question={a.withdrawConfirm}
            confirm={a.withdraw}
            cancel={t.form.cancel}
            icon="undo"
            busy={props.busy}
            onConfirm={() => {
              setAsking(false);
              props.onWithdraw(acceptance);
            }}
            onCancel={() => setAsking(false)}
          />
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
          <PaperButton look="main" icon="handshake" onClick={() => props.onAccept(character || choices[0].id, null)} disabled={props.busy}>
            {choices.length === 1 ? formatMessage(a.acceptAs, { character: choices[0].name }) : a.accept}
          </PaperButton>
        </div>
      )}
      {kind === 'party' && partyChoices.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          {partyChoices.length > 1 && <SelectField label={a.party} value={party} onChange={setParty} options={partyChoices.map((entry) => ({ value: entry.partyId, label: props.nameOfParty(entry.partyId) }))} />}
          <PaperButton
            look="main"
            icon="handshake"
            onClick={() => {
              const chosen = partyChoices.find((entry) => entry.partyId === party) ?? partyChoices[0];
              props.onAccept(chosen.characterId, chosen.partyId);
            }}
            disabled={props.busy}
          >
            {partyChoices.length === 1 ? formatMessage(a.acceptFor, { party: props.nameOfParty(partyChoices[0].partyId) }) : a.accept}
          </PaperButton>
        </div>
      )}
      {((kind === 'single' && choices.length === 0) || (kind === 'party' && partyChoices.length === 0)) && <p className="text-2xs text-fg-muted">{kind === 'single' ? a.noCharacter : a.noLead}</p>}
    </div>
  );
}

/** A quest meant for others, in the plain list: the reader only knows that it exists */
export function VeiledDetails({ entry, t, dictionary, categoryName }: { entry: VeiledQuest; t: Labels; dictionary: Dictionary; categoryName: (id: string) => string }) {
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

/** The words below a sealed letter or a sealed charter */
export function SealedText({ entry, t }: { entry: VeiledQuest; t: Labels }) {
  return (
    <>
      <h2 className="sr-only">{t.veiledQuest}</h2>
      <p>{entry.payload.paper === 'charter' ? t.sealed.charter : t.sealed.letter}</p>
      {entry.payload.hint && <p className="realm-paper__sealhint">{entry.payload.hint}</p>}
    </>
  );
}

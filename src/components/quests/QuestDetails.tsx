/**
 * One quest in full on its opened paper (`PaperDialog`): title, buttons and
 * questions take the look of the paper, and an ended quest carries its mark
 * (plan 20261221_plan_next_stage/02, phase 6). DM roles release, end, reopen
 * and delete it here, players accept it. From the list a quest opens as a
 * page instead (`QuestPage`).
 */
import { useEffect, useRef, useState } from 'react';
import type { ActionMenuItem } from '../base/ActionMenu';
import SheetLink from '../character/SheetLink';
import Icon, { type IconName } from '../base/Icon';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import AiTag from '../campaign/assistant/AiTag';
import CoinPurse from '../campaign/currency/CoinPurse';
import { MentionText, VeilProvider } from '../mentions/mentions';
import { usePaper } from '../paper/context';
import PaperButton, { PaperAsk, PaperMenu } from '../paper/PaperButton';
import { PaperInk, PaperMark } from '../paper/PaperMark';
import { WorldLink } from '../world/WorldLink';
import DeadlineOffer from './DeadlineOffer';
import QuestAcceptance from './QuestAcceptance';
import { CharacterFace, cycle, useQuestFacts, type DetailsProps } from './questFacts';
import { ownCount } from './questHolders';
import { goalIds, itemLine } from './questItemLine';
import { useQuestHoldings } from './useQuestHoldings';
import { STATUS_ICONS } from './statusIcons';
import { useQuestImage } from './QuestPaper';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/items';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import { formatGameDate } from '../../lib/calendar';
import { formatMessage } from '../../lib/ui/format';
import {
  MAIN_CATEGORY,
  QUEST_ENDINGS,
  QUEST_LIMITS,
  deadlinePassed,
  hasReward,
  questEnding,
  shownStatus,
  type QuestEnding,
  type QuestImage,
  type QuestObjective,
  categoryOfOne,
} from '../../lib/quests/quest';
import { questRows } from '../../lib/quests';
import { countQuestItem } from '../../lib/quests/questItems';
import FormerNote from '../campaign/former/FormerNote';

const OBJECTIVE_ICONS: Record<QuestObjective['state'], IconName> = { open: 'circle', done: 'check', failed: 'ban' };

/** The question open below the buttons */
type Ask = { kind: 'delete' } | { kind: 'note' } | { kind: 'end'; ending: QuestEnding };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">{title}</h3>
      {children}
    </div>
  );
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
  const { nameOfParty, nameOfCharacter, hidden, left, stageLabel, involvedName, audience, unnamed, released, kind, due, paid, veilScope, origin, rewardLines } = useQuestFacts(props);

  const e = t.ending;
  const goals = goalIds([...payload.objectives.map(({ id }) => ({ id, hidden: false })), ...hidden.map(({ id }) => ({ id, hidden: true }))]);
  const picture = payload.image ? <Picture image={payload.image} /> : null;
  // Every answer changes the quest, so the open question goes with the stored state it asked about
  useEffect(() => setAsk(null), [payload.status, payload.endNote]);
  const { holdings } = useQuestHoldings(props.reader, quest.items.length > 0 && !ending);
  const start = (next: Ask) => {
    if (next.kind === 'end' && quest.items.length > 0) {
      props.onAskEnd(next.ending);
      return;
    }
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
    <article className="space-y-5">
      <PaperInk ending={ending} className="space-y-5">
          <header className="realm-paper__head">
            {paper === 'wanted' && (
              <>
                <p className="realm-paper__headline">{t.boards.wanted}</p>
                <p className="realm-paper__kicker">{t.boards.wantedSub}</p>
                {picture}
              </>
            )}
            {(paper === 'charter' || paper === 'notice') && <p className="realm-paper__kicker">{[categoryOfOne(props.categoryName(payload.category ?? MAIN_CATEGORY), t), origin].filter(Boolean).join(' · ')}</p>}
            <h2>{payload.title}</h2>
            {paper !== 'wanted' && picture}
            <AiTag lang={props.lang} marked={payload.ai} onRemove={isDm ? props.onRemoveAi : undefined} />
          </header>
        <div className={`space-y-1 ${paper !== 'letter' && paper !== 'note' ? 'text-center [&>p]:justify-center' : ''}`}>
          <p className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
            <Icon name={STATUS_ICONS[shownStatus(payload.status, Boolean(props.acceptance))]} />
            {t.statuses[shownStatus(payload.status, Boolean(props.acceptance))]}
            {left !== null && !ending && payload.status !== 'draft' && (
              <Tag variant={left < 0 ? 'danger' : left <= 3 ? 'warning' : 'neutral'}>{left < 0 ? t.overdue : formatMessage(t.daysLeft, { count: left })}</Tag>
            )}
          </p>
          <p className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
            <span>{t.kinds[kind]}</span>
            {paper !== 'charter' && paper !== 'notice' && (
              <>
                <span>·</span>
                <span>{categoryOfOne(props.categoryName(payload.category ?? MAIN_CATEGORY), t)}</span>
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
              {released && quest.veilRow ? ` ${t.veiledForOthers}` : ''}
            </p>
          )}
        </div>

        {payload.summary && <p className="realm-paper__text text-sm text-fg">{payload.summary}</p>}
        {payload.text && (
          <VeilProvider value={veilScope}>
            <MentionText text={payload.text} className="realm-paper__text text-sm text-fg" />
          </VeilProvider>
        )}
        {paper === 'letter' && origin && <p className="realm-paper__sign">{origin}</p>}
        <FormerNote rows={questRows(quest)} isDm={isDm} />
        {isDm && props.calendar && deadlinePassed(payload, quest.secret?.payload ?? null, props.calendar) && (
          <DeadlineOffer
            text={t.deadlinePassed.passed}
            calendar={props.calendar}
            dictionary={dictionary}
            busy={props.busy}
            onFail={(sentence) => props.onEnd('failed', sentence)}
            onExtend={props.onExtend}
            onIgnore={props.onIgnoreDeadline}
          />
        )}

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-5">
          {((props.graph && payload.origin.worldId) || payload.origin.text) && (
            <Section title={t.origin}>
              <p className="text-sm">
                {payload.origin.worldId ? <WorldLink graph={props.graph} id={payload.origin.worldId} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} shared={quest.visibility !== 'gm'} unknown={t.unknown} /> : null}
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
                    {item.quantity > 1 ? `${item.quantity} × ` : ''}
                    {context.itemLabel(item.ref)}
                    {stage ? ` (${stage})` : ''}
                  </li>
                );
              })}
              {payload.reward.text && <li className="whitespace-pre-line text-fg-secondary">{payload.reward.text}</li>}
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

        {released && !ending && (payload.status === 'offered' || props.acceptance) && (
          <QuestAcceptance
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

        {quest.items.length > 0 && (
          <Section title={t.items.title}>
            <ul className="space-y-1 text-sm text-fg">
              {quest.items.map((entry) => {
                const count = holdings && countQuestItem(entry, holdings.holders);
                const amount = count ? (entry.need === null ? String(count.total) : formatMessage(t.items.countOf, { count: count.total, need: entry.need })) : entry.need;
                return (
                  <li key={entry.id}>
                    <span className="flex justify-between gap-3">
                      <span>{context.itemLabel(entry.ref)}</span>
                      <span className="shrink-0">{amount}</span>
                    </span>
                    <span className="block text-2xs text-fg-muted">{isDm ? itemLine(entry, goals, quest.stored.items, context, t.items) : count ? ownCount(count.held, t.items) : t.items.uses[entry.use]}</span>
                  </li>
                );
              })}
            </ul>
            {!isDm && holdings && <p className="text-2xs text-fg-muted">{t.items.counted}</p>}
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

        {isDm && quest.secret && (quest.secret.payload.notes || quest.secret.kept) && (
          <Section title={t.notes}>
            {quest.secret.payload.notes && <p className="whitespace-pre-line rounded-md border border-line-subtle bg-surface-sunken p-3 text-sm text-fg-secondary">{quest.secret.payload.notes}</p>}
            {quest.secret.kept && (
              <p className="mt-2 flex items-start gap-2 text-sm text-fg">
                <Icon name="warning" className="mt-0.5 shrink-0" />
                <span>{t.notesKept}</span>
              </p>
            )}
          </Section>
        )}
      </PaperInk>
      {ending && <PaperMark ending={ending} label={t.statuses[ending]} note={payload.endNote} />}

      {isDm && (
        <div ref={acts} className="space-y-4">
          {!released && unnamed && <p className="text-xs text-fg-secondary">{unnamed}</p>}
          <div className="realm-paper__acts">
            {!released ? (
              <PaperButton look="main" icon="send" onClick={props.onRelease} disabled={props.busy || unnamed !== null}>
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

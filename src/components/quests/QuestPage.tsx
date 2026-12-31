/**
 * One quest as a page (redesign, plan 20261230_plan_redesign_foundation.md):
 * its text and objectives, what it pays and who is involved, and its paper,
 * which opens as everywhere. DM roles pay out, reveal, change and end it
 * here; how it ends is asked in a view of its own.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import { useConfirmation } from '../base/ConfirmBar';
import HeadPicture from '../base/HeadPicture';
import Icon, { type IconName } from '../base/Icon';
import { LoadingNote } from '../base/Placeholder';
import PictureRow from '../base/PictureRow';
import TextField from '../base/TextField';
import { useUnsaved } from '../base/useUnsaved';
import AiTag from '../campaign/assistant/AiTag';
import SheetLink from '../character/SheetLink';
import { MentionText, VeilProvider } from '../mentions/mentions';
import { WorldLink } from '../world/WorldLink';
import { useWorldPicture, type Articles } from '../world/WorldPicture';
import { formatPurse } from '../campaign/currency/labels';
import DeadlineOffer from './DeadlineOffer';
import QuestAcceptance from './QuestAcceptance';
import QuestItems from './QuestItems';
import QuestItemsEnd, { handedItems, type ItemChoices } from './QuestItemsEnd';
import QuestPaperView, { type PaperContent, type PaperLabels } from './QuestPaper';
import { CharacterFace, cycle, useQuestFacts, type DetailsProps } from './questFacts';
import { useQuestHoldings } from './useQuestHoldings';
import { useArticles, usePicturedPlace } from './questPictures';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/items';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import { AREA_PICTURES } from '../../lib/campaign/modules';
import { formatGameDate } from '../../lib/calendar';
import type { Identity } from '../../lib/crypto/identity';
import { MAIN_CATEGORY, categoryOfOne, QUEST_ENDINGS, QUEST_LIMITS, deadlinePassed, hasReward, questEnding, shownStatus, type QuestEnding, type QuestObjective } from '../../lib/quests/quest';
import { contractorsFirst, readyObjectives } from '../../lib/quests/questItems';
import { contractorHolders } from '../../lib/quests';
import { formatMessage } from '../../lib/ui/format';
import { parseWorldRef, type WorldNode } from '../../lib/world';
import '../../styles/campaign.css';

interface QuestPageProps extends DetailsProps {
  campaignId: string;
  identity: Identity;
  paper: PaperContent;
  paperLabels: PaperLabels;
  onOpenPaper: () => void;
  onBack: () => void;
  /** Opens with the question how it ends */
  endingAs: QuestEnding | null;
  /** Set while a view of its own lies on the page: closes that and says whether it is still open */
  inner: RefObject<(() => boolean) | null>;
}

/** The question how the quest ends, as a form that asks before its note is given up */
const ENDING_FORM = {};

const GOAL_ICONS: Record<QuestObjective['state'], IconName | null> = { open: null, done: 'check', failed: 'close' };

function PlacePainting({ node, articles }: { node: WorldNode; articles: Articles }) {
  const url = useWorldPicture(node, articles);
  return url ? <HeadPicture id={AREA_PICTURES.quests ?? 'place-notice-board'} own={{ src: url }} at={{ x: 66, y: 18 }} /> : null;
}

const Sign = ({ icon }: { icon: IconName }) => <Icon name={icon} className="shrink-0 text-xl text-fg-secondary" />;

export default function QuestPage(props: QuestPageProps) {
  const { quest, t, dictionary, isDm, context, busy } = props;
  const { payload } = quest;
  const { nameOfParty, nameOfCharacter, hidden, left, stageLabel, involvedName, audience, unnamed, released, due, paid, veilScope, rewardLines } = useQuestFacts(props);
  const p = t.page;
  const e = t.ending;
  const ending = questEnding(payload.status);
  const articles = useArticles(props.campaignId, context.keys, props.identity, props.codexHref !== null);
  const place = usePicturedPlace(payload, props.graph, articles);
  const [endingAs, setEndingAs] = useState<QuestEnding | null>(props.endingAs);
  const [choices, setChoices] = useState<ItemChoices>({});
  const itemState = useQuestHoldings(props.reader, quest.items.length > 0 && !ending);
  const { holdings } = itemState;
  /** In the order the items leave */
  const leaving = holdings && { ...holdings, holders: contractorsFirst(holdings.holders, contractorHolders(payload, props.memberships)) };
  const [note, setNote] = useState<string | null>(null);
  const openEnding = (as: QuestEnding | null) => {
    setEndingAs(as);
    setNote(null);
    setChoices({});
  };
  const unsaved = useUnsaved(endingAs === null ? null : ENDING_FORM, () => openEnding(null), dictionary.ui.close);
  // The browser's back button leads from here to the quest, not past it
  const { inner } = props;
  useEffect(() => {
    inner.current = endingAs === null ? null : unsaved.leave;
    return () => {
      inner.current = null;
    };
  });
  const confirmation = useConfirmation(t.form.cancel);
  // An answer changes the quest, so the open question goes with the state it asked about
  const asked = useRef(`${payload.status} ${payload.endNote}`);
  useEffect(() => {
    const state = `${payload.status} ${payload.endNote}`;
    if (asked.current === state) return;
    asked.current = state;
    setEndingAs(null);
    setNote(null);
  }, [payload.status, payload.endNote]);
  const painting = place && <PlacePainting key={place.id} node={place} articles={articles} />;
  const back = (label: string, onClick: () => void) => (
    <Button variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={onClick}>
      {label}
    </Button>
  );

  if (endingAs) {
    const pays = endingAs === 'completed' && props.canDistribute && hasReward(payload.reward) && !paid.has('final');
    const counting = quest.items.length > 0 && !holdings && !itemState.failed;
    const end = (withoutReward: boolean) => props.onEnd(endingAs, note ?? '', { withoutReward, handed: handedItems(quest.items, choices, endingAs, leaving) });
    return (
      <div className="space-y-6" data-own-head>
        {painting}
        <header className="realm-on-picture space-y-1">
          {back(p.backToQuest, unsaved.leave)}
          <h1 className="realm-module-header__title">{p.endTitle}</h1>
          <p>{payload.title}</p>
        </header>
        <div className="grid max-w-2xl grid-cols-1 gap-6">
          <ChoiceRows label={p.endTitle} hideLabel value={endingAs} onChange={setEndingAs} options={QUEST_ENDINGS.map((value) => ({ value, label: p.endings[value], detail: e.hints[value] }))} />
          <div {...unsaved.watch}>
            <TextField label={e.note} value={note ?? ''} onChange={setNote} rows={2} maxLength={QUEST_LIMITS.endNote} hint={e.noteHint} />
          </div>
          {leaving && <QuestItemsEnd {...props} ending={endingAs} holdings={leaving} choices={choices} onChoose={setChoices} />}
          {counting && <LoadingNote>{t.items.counting}</LoadingNote>}
          {itemState.failed && <p className="text-fg-secondary">{t.items.end.uncounted}</p>}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Button variant="primary" onClick={() => end(false)} busy={busy} disabled={counting} className="max-sm:w-full">
              {pays ? p.completeAndReward : e.actions[endingAs]}
            </Button>
            {pays && (
              <Button variant="ghost" onClick={() => end(true)} disabled={busy || counting} className="max-sm:w-full">
                {p.completeWithoutReward}
              </Button>
            )}
          </div>
        </div>
        {unsaved.question}
      </div>
    );
  }

  const ready = new Set(isDm && !ending && holdings ? readyObjectives(payload.objectives, quest.items, holdings.holders) : []);
  const setGoal = (objective: QuestObjective) => props.onPatch({ payload: { objectives: payload.objectives.map((entry) => (entry.id === objective.id ? cycle(entry) : entry)) } });
  const payOut = (part: string) => {
    const owed = due.filter((entry) => entry.part === part);
    return (
      owed.length > 0 &&
      props.canDistribute && (
        <Button variant="ghost" size="sm" onClick={() => props.onHandOut(owed)} disabled={busy}>
          {t.handOut}
        </Button>
      )
    );
  };
  const menu: ActionMenuItem[] = [
    ...(released && payload.status === 'offered' ? [{ id: 'active', label: e.setActive, icon: 'flag' as const, onSelect: () => props.onPatch({ payload: { status: 'active' } }) }] : []),
    ...(released && payload.status === 'active' && !props.acceptance ? [{ id: 'offered', label: e.setOffered, icon: 'scroll-text' as const, onSelect: () => props.onPatch({ payload: { status: 'offered' } }) }] : []),
    ...(ending ? [{ id: 'note', label: payload.endNote ? e.changeNote : e.addNote, icon: 'pencil' as const, onSelect: () => setNote(payload.endNote ?? '') }] : []),
    { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: () => confirmation.ask({ key: quest.id, text: t.deleteQuestion, label: t.delete, run: async () => props.onDelete() }) },
  ];
  const { reward } = payload;
  const share = reward.share === 'each' ? p.each : p.together;
  const { advance } = payload;
  // An advance of nothing but coins is told beside the coins it is part of, so nobody adds it to them
  const ownAdvance = advance && (advance.xp > 0 || advance.items.length > 0 || advance.text || Object.keys(reward.coins).length === 0) ? advance : null;
  const coinsDetail = advance && !ownAdvance ? `${share}, ${formatMessage(isDm && paid.has('advance') ? p.advancePaid : p.advanceDue, { coins: rewardLines(advance) })}` : share;
  const pays: { key: string; icon: IconName; name: string; detail?: string }[] = [
    ...(Object.keys(reward.coins).length > 0 ? [{ key: 'coins', icon: 'coins' as const, name: formatPurse(reward.coins, context.book, dictionary.currencies, props.lang), detail: coinsDetail }] : []),
    ...(reward.xp > 0 ? [{ key: 'xp', icon: 'sparkles' as const, name: formatMessage(t.rewardXp, { xp: reward.xp.toLocaleString(props.lang) }), detail: share }] : []),
    ...reward.items.map((item, index) => ({ key: `${item.ref}-${index}`, icon: 'package' as const, name: `${item.quantity > 1 ? `${item.quantity} × ` : ''}${context.itemLabel(item.ref)}`, detail: stageLabel(item.condition) ?? undefined })),
    ...(reward.text ? [{ key: 'text', icon: 'handshake' as const, name: reward.text }] : []),
  ];
  const seen = !released ? t.notReleasedHint : quest.visibility === 'party' ? t.visibleAll : quest.visibility === 'selected' && audience ? formatMessage(t.visibleTo, { names: audience }) : t.visibleDm;
  const more = <ActionMenu label={t.moreActions} items={menu} disabled={busy} />;
  const others = (
    <>
      <Button variant="ghost" icon="pencil" onClick={props.onEdit} disabled={busy}>
        {t.edit}
      </Button>
      {released && !ending && (
        <Button variant="ghost" icon="flag" onClick={() => openEnding(payload.status === 'active' ? 'failed' : 'completed')} disabled={busy}>
          {payload.status === 'active' ? p.endOtherwise : p.end}
        </Button>
      )}
    </>
  );
  const mainAction = !released ? (
    <Button variant="primary" className="max-md:w-full" onClick={props.onRelease} disabled={busy || unnamed !== null}>
      {t.release}
    </Button>
  ) : payload.status === 'active' ? (
    <Button variant="primary" className="max-md:w-full" onClick={() => openEnding('completed')} disabled={busy}>
      {hasReward(reward) && !paid.has('final') ? p.completeAndReward : t.complete}
    </Button>
  ) : (
    ending && (
      <Button variant="primary" className="max-md:w-full" onClick={props.onReopen} disabled={busy}>
        {e.reopen}
      </Button>
    )
  );
  const actions = (
    <>
      {others}
      {mainAction}
    </>
  );
  const category = categoryOfOne(props.categoryName(payload.category ?? MAIN_CATEGORY), t);
  const { contractors, origin } = payload;
  const anyone = origin.worldId || origin.text || contractors.parties.length + contractors.characters.length + payload.involved.length > 0;
  const worldLink = (id: string) => <WorldLink graph={props.graph} id={id} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} shared={quest.visibility !== 'gm'} unknown={t.unknown} short />;
  const placeLink = origin.worldId && worldLink(origin.worldId);
  const involvedLink = (entry: (typeof payload.involved)[number]) => {
    const id = parseWorldRef(entry.ref);
    return id && props.graph?.byId.has(id) ? worldLink(id) : involvedName(entry);
  };
  return (
    <article className="space-y-6" data-own-head>
      {painting}
      <header className="realm-on-picture flex flex-wrap items-end justify-between gap-x-8 gap-y-4 lg:flex-nowrap">
        <div className="min-w-0 max-w-3xl space-y-1 max-md:w-full">
          {back(t.boards.views.list, props.onBack)}
          <div className="flex items-start justify-between gap-3">
            <h1 className="realm-module-header__title min-w-0">{payload.title}</h1>
            {isDm && <div className="realm-picture-actions md:hidden">{more}</div>}
          </div>
          <p>
            {[category, p.statuses[shownStatus(payload.status, Boolean(props.acceptance))], !ending && left !== null && (left < 0 ? t.overdue : formatMessage(left === 1 ? p.dayLeft : t.daysLeft, { count: left }))].filter(Boolean).join(', ')}
          </p>
          <AiTag lang={props.lang} marked={payload.ai} onRemove={isDm ? props.onRemoveAi : undefined} />
        </div>
        {isDm && (
          <div className="realm-picture-actions hidden items-center gap-x-5 gap-y-2 md:flex md:flex-wrap lg:shrink-0 lg:flex-nowrap">
            {others}
            {more}
            {mainAction}
          </div>
        )}
      </header>
      {confirmation.bar(quest.id)}
      {isDm && !released && unnamed && <p className="text-fg-secondary">{unnamed}</p>}
      {isDm && props.calendar && deadlinePassed(payload, quest.secret?.payload ?? null, props.calendar) && (
        <DeadlineOffer text={t.deadlinePassed.passed} calendar={props.calendar} dictionary={dictionary} busy={busy} onFail={(sentence) => props.onEnd('failed', sentence)} onExtend={props.onExtend} onIgnore={props.onIgnoreDeadline} />
      )}
      {note !== null && (
        <form
          className="max-w-2xl space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            props.onPatch({ payload: { endNote: note.trim() || undefined } });
          }}
        >
          <TextField label={e.noteTitle} value={note} onChange={setNote} rows={2} maxLength={QUEST_LIMITS.endNote} hint={e.noteHint} />
          <div className="flex flex-wrap gap-x-6">
            <Button type="submit" variant="secondary" busy={busy}>
              {e.saveNote}
            </Button>
            <Button variant="ghost" onClick={() => setNote(null)}>
              {t.form.cancel}
            </Button>
          </div>
        </form>
      )}
      <div className="realm-quest-page">
        <div className="space-y-6">
          {!payload.text && payload.summary && <p className="font-serif text-xl text-fg">{payload.summary}</p>}
          {payload.text && (
            <VeilProvider value={veilScope}>
              <MentionText text={payload.text} className="font-serif text-xl text-fg" />
            </VeilProvider>
          )}
          {ending && payload.endNote && <p className="font-serif text-xl italic text-fg">{payload.endNote}</p>}
          {released && !ending && (payload.status === 'offered' || props.acceptance) && (
            <QuestAcceptance
              quest={quest}
              t={t}
              isDm={isDm}
              busy={busy}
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
          {(payload.objectives.length > 0 || hidden.length > 0) && (
            <section>
              <h2 className="realm-section-title">{t.objectives}</h2>
              <ul className="realm-surface realm-list-rule realm-quest-goals">
                {payload.objectives.map((objective) => {
                  const icon = GOAL_ICONS[objective.state];
                  const state = t.objectiveStates[objective.state];
                  const box = (
                    <span className="realm-quest-goals__box" data-state={objective.state}>
                      {icon && <Icon name={icon} />}
                    </span>
                  );
                  return (
                    <li key={objective.id}>
                      {isDm ? (
                        <button type="button" aria-label={formatMessage(p.goalCycle, { goal: objective.text, state })} title={state} disabled={busy} onClick={() => setGoal(objective)}>
                          {box}
                        </button>
                      ) : (
                        <span role="img" aria-label={state}>
                          {box}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        {objective.text}
                        {objective.reward && (
                          <span className="realm-picture-rows__detail">
                            {formatMessage(t.partialReward, { reward: rewardLines(objective.reward) })}
                            {isDm && paid.has(objective.id) ? `, ${t.handedOut}` : ''}
                          </span>
                        )}
                        {ready.has(objective.id) && <span className="realm-picture-rows__detail">{t.items.ready}</span>}
                      </span>
                      {ready.has(objective.id) && (
                        <Button variant="ghost" size="sm" aria-label={formatMessage(t.items.doneOf, { goal: objective.text })} disabled={busy} onClick={() => setGoal(objective)}>
                          {t.items.done}
                        </Button>
                      )}
                      {payOut(objective.id)}
                    </li>
                  );
                })}
                {hidden.map((objective) => (
                  <li key={objective.id}>
                    <span>
                      <span className="realm-quest-goals__box" data-state="hidden">
                        <Icon name="eye-off" />
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      {objective.text}
                      <span className="realm-picture-rows__detail">{t.hiddenObjective}</span>
                    </span>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => props.onPatch({ payload: { objectives: [...payload.objectives, objective] }, hiddenObjectives: hidden.filter((entry) => entry.id !== objective.id) })}>
                      {t.reveal}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="space-y-6">
          {(quest.items.length > 0 || (isDm && !ending)) && <QuestItems {...props} holdings={itemState} />}
          {(pays.length > 0 || ownAdvance) && (
            <section>
              <h2 className="realm-section-title">{t.reward}</h2>
              <ul className="realm-surface realm-list-rule realm-picture-rows">
                {pays.map((row) => (
                  <PictureRow key={row.key} picture={<Sign icon={row.icon} />} name={row.name} detail={row.detail} end={row.key === 'coins' && !ownAdvance ? payOut('advance') : undefined} />
                ))}
                {ownAdvance && (
                  <PictureRow picture={<Sign icon="coins" />} name={rewardLines(ownAdvance)} detail={`${t.advance}, ${isDm && paid.has('advance') ? t.handedOut : p.advanceWhen}`} end={payOut('advance')} />
                )}
              </ul>
            </section>
          )}
          {anyone && (
            <section>
              <h2 className="realm-section-title">{p.people}</h2>
              <ul className="realm-surface realm-list-rule realm-picture-rows realm-quest-people">
                {(origin.text || placeLink) && (
                  <PictureRow
                    picture={<Sign icon="map-pin" />}
                    name={origin.text || placeLink}
                    detail={
                      <>
                        {p.giver}
                        {origin.text && placeLink && <span className="block">{placeLink}</span>}
                      </>
                    }
                  />
                )}
                {contractors.parties.map((id) => (
                  <PictureRow
                    key={id}
                    picture={<Sign icon="users" />}
                    name={nameOfParty(id)}
                    detail={t.contractors}
                    end={
                      <span className="flex flex-wrap justify-end gap-1">
                        {props.memberships
                          .filter((member) => member.partyId === id && member.status === 'active' && props.characterNames.has(member.characterId))
                          .map((member) => (
                            <CharacterFace key={member.characterId} characterId={member.characterId} name={nameOfCharacter(member.characterId)} portraits={props.portraits} />
                          ))}
                      </span>
                    }
                  />
                ))}
                {contractors.characters.map((id) => (
                  <PictureRow
                    key={id}
                    picture={<CharacterFace characterId={id} name={nameOfCharacter(id)} portraits={props.portraits} />}
                    name={
                      <SheetLink characterId={id} name={nameOfCharacter(id)}>
                        {nameOfCharacter(id)}
                      </SheetLink>
                    }
                    detail={t.contractors}
                  />
                ))}
                {payload.involved.map((entry, index) => (
                  <PictureRow key={`${entry.ref ?? entry.name}-${index}`} picture={<Sign icon={entry.role === 'rival' ? 'swords' : 'heart-handshake'} />} name={involvedLink(entry)} detail={t.roles[entry.role]} />
                ))}
              </ul>
            </section>
          )}
          {payload.deadline && props.calendar && (
            <p>
              <b className="font-semibold">{t.deadline}</b> <span className="text-fg-secondary">{formatGameDate(props.calendar, payload.deadline, dictionary.calendar.formats)}</span>
            </p>
          )}
        </div>

        <div className="space-y-6">
          <div className="realm-quest-page__paper">
            <QuestPaperView id={quest.id} content={props.paper} labels={props.paperLabels} label={formatMessage(p.openPaper, { title: payload.title })} onOpen={props.onOpenPaper} lying />
            {isDm && (
              <p className="mt-4 text-center text-2xs text-fg-secondary">
                {seen}
                {released && quest.veilRow ? ` ${t.veiledForOthers}` : ''}
              </p>
            )}
          </div>
          {isDm && quest.secret && (quest.secret.payload.notes || quest.secret.kept) && (
            <section>
              <h2 className="realm-section-title">{p.notes}</h2>
              {quest.secret.payload.notes && <p className="whitespace-pre-line font-serif text-lg text-fg">{quest.secret.payload.notes}</p>}
              {quest.secret.kept && (
                <p className="mt-2 flex items-start gap-2 text-fg">
                  <Icon name="warning" className="mt-1 shrink-0" />
                  <span>{t.notesKept}</span>
                </p>
              )}
            </section>
          )}
        </div>
      </div>
      {isDm && <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 md:hidden">{actions}</div>}
    </article>
  );
}

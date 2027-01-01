/**
 * Quest editor (phase Q, DM roles) in three steps that can be opened in any
 * order: the task (text with secret passages, who gives and takes it, who
 * sees it), the objectives with reward and deadline, and the paper with its
 * board and the DM notes. All steps stay mounted, so nothing typed is lost.
 */
import { useEffect, useMemo, useRef, useState, type SubmitEvent, type ReactNode } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ChoiceRows from '../base/ChoiceRows';
import FormTop from '../base/FormTop';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { formatMessage } from '../../lib/ui/format';
import { placeAmong, putBack } from '../../lib/ui/putBack';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import { dismissToast, showUndoToast } from '../../lib/ui/toast';
import AudiencePicker from '../codex/AudiencePicker';
import WorldPicker from '../world/WorldPicker';
import MentionField from '../mentions/MentionField';
import { useSecretPassages } from '../mentions/SecretPassages';
import { rewardShort } from './QuestBoards';
import RewardFields, { rewardState, toReward, type RewardState } from './RewardFields';
import PaperFields, { DIRECT, type PaperValue } from './PaperFields';
import { later } from '../base/Later';
import { NEW_BOARD } from './boardDraft';
import type { OpenShop } from '../../lib/shops';
import { GameDateFields } from './DeadlineOffer';
import type { WhereaboutsPayload } from '../../lib/world/whereabouts';
import { audienceLabel } from '../../lib/wiki/audience';
import type { FragmentDraft } from '../../lib/textFragments';
import type { QuestContext } from './QuestsApp';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/codex';
import '../../i18n/parts/items';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import '../../styles/campaign.css';
import '../../styles/quests.css';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { clampDate, formatGameDay, type CalendarPayload, type GameDate } from '../../lib/calendar';
import { stageName } from '../../lib/items/conditions';
import { parseWorldRef, worldRef, type WorldGraph } from '../../lib/world';
import {
  INVOLVED_ROLES,
  MAIN_CATEGORY,
  OBJECTIVE_STATES,
  QUEST_KINDS,
  QUEST_LIMITS,
  QUEST_STATUSES,
  emptyReward,
  hasReward,
  questCategoryOf,
  questEnding,
  questKindOf,
  questPaperOf,
  showsVeil,
  type InvolvedRole,
  type ObjectiveState,
  type QuestKind,
  type QuestPayload,
  type QuestObjective,
  type QuestSettingsPayload,
  type QuestStatus,
  categoryOfOne,
} from '../../lib/quests/quest';
import type { QuestItemEntry } from '../../lib/quests/questItems';
import { questShare, releaseShare, type OpenQuest, type QuestRecipients, type QuestVisibility } from '../../lib/quests';

export interface QuestDraft {
  payload: QuestPayload;
  visibility: QuestVisibility;
  notes: string;
  hiddenObjectives: QuestObjective[];
  items: QuestItemEntry[];
  fragments: FragmentDraft[];
}

interface QuestEditorProps {
  settings: QuestSettingsPayload;
  categoryName: (id: string) => string;
  lang: string;
  dictionary: TranslationDictionary;
  campaignId: string;
  identity: Identity;
  context: QuestContext;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  calendar: CalendarPayload | null;
  quest: OpenQuest | null;
  busy: boolean;
  onCancel: () => void;
  onSave: (draft: QuestDraft) => void;
  /** Notice boards the quest can hang on */
  boards: { id: string; name: string }[];
  /** Creating a board on the spot; without it the editor offers none */
  newBoard?: { whereabouts: WhereaboutsPayload; recipients: QuestRecipients | null; shops: readonly OpenShop[] | null; onCreated: () => Promise<void> };
}

interface ObjectiveRow extends Omit<QuestObjective, 'reward'> {
  hidden: boolean;
  /** Partial reward; null for none */
  reward: RewardState | null;
}

interface InvolvedRow {
  key: string;
  /** 'world' (node), 'party' or 'name' */
  kind: 'world' | 'party' | 'name';
  id: string | null;
  name: string;
  role: InvolvedRole;
}

// Loaded when it opens
const BoardDialog = later(() => import('./BoardDialog'));
const QuestItemsField = later(() => import('./QuestItemsField'), { spinner: true });

const STEPS = ['task', 'goals', 'paper'] as const;
type Step = (typeof STEPS)[number];

/** A longer goal is named by its number in a message */
const NAMED_UP_TO = 80;
/** The message about a removed goal */
const goalTopic = (id: string) => `quest-goal:${id}`;

function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <fieldset className="min-w-0 space-y-4">
      <legend className="realm-section-title">{title}</legend>
      {hint && <p className="text-2xs text-fg-muted">{hint}</p>}
      {children}
    </fieldset>
  );
}

const involvedRow = (entry: QuestPayload['involved'][number]): InvolvedRow => {
  const worldId = parseWorldRef(entry.ref);
  if (worldId) return { key: uuidV7(), kind: 'world', id: worldId, name: entry.name, role: entry.role };
  if (entry.ref?.startsWith('party:')) return { key: uuidV7(), kind: 'party', id: entry.ref.slice(6), name: entry.name, role: entry.role };
  return { key: uuidV7(), kind: 'name', id: null, name: entry.name, role: entry.role };
};

export default function QuestEditor(props: QuestEditorProps) {
  const { dictionary, context, quest } = props;
  const t = dictionary.quests;
  const f = t.form;
  const start = quest?.payload;
  /** Nobody but DM roles has it yet: the last step releases it */
  const drafted = !start || start.status === 'draft';
  const [step, setStep] = useState<Step>('task');
  const form = useRef<HTMLFormElement>(null);
  const moved = useRef(false);
  const [title, setTitle] = useState(start?.title ?? '');
  const [summary, setSummary] = useState(start?.summary ?? '');
  const [text, setText] = useState(start?.text ?? '');
  const [status, setStatus] = useState<QuestStatus>(start?.status ?? 'draft');
  const [endNote, setEndNote] = useState(start?.endNote ?? '');
  const [visibility, setVisibility] = useState<QuestVisibility>(quest ? (drafted ? releaseShare(quest) : questShare(quest)) : 'party');
  const [audience, setAudience] = useState(start?.audience ?? 'gm');
  const [kind, setKind] = useState<QuestKind>(start ? questKindOf(start) : 'party');
  const [category, setCategory] = useState(start ? questCategoryOf(start, props.settings) : MAIN_CATEGORY);
  const [veilOn, setVeilOn] = useState(Boolean(start?.veil));
  const [veilHint, setVeilHint] = useState(start?.veil?.hint ?? '');
  const [originId, setOriginId] = useState<string | null>(start?.origin.worldId ?? null);
  const [originText, setOriginText] = useState(start?.origin.text ?? '');
  const [parties, setParties] = useState<string[]>(start?.contractors.parties ?? []);
  const [characters, setCharacters] = useState<string[]>(start?.contractors.characters ?? []);
  const [involved, setInvolved] = useState<InvolvedRow[]>(() => (start?.involved ?? []).map(involvedRow));
  const [objectives, setObjectives] = useState<ObjectiveRow[]>(() => [
    ...(start?.objectives ?? []).map((objective) => ({ ...objective, hidden: false, reward: objective.reward ? rewardState(objective.reward) : null })),
    ...(quest?.secret?.payload.objectives ?? []).map((objective) => ({ ...objective, hidden: true, reward: objective.reward ? rewardState(objective.reward) : null })),
  ]);
  const [items, setItems] = useState<QuestItemEntry[]>(() => [...(quest?.items ?? [])]);
  // What the list holds when a removal is undone, and every goal in its order, also those removed
  const goals = useRef(objectives);
  const goalOrder = useRef<string[]>([]);
  useEffect(() => {
    goals.current = objectives;
    for (const { id } of objectives) if (!goalOrder.current.includes(id)) goalOrder.current.push(id);
  }, [objectives]);
  // Nothing to undo any more once the editor is closed
  useEffect(() => () => goalOrder.current.forEach((id) => dismissToast(goalTopic(id))), []);
  const removeObjective = (row: ObjectiveRow, number: number) => {
    setObjectives((list) => list.filter((entry) => entry.id !== row.id));
    const name = row.text.trim();
    if (!name && !row.reward) return;
    const putRowBack = () => {
      const ids = goals.current.map((entry) => entry.id);
      const next = putBack(goals.current, row, placeAmong(ids, row.id, goalOrder.current), QUEST_LIMITS.objectives, (entry) => entry.id);
      if (next) setObjectives(next);
      else throw new ServerMessageError(f.objectiveNoRoom, 409);
    };
    showUndoToast(name && name.length <= NAMED_UP_TO ? formatMessage(f.objectiveRemoved, { name }) : formatMessage(f.objectiveRemovedNumber, { number }), putRowBack, 'success', undefined, goalTopic(row.id));
  };
  const reward = start?.reward ?? emptyReward();
  const [rewardInput, setRewardInput] = useState<RewardState>(() => rewardState(reward));
  const [rewardText, setRewardText] = useState(reward.text);
  const [advance, setAdvance] = useState<RewardState | null>(() => (start?.advance ? rewardState(start.advance) : null));
  const [deadline, setDeadline] = useState<GameDate | null>(start?.deadline ?? null);
  const [notes, setNotes] = useState(quest?.secret?.payload.notes ?? '');
  const [paperValue, setPaperValue] = useState<PaperValue>(() => ({
    paper: questPaperOf(start ?? { category: MAIN_CATEGORY }),
    image: start?.image ?? null,
    // No general board: a quest without one (or whose board is gone) is handed over directly;
    // a new quest starts on the first board there is
    board: start ? (start.board && props.boards.some((board) => board.id === start.board) ? start.board : DIRECT) : (props.boards[0]?.id ?? DIRECT),
  }));
  const [boardDialog, setBoardDialog] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = useMemo(() => ({ parties: new Map(context.parties.map((party) => [party.id, party.name])), characters: new Map(context.characters.map((character) => [character.id, character.name])) }), [context]);
  const labelOf = useMemo(() => (key: string) => audienceLabel(key, names, { dmOnly: dictionary.codex.audience.dmOnly, unknown: dictionary.codex.audience.unknown }), [names, dictionary]);
  const passages = useSecretPassages({
    dictionary,
    initial: quest?.fragments ?? [],
    initialHints: start?.veils,
    audiences: { parties: context.parties, characters: context.characters },
    labelOf,
    text,
    setText,
  });

  const worldCreate = useMemo(() => ({ campaignId: props.campaignId, keys: context.keys, identity: props.identity, onCreated: props.reloadGraph }), [props.campaignId, context.keys, props.identity, props.reloadGraph]);
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((other) => other !== id));
  const itemOptions = useMemo(() => {
    const stored = JSON.stringify(start ?? quest ?? null);
    const choices = (from: QuestContext['items']) => from.filter((item) => !item.disabled || stored.includes(`"${item.ref}"`)).map((item) => ({ value: item.ref, label: item.label }));
    return { reward: choices(context.items), quest: choices(context.questItems) };
  }, [context.items, context.questItems, start, quest]);
  const stageOptions = useMemo(() => [{ value: '', label: f.noCondition }, ...context.stages.map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))], [context.stages, dictionary, f.noCondition]);

  // As saving decides: nobody else knows of a draft, and an ended quest whose veil came down stays gone
  const othersSeeVeil =
    status !== 'draft' && visibility === 'selected' && veilOn && showsVeil(status, start && quest ? { status: start.status, veil: Boolean(start.veil), row: quest.veilRow !== null } : null);

  const originLabel = (originId ? props.graph?.byId.get(originId)?.payload.title : undefined) ?? originText.trim();

  // The next step starts at its beginning, for the eye and for screen readers
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    form.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    form.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }, [step]);
  const go = (next: Step) => {
    moved.current = next !== step;
    setStep(next);
  };

  const save = (status: QuestStatus) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(f.titleRequired);
      go('task');
      return;
    }
    const cleanObjectives = objectives
      .filter((objective) => objective.text.trim())
      .map(({ hidden, reward: partial, ...objective }) => {
        const part = partial ? toReward(partial) : null;
        return { ...objective, text: objective.text.trim(), hidden, ...(part && hasReward(part) ? { reward: part } : {}) };
      });
    const advanceReward = advance ? toReward(advance) : null;
    const cleanText = text.trim();
    const hints = Object.fromEntries(Object.entries(passages.hints).filter(([id]) => cleanText.includes(`@[veil:${id}]`)));
    const payload: QuestPayload = {
      v: 1,
      title: cleanTitle,
      summary: summary.trim(),
      text: cleanText,
      status,
      origin: { worldId: originId, text: originText.trim() },
      contractors: { parties, characters },
      involved: involved
        .filter((row) => (row.kind === 'name' ? row.name.trim() : row.id))
        .map((row) => ({ ref: row.kind === 'world' && row.id ? worldRef(row.id) : row.kind === 'party' && row.id ? `party:${row.id}` : null, name: row.kind === 'name' ? row.name.trim() : '', role: row.role })),
      objectives: cleanObjectives.filter((objective) => !objective.hidden).map(({ hidden: _hidden, ...objective }) => objective),
      reward: toReward(rewardInput, rewardText.trim()),
      deadline: deadline && props.calendar ? clampDate(props.calendar, deadline) : null,
      ...(visibility === 'selected' ? { audience, ...(veilOn ? { veil: { hint: veilHint.trim().slice(0, QUEST_LIMITS.veilHint) } } : {}) } : {}),
      kind,
      category,
      ...(Object.keys(hints).length > 0 ? { veils: hints } : {}),
      ...(advanceReward && hasReward(advanceReward) ? { advance: advanceReward } : {}),
      paper: paperValue.paper,
      ...(paperValue.image ? { image: paperValue.image } : {}),
      board: paperValue.board === DIRECT ? null : paperValue.board,
      ...(questEnding(status) && endNote.trim() ? { endNote: endNote.trim() } : {}),
    };
    setError(null);
    props.onSave({
      payload,
      visibility,
      notes,
      hiddenObjectives: cleanObjectives.filter((objective) => objective.hidden).map(({ hidden: _hidden, ...objective }) => objective),
      items,
      fragments: passages.drafts,
    });
  };

  const index = STEPS.indexOf(step);
  const following = STEPS[index + 1];
  const before = STEPS[index - 1];
  // Enter in a field or on a choice never releases a quest that is still being written: only the button does
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!drafted) save(status);
    else if (following === 'goals' || following === 'paper') {
      if (step === 'task' && !title.trim()) setError(f.titleRequired);
      else {
        setError(null);
        go(following);
      }
    }
  };

  /** Chosen, but not among the boxes: they stay chosen, so the form says so */
  const others = parties.filter((id) => !context.parties.some((party) => party.id === id)).length + characters.filter((id) => !context.characters.some((character) => character.id === id)).length;
  const rewardProps = { dictionary, book: context.book, itemOptions: itemOptions.reward, stageOptions: context.stages.length > 0 ? stageOptions : null };
  // The preview shows the paper as players get it
  const shownGoals = objectives.filter((objective) => !objective.hidden);
  return (
    <>
    <form ref={form} className="max-w-5xl space-y-6" onSubmit={submit} noValidate data-own-head>
      {/* A quest being written is only kept up here; releasing it stays at the end of the last step */}
      <FormTop cancel={f.cancel} onCancel={props.onCancel} save={drafted ? f.saveDraft : f.save} onSave={drafted ? () => save('draft') : undefined} busy={props.busy} />
      <header className="realm-on-picture space-y-1">
        <h1 className="realm-module-header__title">{quest ? f.editTitle : f.createTitle}</h1>
        <p className="text-fg-secondary">
          {formatMessage(f.stepOf, { step: index + 1, total: STEPS.length })}
          {drafted && ` · ${f.draftHint}`}
        </p>
      </header>
      <Tabs tabs={STEPS.map((id) => ({ id, label: f.stepNames[id] }))} value={step} onChange={setStep} label={f.steps} idPrefix="quest-step" className="realm-tabs--fill" />
      {error && <Alert tone="danger">{error}</Alert>}

      <div {...tabPanelProps('quest-step', 'task', step === 'task')} className="space-y-10">
        <div className="space-y-4">
          <TextField label={f.title} value={title} onChange={setTitle} required maxLength={QUEST_LIMITS.title} />
          <TextField label={f.summary} value={summary} onChange={setSummary} maxLength={QUEST_LIMITS.summary} hint={f.summaryHint} />
          <MentionField label={f.text} value={text} onChange={setText} maxLength={QUEST_LIMITS.text} secrets={passages.secrets} hint={f.textHint} />
          {passages.drawer}
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label={f.category} value={category} onChange={setCategory} options={props.settings.categories.map((entry) => ({ value: entry.id, label: props.categoryName(entry.id) }))} />
            {!drafted && <SelectField label={t.statusLabel} value={status} onChange={setStatus} options={QUEST_STATUSES.map((value) => ({ value, label: t.statuses[value] }))} hint={f.statusHint} />}
          </div>
          {!drafted && questEnding(status) && <TextField label={t.ending.note} value={endNote} onChange={setEndNote} maxLength={QUEST_LIMITS.endNote} hint={t.ending.noteHint} />}
        </div>

        <Section title={f.giver}>
          <div className="grid gap-4 sm:grid-cols-2">
            <WorldPicker label={f.origin} graph={props.graph} value={originId} onChange={setOriginId} kind="any" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
            <TextField label={f.originText} value={originText} onChange={setOriginText} maxLength={QUEST_LIMITS.originText} hint={f.originTextHint} />
          </div>
        </Section>

        <Section title={f.takers}>
          <SegmentedControl label={f.takers} value={kind} onChange={setKind} options={QUEST_KINDS.map((value) => ({ value, label: t.kinds[value] }))} />
          <p className="text-2xs text-fg-muted">{kind === 'party' ? f.kindPartyHint : f.kindSingleHint}</p>
          {context.characters.length === 0 && (playersUnread() || context.parties.length === 0) && <p className="text-2xs text-fg-muted">{playersUnread() ?? f.noContractors}</p>}
          {context.parties.length + context.characters.length > 0 && (
            <div className="realm-surface realm-check-list">
              {context.parties.map((party) => (
                <Checkbox key={party.id} label={party.name} checked={parties.includes(party.id)} onChange={(on) => setParties((list) => toggle(list, party.id, on))} />
              ))}
              {context.characters.map((character) => (
                <Checkbox key={character.id} label={character.name} checked={characters.includes(character.id)} onChange={(on) => setCharacters((list) => toggle(list, character.id, on))} />
              ))}
            </div>
          )}
          {others > 0 && <p className="text-2xs text-fg-secondary">{formatMessage(dictionary.codex.audience.more, { count: others })}</p>}
        </Section>

        <Section title={f.visibility}>
          <ChoiceRows
            label={f.visibility}
            hideLabel
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: 'party', label: f.visibilityAll },
              { value: 'selected', label: f.visibilitySelected },
              // Released before a quest could name its readers
              ...(visibility === 'gm' || (quest && !drafted && questShare(quest) === 'gm') ? [{ value: 'gm' as const, label: f.visibilityDmOnly, detail: f.visibilityDmHint }] : []),
            ]}
          />
          {visibility === 'selected' && (
            <>
              <AudiencePicker value={audience} onChange={setAudience} options={{ parties: context.parties, characters: context.characters }} t={dictionary.codex.audience} />
              <Toggle label={f.questVeil} description={f.questVeilHint} checked={veilOn} onChange={setVeilOn} />
              {veilOn && <TextField label={f.questVeilText} value={veilHint} onChange={setVeilHint} maxLength={QUEST_LIMITS.veilHint} hint={f.questVeilTextHint} />}
            </>
          )}
        </Section>
      </div>

      <div {...tabPanelProps('quest-step', 'goals', step === 'goals')} className="space-y-10">
        <Section title={t.objectives} hint={f.objectivesHint}>
          {objectives.length > 0 && (
            <ol className="grid gap-4">
              {objectives.map((row, position) => {
                const update = (change: Partial<ObjectiveRow>) => setObjectives((list) => list.map((entry) => (entry.id === row.id ? { ...entry, ...change } : entry)));
                const marks = [row.hidden ? f.hiddenMark : null, row.state !== 'open' ? t.objectiveStates[row.state] : null].filter(Boolean);
                return (
                  <li key={row.id} className="space-y-3">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                      <TextField label={`${f.objective} ${position + 1}`} value={row.text} onChange={(value) => update({ text: value })} maxLength={QUEST_LIMITS.objective} />
                      <ActionMenu
                        label={formatMessage(f.objectiveActions, { number: position + 1 })}
                        items={[
                          { id: 'hidden', label: row.hidden ? f.show : f.hide, onSelect: () => update({ hidden: !row.hidden }) },
                          { id: 'partial', label: row.reward ? f.removePartial : f.addPartial, onSelect: () => update({ reward: row.reward ? null : rewardState(undefined) }) },
                          ...OBJECTIVE_STATES.map((state: ObjectiveState, at) => ({ id: state, label: t.objectiveStates[state], selected: row.state === state, separated: at === 0, onSelect: () => update({ state }) })),
                          { id: 'remove', label: f.remove, tone: 'danger', separated: true, onSelect: () => removeObjective(row, position + 1) },
                        ]}
                      />
                    </div>
                    {marks.length > 0 && <p className="text-2xs text-fg-secondary">{marks.join(' · ')}</p>}
                    {row.reward && (
                      <fieldset className="min-w-0 pb-4 pl-4 sm:pl-8">
                        <legend className="realm-field-label mb-2">{f.partialReward}</legend>
                        <RewardFields value={row.reward} onChange={(value) => update({ reward: value })} {...rewardProps} />
                      </fieldset>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {objectives.length < QUEST_LIMITS.objectives && (
            <Button type="button" variant="ghost" icon="plus" onClick={() => setObjectives((list) => [...list, { id: uuidV7(), text: '', state: 'open', hidden: false, reward: null }])}>
              {f.addObjective}
            </Button>
          )}
        </Section>

        <Section title={t.items.title} hint={t.items.form.hint}>
          <QuestItemsField
            value={items}
            onChange={setItems}
            context={context}
            dictionary={dictionary}
            options={itemOptions.quest}
            goals={objectives.filter(({ text }) => text.trim()).map(({ id, text, hidden }) => ({ id, text: text.trim(), hidden }))}
            stored={quest?.stored.items}
          />
        </Section>

        <Section title={t.reward} hint={f.rewardHint}>
          <RewardFields value={rewardInput} onChange={setRewardInput} {...rewardProps} />
          <TextField label={f.rewardText} value={rewardText} onChange={setRewardText} rows={2} maxLength={QUEST_LIMITS.rewardText} hint={f.rewardTextHint} />
          <Toggle label={f.hasAdvance} description={f.advanceHint} checked={advance !== null} onChange={(on) => setAdvance(on ? rewardState(undefined) : null)} />
          {advance && <RewardFields value={advance} onChange={setAdvance} {...rewardProps} />}
          {props.calendar && (
            <>
              <Toggle label={f.hasDeadline} description={f.deadlineHint} checked={deadline !== null} onChange={(on) => setDeadline(on ? props.calendar!.current : null)} />
              {deadline && <GameDateFields calendar={props.calendar} value={deadline} onChange={setDeadline} dictionary={dictionary} />}
            </>
          )}
        </Section>

        <Section title={t.involved}>
          {involved.map((row) => {
            const update = (change: Partial<InvolvedRow>) => setInvolved((list) => list.map((entry) => (entry.key === row.key ? { ...entry, ...change } : entry)));
            return (
              <div key={row.key} className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_10rem_auto] sm:items-end">
                <SelectField
                  label={f.involvedKind}
                  value={row.kind}
                  onChange={(kind) => update({ kind, id: null })}
                  options={[
                    { value: 'world', label: f.involvedWorld },
                    { value: 'party', label: f.involvedParty },
                    { value: 'name', label: f.involvedName },
                  ]}
                />
                {row.kind === 'world' ? (
                  <WorldPicker label={f.involvedWho} graph={props.graph} value={row.id} onChange={(id) => update({ id })} kind="any" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
                ) : row.kind === 'party' ? (
                  <SelectField label={f.involvedWho} value={row.id ?? ''} onChange={(id) => update({ id: id || null })} options={[{ value: '', label: f.pickParty }, ...context.parties.map((party) => ({ value: party.id, label: party.name }))]} />
                ) : (
                  <TextField label={f.involvedWho} value={row.name} onChange={(name) => update({ name })} maxLength={QUEST_LIMITS.name} />
                )}
                <SelectField label={f.role} value={row.role} onChange={(role) => update({ role })} options={INVOLVED_ROLES.map((role) => ({ value: role, label: t.roles[role] }))} />
                <Button type="button" variant="danger" className="justify-self-start" onClick={() => setInvolved((list) => list.filter((entry) => entry.key !== row.key))}>
                  {f.remove}
                </Button>
              </div>
            );
          })}
          {involved.length < QUEST_LIMITS.involved && (
            <Button type="button" variant="ghost" icon="plus" onClick={() => setInvolved((list) => [...list, { key: uuidV7(), kind: 'world', id: null, name: '', role: 'support' }])}>
              {f.addInvolved}
            </Button>
          )}
        </Section>
      </div>

      <div {...tabPanelProps('quest-step', 'paper', step === 'paper')} className="space-y-10">
        <PaperFields
          dictionary={dictionary}
          campaignId={props.campaignId}
          keys={context.keys}
          identity={props.identity}
          value={paperValue}
          onChange={setPaperValue}
          boards={props.boards}
          onNewBoard={props.newBoard ? () => setBoardDialog(true) : undefined}
          preview={{
            kicker: [categoryOfOne(props.categoryName(category), t), originLabel].filter(Boolean).join(' · '),
            title: title.trim() || f.title,
            body: summary.trim(),
            state: questEnding(status) ?? 'open',
            badge: status === 'draft' ? { label: t.boards.draft } : null,
            footLeft: deadline && props.calendar ? formatMessage(t.boards.until, { date: formatGameDay(props.calendar, deadline, dictionary.calendar.formats) }) : kind === 'single' ? t.boards.forSingle : t.boards.forParty,
            footRight: rewardShort(toReward(rewardInput), { book: context.book, dictionary, lang: props.lang }),
            progress: shownGoals.length > 0 ? { done: shownGoals.filter((objective) => objective.state === 'done').length, total: shownGoals.length } : null,
            sign: originLabel || null,
          }}
          veiled={othersSeeVeil}
        />
        <Section title={t.notes} hint={f.notesHint}>
          <TextField label={t.notes} value={notes} onChange={setNotes} rows={4} maxLength={QUEST_LIMITS.notes} hideLabel />
        </Section>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-x-8 gap-y-3">
        {before && (
          <Button type="button" variant="ghost" icon="arrow-left" className="mr-auto" onClick={() => go(before)} disabled={props.busy}>
            {f.back}
          </Button>
        )}
        {drafted && (
          <Button type="button" variant="ghost" className="max-sm:order-last max-sm:w-full" onClick={() => save('draft')} disabled={props.busy}>
            {f.saveDraft}
          </Button>
        )}
        {drafted && !following ? (
          <Button key="release" type="button" variant="primary" className={before ? 'max-sm:flex-1' : 'max-sm:w-full'} onClick={() => save('offered')} busy={props.busy}>
            {f.release}
          </Button>
        ) : (
          <Button key="next" type="submit" variant="primary" className={before ? 'max-sm:flex-1' : 'max-sm:w-full'} busy={props.busy}>
            {drafted && (following === 'goals' || following === 'paper') ? f.next[following] : f.save}
          </Button>
        )}
      </div>
    </form>
    {props.newBoard && boardDialog && (
      // Outside the form: Enter in the board's name must not submit the quest
      <BoardDialog
        initial={NEW_BOARD}
        campaignId={props.campaignId}
        dictionary={dictionary}
        keys={context.keys}
        identity={props.identity}
        graph={props.graph}
        reloadGraph={props.reloadGraph}
        whereabouts={props.newBoard.whereabouts}
        recipients={props.newBoard.recipients}
        shops={props.newBoard.shops}
        shopsOff={false}
        onSaved={async (id) => {
          await props.newBoard?.onCreated();
          setPaperValue((current) => ({ ...current, board: id }));
          setBoardDialog(false);
        }}
        onCancel={() => setBoardDialog(false)}
      />
    )}
    </>
  );
}

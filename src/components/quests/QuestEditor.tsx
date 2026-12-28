/**
 * Quest editor (phase Q, DM roles): text with secret passages, status,
 * kind, category, visibility with an optional veil, origin, contractors,
 * others involved, objectives (visible or hidden, with partial rewards),
 * advance, reward, deadline and DM notes.
 */
import { useMemo, useState, type SubmitEvent, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { formatMessage } from '../../lib/ui/format';
import AudiencePicker from '../codex/AudiencePicker';
import WorldPicker from '../world/WorldPicker';
import MentionField from '../mentions/MentionField';
import { useSecretPassages } from '../mentions/SecretPassages';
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
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { clampDate, type CalendarPayload, type GameDate } from '../../lib/calendar';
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
  type InvolvedRole,
  type ObjectiveState,
  type QuestKind,
  type QuestPayload,
  type QuestObjective,
  type QuestSettingsPayload,
  type QuestStatus,
} from '../../lib/quests/quest';
import { questShare, type OpenQuest, type QuestRecipients, type QuestVisibility } from '../../lib/quests';

export interface QuestDraft {
  payload: QuestPayload;
  visibility: QuestVisibility;
  notes: string;
  hiddenObjectives: QuestObjective[];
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

function Fieldset({ legend, children, hint }: { legend: string; children: ReactNode; hint?: string }) {
  return (
    <fieldset className="space-y-3 rounded-lg border border-line-subtle bg-surface p-4">
      <legend className="px-1 text-sm font-semibold text-heading">{legend}</legend>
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
  const [title, setTitle] = useState(start?.title ?? '');
  const [summary, setSummary] = useState(start?.summary ?? '');
  const [text, setText] = useState(start?.text ?? '');
  const [status, setStatus] = useState<QuestStatus>(start?.status ?? 'draft');
  const [endNote, setEndNote] = useState(start?.endNote ?? '');
  const [visibility, setVisibility] = useState<QuestVisibility>(quest ? questShare(quest) : 'party');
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
  const itemOptions = useMemo(() => context.items.map((item) => ({ value: item.ref, label: item.label })), [context.items]);
  const stageOptions = useMemo(() => [{ value: '', label: f.noCondition }, ...context.stages.map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))], [context.stages, dictionary, f.noCondition]);

  const originLabel = (originId ? props.graph?.byId.get(originId)?.payload.title : undefined) ?? originText.trim();

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(f.titleRequired);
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
      fragments: passages.drafts,
    });
  };

  /** Chosen, but not among the boxes: they stay chosen, so the form says so */
  const others = parties.filter((id) => !context.parties.some((party) => party.id === id)).length + characters.filter((id) => !context.characters.some((character) => character.id === id)).length;
  return (
    <>
    <form className="space-y-5" onSubmit={submit} noValidate>
      <h2 className="font-serif text-xl font-bold text-heading">{quest ? f.editTitle : f.createTitle}</h2>
      {error && <Alert tone="danger">{error}</Alert>}

      <Fieldset legend={f.basics}>
        <TextField label={f.title} value={title} onChange={setTitle} required maxLength={QUEST_LIMITS.title} />
        <TextField label={f.summary} value={summary} onChange={setSummary} maxLength={QUEST_LIMITS.summary} hint={f.summaryHint} />
        <MentionField label={f.text} value={text} onChange={setText} maxLength={QUEST_LIMITS.text} secrets={passages.secrets} hint={f.textHint} />
        {passages.drawer}
        <SelectField label={t.statusLabel} value={status} onChange={setStatus} options={QUEST_STATUSES.map((value) => ({ value, label: t.statuses[value] }))} hint={f.statusHint} />
        {questEnding(status) && <TextField label={t.ending.note} value={endNote} onChange={setEndNote} maxLength={QUEST_LIMITS.endNote} hint={t.ending.noteHint} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <SegmentedControl label={f.kind} value={kind} onChange={setKind} options={QUEST_KINDS.map((value) => ({ value, label: t.kinds[value] }))} />
          <SelectField label={f.category} value={category} onChange={setCategory} options={props.settings.categories.map((entry) => ({ value: entry.id, label: props.categoryName(entry.id) }))} />
        </div>
        <p className="text-2xs text-fg-muted">{kind === 'party' ? f.kindPartyHint : f.kindSingleHint}</p>
      </Fieldset>

      <Fieldset legend={dictionary.quests.boards.editor.paper}>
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
            kicker: [props.categoryName(category), originLabel].filter(Boolean).join(' · '),
            title: title.trim() || f.title,
            body: summary.trim(),
            footLeft: kind === 'single' ? dictionary.quests.boards.forSingle : dictionary.quests.boards.forParty,
            progress: objectives.length > 0 ? { done: objectives.filter((objective) => objective.state === 'done').length, total: objectives.length } : null,
            sign: originLabel || null,
          }}
        />
      </Fieldset>

      <Fieldset legend={f.visibility} hint={f.releaseHint}>
        <SegmentedControl
          label={f.visibility}
          value={visibility === 'gm' ? 'party' : visibility}
          onChange={setVisibility}
          options={[
            { value: 'party', label: f.visibilityAll },
            { value: 'selected', label: f.visibilitySelected },
          ]}
        />
        {visibility === 'selected' && (
          <>
            <AudiencePicker value={audience} onChange={setAudience} options={{ parties: context.parties, characters: context.characters }} t={dictionary.codex.audience} />
            <Checkbox label={f.questVeil} description={f.questVeilHint} checked={veilOn} onChange={setVeilOn} />
            {veilOn && <TextField label={f.questVeilText} value={veilHint} onChange={setVeilHint} maxLength={QUEST_LIMITS.veilHint} hint={f.questVeilTextHint} />}
          </>
        )}
      </Fieldset>

      <Fieldset legend={f.people}>
        <WorldPicker label={f.origin} graph={props.graph} value={originId} onChange={setOriginId} kind="any" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
        <TextField label={f.originText} value={originText} onChange={setOriginText} maxLength={QUEST_LIMITS.originText} hint={f.originTextHint} />
        <div className="space-y-2">
          <p className="text-xs font-medium text-fg-secondary">{t.contractors}</p>
          {context.characters.length === 0 && (playersUnread() || context.parties.length === 0) && <p className="text-2xs text-fg-muted">{playersUnread() ?? f.noContractors}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {context.parties.map((party) => (
              <Checkbox key={party.id} label={party.name} checked={parties.includes(party.id)} onChange={(on) => setParties((list) => toggle(list, party.id, on))} />
            ))}
            {context.characters.map((character) => (
              <Checkbox key={character.id} label={character.name} checked={characters.includes(character.id)} onChange={(on) => setCharacters((list) => toggle(list, character.id, on))} />
            ))}
          </div>
          {others > 0 && <p className="text-2xs text-fg-secondary">{formatMessage(dictionary.codex.audience.more, { count: others })}</p>}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-fg-secondary">{t.involved}</p>
          {involved.map((row) => {
            const update = (change: Partial<InvolvedRow>) => setInvolved((list) => list.map((entry) => (entry.key === row.key ? { ...entry, ...change } : entry)));
            return (
              <div key={row.key} className="grid gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 sm:grid-cols-[10rem_minmax(0,1fr)_9rem_auto] sm:items-end">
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
                <Button type="button" variant="ghost" icon="trash" aria-label={f.remove} onClick={() => setInvolved((list) => list.filter((entry) => entry.key !== row.key))} />
              </div>
            );
          })}
          {involved.length < QUEST_LIMITS.involved && (
            <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setInvolved((list) => [...list, { key: uuidV7(), kind: 'world', id: null, name: '', role: 'support' }])}>
              {f.addInvolved}
            </Button>
          )}
        </div>
      </Fieldset>

      <Fieldset legend={t.objectives} hint={f.objectivesHint}>
        {objectives.map((row, index) => {
          const update = (change: Partial<ObjectiveRow>) => setObjectives((list) => list.map((entry) => (entry.id === row.id ? { ...entry, ...change } : entry)));
          return (
            <div key={row.id} className="space-y-3 rounded-md border border-line-subtle bg-surface-sunken p-3">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto_auto] sm:items-end">
                <TextField label={`${f.objective} ${index + 1}`} value={row.text} onChange={(value) => update({ text: value })} maxLength={QUEST_LIMITS.objective} />
                <SelectField label={f.objectiveState} value={row.state} onChange={(state: ObjectiveState) => update({ state })} options={OBJECTIVE_STATES.map((state) => ({ value: state, label: t.objectiveStates[state] }))} />
                <Checkbox label={f.hidden} checked={row.hidden} onChange={(hidden) => update({ hidden })} className="sm:pb-2" />
                <Button type="button" variant="ghost" icon="trash" aria-label={f.remove} onClick={() => setObjectives((list) => list.filter((entry) => entry.id !== row.id))} />
              </div>
              <Checkbox label={f.partialReward} checked={row.reward !== null} onChange={(on) => update({ reward: on ? rewardState(undefined) : null })} />
              {row.reward && <RewardFields value={row.reward} onChange={(value) => update({ reward: value })} dictionary={dictionary} book={context.book} itemOptions={itemOptions} stageOptions={context.stages.length > 0 ? stageOptions : null} />}
            </div>
          );
        })}
        {objectives.length < QUEST_LIMITS.objectives && (
          <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setObjectives((list) => [...list, { id: uuidV7(), text: '', state: 'open', hidden: false, reward: null }])}>
            {f.addObjective}
          </Button>
        )}
      </Fieldset>

      <Fieldset legend={f.advance} hint={f.advanceHint}>
        <Checkbox label={f.hasAdvance} checked={advance !== null} onChange={(on) => setAdvance(on ? rewardState(undefined) : null)} />
        {advance && <RewardFields value={advance} onChange={setAdvance} dictionary={dictionary} book={context.book} itemOptions={itemOptions} stageOptions={context.stages.length > 0 ? stageOptions : null} />}
      </Fieldset>

      <Fieldset legend={t.reward} hint={f.rewardHint}>
        <RewardFields value={rewardInput} onChange={setRewardInput} dictionary={dictionary} book={context.book} itemOptions={itemOptions} stageOptions={context.stages.length > 0 ? stageOptions : null} />
        <TextField label={f.rewardText} value={rewardText} onChange={setRewardText} rows={2} maxLength={QUEST_LIMITS.rewardText} hint={f.rewardTextHint} />
      </Fieldset>

      <Fieldset legend={t.deadline}>
        {!props.calendar ? (
          <p className="text-2xs text-fg-muted">{f.noCalendar}</p>
        ) : (
          <>
            <Checkbox label={f.hasDeadline} checked={deadline !== null} onChange={(on) => setDeadline(on ? props.calendar!.current : null)} />
            {deadline && <GameDateFields calendar={props.calendar} value={deadline} onChange={setDeadline} dictionary={dictionary} />}
          </>
        )}
      </Fieldset>

      <Fieldset legend={t.notes} hint={f.notesHint}>
        <TextField label={t.notes} value={notes} onChange={setNotes} rows={4} maxLength={QUEST_LIMITS.notes} hideLabel />
      </Fieldset>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={props.busy}>
          {f.save}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel} disabled={props.busy}>
          {f.cancel}
        </Button>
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

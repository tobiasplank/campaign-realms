/**
 * Quest editor (phase Q, DM roles): text, status, visibility, origin,
 * contractors, others involved, objectives (visible or hidden), reward,
 * deadline and DM notes.
 */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import NumberField from '../base/NumberField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import AudiencePicker from '../codex/AudiencePicker';
import WorldPicker from '../world/WorldPicker';
import MentionTextEditor from '../mentions/MentionTextEditor';
import type { QuestContext } from './QuestsApp';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { STANDARD_COINS } from '../../lib/campaign/currency';
import { clampDate, type CalendarPayload, type GameDate } from '../../lib/calendar';
import { stageName } from '../../lib/items/conditions';
import { parseWorldRef, worldRef, type WorldGraph } from '../../lib/world';
import {
  INVOLVED_ROLES,
  OBJECTIVE_STATES,
  QUEST_LIMITS,
  QUEST_STATUSES,
  emptyReward,
  type InvolvedRole,
  type ObjectiveState,
  type QuestPayload,
  type QuestObjective,
  type QuestRewardItem,
  type QuestStatus,
} from '../../lib/quests/quest';
import type { OpenQuest, QuestVisibility } from '../../lib/quests';

export interface QuestDraft {
  payload: QuestPayload;
  visibility: QuestVisibility;
  notes: string;
  hiddenObjectives: QuestObjective[];
}

interface QuestEditorProps {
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
}

interface ObjectiveRow extends QuestObjective {
  hidden: boolean;
}

interface InvolvedRow {
  key: string;
  /** 'world' (node), 'party' or 'name' */
  kind: 'world' | 'party' | 'name';
  id: string | null;
  name: string;
  role: InvolvedRole;
}

interface ItemRow extends QuestRewardItem {
  key: string;
}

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
  const [visibility, setVisibility] = useState<QuestVisibility>(start?.audience ? 'selected' : quest?.visibility === 'party' ? 'party' : quest ? 'gm' : 'party');
  const [audience, setAudience] = useState(start?.audience ?? 'gm');
  const [originId, setOriginId] = useState<string | null>(start?.origin.worldId ?? null);
  const [originText, setOriginText] = useState(start?.origin.text ?? '');
  const [parties, setParties] = useState<string[]>(start?.contractors.parties ?? []);
  const [characters, setCharacters] = useState<string[]>(start?.contractors.characters ?? []);
  const [involved, setInvolved] = useState<InvolvedRow[]>(() => (start?.involved ?? []).map(involvedRow));
  const [objectives, setObjectives] = useState<ObjectiveRow[]>(() => [
    ...(start?.objectives ?? []).map((objective) => ({ ...objective, hidden: false })),
    ...(quest?.secret?.payload.objectives ?? []).map((objective) => ({ ...objective, hidden: true })),
  ]);
  const reward = start?.reward ?? emptyReward();
  const [xp, setXp] = useState<number | null>(reward.xp || null);
  const [coins, setCoins] = useState<Record<string, number | null>>(reward.coins);
  const [items, setItems] = useState<ItemRow[]>(() => reward.items.map((item) => ({ ...item, key: uuidV7() })));
  const [rewardText, setRewardText] = useState(reward.text);
  const [deadline, setDeadline] = useState<GameDate | null>(start?.deadline ?? null);
  const [notes, setNotes] = useState(quest?.secret?.payload.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  const worldCreate = useMemo(() => ({ campaignId: props.campaignId, keys: context.keys, identity: props.identity, onCreated: props.reloadGraph }), [props.campaignId, context.keys, props.identity, props.reloadGraph]);
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((other) => other !== id));
  const itemOptions = useMemo(() => [{ value: '', label: f.pickItem }, ...context.items.map((item) => ({ value: item.ref, label: item.label }))], [context.items, f.pickItem]);
  const stageOptions = useMemo(() => [{ value: '', label: f.noCondition }, ...context.stages.map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))], [context.stages, dictionary, f.noCondition]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(f.titleRequired);
      return;
    }
    const cleanObjectives = objectives.filter((objective) => objective.text.trim()).map(({ hidden, ...objective }) => ({ ...objective, text: objective.text.trim(), hidden }));
    const cleanCoins = Object.fromEntries(Object.entries(coins).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0));
    const payload: QuestPayload = {
      v: 1,
      title: cleanTitle,
      summary: summary.trim(),
      text: text.trim(),
      status,
      origin: { worldId: originId, text: originText.trim() },
      contractors: { parties, characters },
      involved: involved
        .filter((row) => (row.kind === 'name' ? row.name.trim() : row.id))
        .map((row) => ({ ref: row.kind === 'world' && row.id ? worldRef(row.id) : row.kind === 'party' && row.id ? `party:${row.id}` : null, name: row.kind === 'name' ? row.name.trim() : '', role: row.role })),
      objectives: cleanObjectives.filter((objective) => !objective.hidden).map(({ hidden: _hidden, ...objective }) => objective),
      reward: {
        xp: xp ?? 0,
        coins: cleanCoins,
        items: items.filter((item) => item.ref && item.quantity > 0).map(({ key: _key, ...item }) => ({ ref: item.ref, quantity: item.quantity, ...(item.condition ? { condition: item.condition } : {}) })),
        text: rewardText.trim(),
      },
      deadline: deadline && props.calendar ? clampDate(props.calendar, deadline) : null,
      ...(visibility === 'selected' ? { audience } : {}),
    };
    setError(null);
    props.onSave({
      payload,
      visibility,
      notes,
      hiddenObjectives: cleanObjectives.filter((objective) => objective.hidden).map(({ hidden: _hidden, ...objective }) => objective),
    });
  };

  return (
    <form className="space-y-5" onSubmit={submit} noValidate>
      <h2 className="font-serif text-xl font-bold text-heading">{quest ? f.editTitle : f.createTitle}</h2>
      {error && <Alert tone="danger">{error}</Alert>}

      <Fieldset legend={f.basics}>
        <TextField label={f.title} value={title} onChange={setTitle} required maxLength={QUEST_LIMITS.title} />
        <TextField label={f.summary} value={summary} onChange={setSummary} maxLength={QUEST_LIMITS.summary} hint={f.summaryHint} />
        <MentionTextEditor label={f.text} value={text} onChange={setText} maxLength={QUEST_LIMITS.text} />
        <SelectField label={t.statusLabel} value={status} onChange={setStatus} options={QUEST_STATUSES.map((value) => ({ value, label: t.statuses[value] }))} hint={f.statusHint} />
      </Fieldset>

      <Fieldset legend={f.visibility}>
        <SegmentedControl
          label={f.visibility}
          value={visibility}
          onChange={setVisibility}
          options={[
            { value: 'party', label: f.visibilityAll },
            { value: 'selected', label: f.visibilitySelected },
            { value: 'gm', label: f.visibilityDm },
          ]}
        />
        {visibility === 'selected' && <AudiencePicker value={audience} onChange={setAudience} options={{ parties: context.parties, characters: context.characters }} t={dictionary.codex.audience} />}
        {visibility === 'gm' && <p className="text-2xs text-fg-muted">{f.visibilityDmHint}</p>}
      </Fieldset>

      <Fieldset legend={f.people}>
        <WorldPicker label={f.origin} graph={props.graph} value={originId} onChange={setOriginId} kind="any" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
        <TextField label={f.originText} value={originText} onChange={setOriginText} maxLength={QUEST_LIMITS.originText} hint={f.originTextHint} />
        <div className="space-y-2">
          <p className="text-xs font-medium text-fg-secondary">{t.contractors}</p>
          {context.parties.length === 0 && context.characters.length === 0 && <p className="text-2xs text-fg-muted">{f.noContractors}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {context.parties.map((party) => (
              <Checkbox key={party.id} label={party.name} checked={parties.includes(party.id)} onChange={(on) => setParties((list) => toggle(list, party.id, on))} />
            ))}
            {context.characters.map((character) => (
              <Checkbox key={character.id} label={character.name} checked={characters.includes(character.id)} onChange={(on) => setCharacters((list) => toggle(list, character.id, on))} />
            ))}
          </div>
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
            <div key={row.id} className="grid gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto_auto] sm:items-end">
              <TextField label={`${f.objective} ${index + 1}`} value={row.text} onChange={(value) => update({ text: value })} maxLength={QUEST_LIMITS.objective} />
              <SelectField label={f.objectiveState} value={row.state} onChange={(state: ObjectiveState) => update({ state })} options={OBJECTIVE_STATES.map((state) => ({ value: state, label: t.objectiveStates[state] }))} />
              <Checkbox label={f.hidden} checked={row.hidden} onChange={(hidden) => update({ hidden })} className="sm:pb-2" />
              <Button type="button" variant="ghost" icon="trash" aria-label={f.remove} onClick={() => setObjectives((list) => list.filter((entry) => entry.id !== row.id))} />
            </div>
          );
        })}
        {objectives.length < QUEST_LIMITS.objectives && (
          <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setObjectives((list) => [...list, { id: uuidV7(), text: '', state: 'open', hidden: false }])}>
            {f.addObjective}
          </Button>
        )}
      </Fieldset>

      <Fieldset legend={t.reward} hint={f.rewardHint}>
        <NumberField label={f.xp} value={xp} onChange={setXp} min={0} max={QUEST_LIMITS.xp} optional />
        <div className="grid gap-2 sm:grid-cols-5">
          {STANDARD_COINS.map((coin) => (
            <NumberField
              key={coin}
              label={dictionary.currencies.coins[coin].name}
              value={coins[coin] ?? null}
              onChange={(value) => setCoins((current) => ({ ...current, [coin]: value }))}
              min={0}
              max={QUEST_LIMITS.coins}
              optional
            />
          ))}
        </div>
        {items.map((row) => {
          const update = (change: Partial<ItemRow>) => setItems((list) => list.map((entry) => (entry.key === row.key ? { ...entry, ...change } : entry)));
          return (
            <div key={row.key} className="grid gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 sm:grid-cols-[minmax(0,1fr)_7rem_10rem_auto] sm:items-end">
              <SelectField label={f.item} value={row.ref} onChange={(ref) => update({ ref })} options={itemOptions} />
              <NumberField label={f.quantity} value={row.quantity} onChange={(value) => update({ quantity: value ?? 1 })} min={1} max={QUEST_LIMITS.quantity} />
              {context.stages.length > 0 ? <SelectField label={f.condition} value={row.condition ?? ''} onChange={(condition) => update({ condition: condition || undefined })} options={stageOptions} /> : <span />}
              <Button type="button" variant="ghost" icon="trash" aria-label={f.remove} onClick={() => setItems((list) => list.filter((entry) => entry.key !== row.key))} />
            </div>
          );
        })}
        {items.length < QUEST_LIMITS.rewardItems && (
          <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setItems((list) => [...list, { key: uuidV7(), ref: '', quantity: 1 }])}>
            {f.addItem}
          </Button>
        )}
        <TextField label={f.rewardText} value={rewardText} onChange={setRewardText} rows={2} maxLength={QUEST_LIMITS.rewardText} hint={f.rewardTextHint} />
      </Fieldset>

      <Fieldset legend={t.deadline}>
        {!props.calendar ? (
          <p className="text-2xs text-fg-muted">{f.noCalendar}</p>
        ) : (
          <>
            <Checkbox label={f.hasDeadline} checked={deadline !== null} onChange={(on) => setDeadline(on ? props.calendar!.current : null)} />
            {deadline && (
              <div className="grid gap-2 sm:grid-cols-3">
                <NumberField label={dictionary.calendar.day} value={deadline.day} onChange={(day) => setDeadline({ ...deadline, day: day ?? 1 })} min={1} max={props.calendar.months[deadline.month]?.days ?? 1} />
                <SelectField
                  label={dictionary.calendar.month}
                  value={String(deadline.month)}
                  onChange={(month) => setDeadline(clampDate(props.calendar!, { ...deadline, month: Number(month) }))}
                  options={props.calendar.months.map((month, index) => ({ value: String(index), label: month.name }))}
                />
                <NumberField label={dictionary.calendar.year} value={deadline.year} onChange={(year) => setDeadline({ ...deadline, year: year ?? deadline.year })} min={-99_999} max={99_999} />
              </div>
            )}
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
  );
}

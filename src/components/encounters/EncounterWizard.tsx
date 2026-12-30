/**
 * Encounter wizard (encounter overhaul, phase E1): basics (title,
 * description for the players, secret DM notes, location, tags),
 * participants face to face by side, and a review. Prepared encounters are
 * saved for later; quick encounters skip the basics and start right away.
 * Loot and XP (E2) and the presentation (E3) come as further steps.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Wizard from '../base/wizard/Wizard';
import type { WizardStep } from '../base/wizard/types';
import WizardStepHeader from '../base/wizard/WizardStepHeader';
import TextField from '../base/TextField';
import type { PartyData } from '../campaign/workspace/usePartyData';
import WorldBreadcrumb from '../world/WorldBreadcrumb';
import WorldPicker from '../world/WorldPicker';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/encounters';
import '../../i18n/parts/items';
import '../../i18n/parts/world';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { parseWorldRef, worldRef, type WorldGraph } from '../../lib/world';
import {
  buildEncounterPayload,
  campCounts,
  campOf,
  draftOf,
  ENCOUNTER_DESCRIPTION_MAX,
  ENCOUNTER_NAME_MAX,
  ENCOUNTER_NOTES_MAX,
  type Camp,
  type EncounterDraft,
  type EncounterPayload,
  type ParticipantSource,
  type PreparedParticipant,
} from '../../lib/encounters/prepared';
import { aligned } from '../../lib/encounters/factionDraft';
import type { PreparedFaction } from '../../lib/encounters/factions';
import type { LootMode } from '../../lib/encounters/prepared';
import { movedPursuit } from '../../lib/encounters/placeSurroundings';
import type { SurpriseSeat } from '../../lib/encounters/surprise';
import type { CombatantImage } from '../../lib/encounters/events';
import { DEFAULT_PURSUIT } from '../../lib/encounters/pursuit';
import type { PursuitRules } from '../../lib/encounters/pursuitRules';
import { later } from '../base/Later';
import SegmentedControl from '../base/SegmentedControl';
import Toggle from '../base/Toggle';
import { StatBlockFailed } from '../content/useStatBlock';
import type { SourceOption } from '../../lib/encounters/sources';
import { formatMessage } from '../../lib/ui/format';
import ParticipantBoard from './ParticipantBoard';
import type { CharacterPicture } from './useCharacterPortraits';
import SlidesEditor from './SlidesEditor';
import LootStep, { LootItemsFailed, LootModeChooser } from './LootStep';
import { factsKey, opponentGroups, opponentsXp } from '../../lib/encounters/reward';
import type { AskedLootContext } from './useLootContext';
import { srdItemSlugs } from '../../lib/encounters/gear';
import { loadOpponentFacts } from '../../lib/encounters/opponents';
import type { OpponentFacts } from '../../lib/encounters/reward';
import { difficultyOf, partyBudget } from '../../lib/encounters/difficulty';
import type { MonsterData } from '../../lib/srd/schema';
import '../../styles/play.css';
import '../../styles/fight.css';

interface WizardData extends EncounterDraft {
  /** Tags as typed, separated by commas */
  tagsText: string;
  /** Quick encounters: seats of who is surprised at the start; null for the characters, as until someone chooses */
  surprised: ReadonlySet<string> | null;
}

/** Pursuits are rare: their fields load when one is planned */
const PursuitWizardFields = later(() => import('./PursuitWizardFields'));
const SurprisePicker = later(() => import('./SurprisePicker'), { spinner: true });

export interface EncounterWizardProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  pursuitRules: PursuitRules;
  campaignId: string;
  keys: CampaignKeys | null;
  identity: Identity;
  /** 'quick' skips the basics and starts at once */
  mode: 'prepared' | 'quick';
  initial: EncounterPayload | null;
  /** Editing an existing encounter: save from any step */
  editing: boolean;
  options: Record<ParticipantSource, SourceOption[]>;
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  /** Current member names of a party */
  partyMembers: (partyId: string) => string[];
  world: { graph: WorldGraph | null; create?: { campaignId: string; keys: CampaignKeys; identity: Identity; onCreated: () => Promise<void> } };
  /** Adventuring parties, which may become factions */
  parties: Pick<PartyData, 'parties' | 'memberships' | 'nameOf'>;
  /** Details of a participant source (stat block, card) */
  details: (option: Pick<SourceOption, 'source' | 'ref' | 'name'>) => ReactNode;
  /** Items and condition stages for the loot step (null while loading) */
  loot: AskedLootContext;
  /** The campaign's loot mode for new encounters */
  defaultLootMode: LootMode;
  xpUsed: boolean;
  /** Levels of the characters on our side */
  levelsOf: (participants: readonly PreparedParticipant[]) => number[];
  busy: boolean;
  cancelHref: string;
  /** Everyone who would stand in the fight, for the choice of who is surprised */
  seatsOf: (participants: readonly PreparedParticipant[]) => SurpriseSeat[];
  imagesFor: (participants: readonly PreparedParticipant[]) => Promise<ReadonlyMap<string, CombatantImage>>;
  portraits: ReadonlyMap<string, CharacterPicture>;
  onSubmit: (payload: EncounterPayload, surprised: ReadonlySet<string>) => void;
}

/** Every faction with who fights in it */
const reviewFactions = (factions: readonly PreparedFaction[], participants: readonly PreparedParticipant[]) => {
  const placed = aligned(factions, participants);
  return placed.factions.map((faction) => ({ faction, items: placed.members.filter((item) => item.faction === faction.id) }));
};

const splitTags = (text: string) => text.split(',').map((tag) => tag.trim()).filter(Boolean);

export default function EncounterWizard(props: EncounterWizardProps) {
  const { dictionary, mode, options, nameOf } = props;
  const t = dictionary.encounters;
  const w = t.wizard;
  const [data, setData] = useState<WizardData>(() => {
    const draft = draftOf(props.initial, props.defaultLootMode);
    // Without the loot step, suggestions pay what the opponents carry
    const lootMode = mode === 'quick' && draft.lootMode === 'semi' ? 'manual' : draft.lootMode;
    return { ...draft, lootMode, tagsText: draft.tags.join(', '), surprised: null };
  });
  const [dirty, setDirty] = useState(false);
  const update = (patch: Partial<WizardData>) => {
    setDirty(true);
    setData((current) => ({ ...current, ...patch }));
  };
  // Quick encounters have no basics step: they get a default name
  const payloadOf = (current: WizardData) =>
    buildEncounterPayload({ ...current, name: mode === 'quick' && !current.name.trim() ? t.quickName : current.name, tags: splitTags(current.tagsText) });

  // Stat block facts of the opponents (XP, type, gear), loaded as they are added
  const [facts, setFacts] = useState<Map<string, OpponentFacts> | null>(null);
  const [factsFailed, setFactsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const factKeys = [...new Set(opponentGroups(data.participants).flatMap((item) => factsKey(item) ?? []))].sort().join(',');
  const srdItems = useMemo(() => (props.loot.context ? srdItemSlugs(props.loot.context.items) : null), [props.loot.context]);
  useEffect(() => {
    if (!srdItems) return;
    let active = true;
    setFactsFailed(false);
    const creatures = new Map<string, Partial<MonsterData>>(options.creature.flatMap((option) => (option.statBlock ? [[option.ref, option.statBlock.data] as const] : [])));
    void loadOpponentFacts(factKeys ? factKeys.split(',') : [], creatures, srdItems).then(
      (found) => active && setFacts(found),
      () => active && setFactsFailed(true),
    );
    return () => {
      active = false;
    };
  }, [factKeys, options.creature, srdItems, attempt]);

  // Without the values an encounter would look harmless
  const factsMissing = props.loot.failed ? (
    <LootItemsFailed dictionary={props.dictionary} reason={props.loot.failed} retry={props.loot.retry} />
  ) : (
    factsFailed && <StatBlockFailed dictionary={props.dictionary} retry={() => setAttempt((count) => count + 1)} />
  );

  const counts = campCounts(data.participants, (id) => props.partyMembers(id).length);
  const locationId = data.location ? parseWorldRef(data.location) : null;

  const reviewDifficulty = (() => {
    if (!facts) return null;
    const xp = data.xp ?? opponentsXp(data.participants, facts);
    const budget = partyBudget(props.levelsOf(data.participants));
    const difficulty = difficultyOf(xp, budget);
    if (!difficulty) return null;
    return props.xpUsed ? formatMessage(t.loot.reviewXp, { xp, difficulty: t.loot.difficulties[difficulty] }) : t.loot.difficulties[difficulty];
  })();

  const seats = mode === 'quick' ? props.seatsOf(data.participants) : [];
  const surprised = data.surprised ?? new Set(seats.flatMap((seat) => (seat.side === 'players' ? [seat.id] : [])));

  const basics: WizardStep<WizardData> = {
    key: 'basics',
    label: w.basics,
    validate: (current) => (current.name.trim() ? null : t.nameRequired),
    render: ({ data: current, update: set }) => (
      <div className="space-y-5">
        <TextField label={t.name} value={current.name} onChange={(name) => set({ name })} maxLength={ENCOUNTER_NAME_MAX} required placeholder={t.namePlaceholder} />
        <TextField label={w.description} value={current.description} onChange={(description) => set({ description })} rows={4} maxLength={ENCOUNTER_DESCRIPTION_MAX} placeholder={w.descriptionPlaceholder} hint={w.descriptionHint} />
        <TextField label={w.dmNotes} value={current.dmNotes} onChange={(dmNotes) => set({ dmNotes })} rows={3} maxLength={ENCOUNTER_NOTES_MAX} placeholder={t.notesPlaceholder} hint={t.notesHint} />
        <WorldPicker
          label={w.location}
          graph={props.world.graph}
          value={current.location ? parseWorldRef(current.location) : null}
          onChange={(id) => set({ location: id ? worldRef(id) : null, pursuit: current.pursuit && movedPursuit(current.pursuit, props.world.graph, current.location ? parseWorldRef(current.location) : null, id) })}
          kind="place"
          labels={dictionary.world}
          types={dictionary.codex.types}
          create={props.world.create}
        />
        <TextField label={w.tags} value={current.tagsText} onChange={(tagsText) => set({ tagsText })} placeholder={w.tagsPlaceholder} hint={w.tagsHint} />
        <SlidesEditor dictionary={dictionary} campaignId={props.campaignId} slides={current.slides} onChange={(slides) => set({ slides })} />
      </div>
    ),
  };

  const participants: WizardStep<WizardData> = {
    key: 'participants',
    label: w.participants,
    validate: (current) => (current.participants.some((item) => item.side === 'enemies' || item.side === 'neutral') ? null : w.needsOpponents),
    render: ({ data: current, update: set }) => (
      <div className="space-y-5">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-fg">{w.kind}</p>
          <SegmentedControl
            label={w.kind}
            value={current.pursuit ? 'pursuit' : 'fight'}
            options={[
              { value: 'fight', label: w.kinds.fight },
              { value: 'pursuit', label: w.kinds.pursuit },
            ]}
            onChange={(kind) => set({ pursuit: kind === 'pursuit' ? (current.pursuit ?? movedPursuit(DEFAULT_PURSUIT, props.world.graph, null, locationId)) : null })}
          />
          {current.pursuit && <PursuitWizardFields dictionary={dictionary} lang={props.lang} rules={props.pursuitRules} value={current.pursuit} onChange={(pursuit) => set({ pursuit })} />}
          {!current.pursuit && <Toggle checked={current.hideOpponents} onChange={(hideOpponents) => set({ hideOpponents })} label={w.hideOpponents} description={w.hideOpponentsHint} />}
          {!current.pursuit && current.hideOpponents && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-fg">{w.hideKind}</p>
              <SegmentedControl
                label={w.hideKind}
                value={current.hideKind ? 'type' : 'none'}
                options={[
                  { value: 'type', label: w.hideKindType },
                  { value: 'none', label: w.hideKindNone },
                ]}
                onChange={(kind) => set({ hideKind: kind === 'type' })}
              />
              {current.hideKind && <p className="text-xs text-fg-muted">{w.hideKindHint}</p>}
            </div>
          )}
        </div>
        <ParticipantBoard
          dictionary={dictionary}
          options={options}
          participants={current.participants}
          onChange={(next) => set({ participants: next })}
          nameOf={nameOf}
          partyMembers={props.partyMembers}
          details={props.details}
          factions={current.pursuit ? null : { draft: current, onChange: set, sources: { campaignId: props.campaignId, keys: props.keys, identity: props.identity, graph: props.world.graph, parties: props.parties } }}
        />
        {factsMissing}
      </div>
    ),
  };

  const lootStep: WizardStep<WizardData> = {
    key: 'loot',
    label: w.loot,
    render: ({ data: current, update: set }) => (
      <LootStep
        dictionary={dictionary}
        context={props.loot.context}
        missing={factsMissing}
        facts={facts}
        participants={current.participants}
        loot={current.loot}
        lootMode={current.lootMode}
        xp={current.xp}
        xpUsed={props.xpUsed}
        levels={props.levelsOf(current.participants)}
        nameOf={nameOf}
        onChange={set}
      />
    ),
  };

  const review: WizardStep<WizardData> = {
    key: 'review',
    label: w.review,
    validate: (current) => (payloadOf(current) ? null : t.nameRequired),
    render: ({ data: current, goTo }) => {
      const sides: { key: string; camp: Camp; title: string; items: PreparedParticipant[] }[] =
        current.factions && !current.pursuit
          ? reviewFactions(current.factions, current.participants).map(({ faction, items }) => ({ key: faction.id, camp: campOf(faction.side), title: faction.name?.trim() || t.sides[faction.side], items }))
          : [
              { key: 'friend', camp: 'friend', title: w.ourSide, items: current.participants.filter((item) => campOf(item.side) === 'friend') },
              { key: 'foe', camp: 'foe', title: w.opponents, items: current.participants.filter((item) => item.side === 'enemies') },
              { key: 'neutral', camp: 'neutral', title: t.sides.neutral, items: current.participants.filter((item) => item.side === 'neutral') },
            ];
      const tags = splitTags(current.tagsText);
      return (
        <div className="space-y-6">
          {factsMissing}
          {mode === 'prepared' && (
            <section className="realm-tile space-y-3 p-4" aria-labelledby="review-basics">
              <div className="flex items-center justify-between gap-3">
                <h2 id="review-basics" className="font-serif font-bold text-heading">
                  {w.basics}
                </h2>
                <button type="button" className="realm-details-link" onClick={() => goTo('basics')}>
                  {w.editStep}
                </button>
              </div>
              <p className="font-serif text-lg font-semibold text-heading">{current.name || t.unknownParticipant}</p>
              {locationId && <WorldBreadcrumb graph={props.world.graph} id={locationId} labels={dictionary.world} className="block text-xs text-fg-muted" />}
              {current.description && <p className="whitespace-pre-line text-sm text-fg-secondary">{current.description}</p>}
              {current.dmNotes && (
                <p className="whitespace-pre-line text-xs text-fg-muted">
                  <span className="font-semibold">{w.dmNotes}: </span>
                  {current.dmNotes}
                </p>
              )}
              {tags.length > 0 && <p className="text-2xs text-fg-muted">{tags.join(' · ')}</p>}
              {current.slides.length > 0 && <p className="text-2xs text-fg-muted">{formatMessage(w.slideCount, { count: current.slides.length })}</p>}
            </section>
          )}
          <section className="space-y-3" aria-labelledby="review-sides">
            <div className="flex items-center justify-between gap-3">
              <h2 id="review-sides" className="font-serif font-bold text-heading">
                {formatMessage(w.versus, { friends: counts.friend, foes: counts.foe })}
                {current.pursuit && <span className="ml-2 text-sm font-normal text-fg-secondary">{formatMessage(t.pursuit.summary, { quarry: t.pursuit.quarries[current.pursuit.quarry] })}</span>}
              </h2>
              <button type="button" className="realm-details-link" onClick={() => goTo('participants')}>
                {w.editStep}
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {sides
                .filter((side) => side.items.length > 0 || side.camp !== 'neutral')
                .map((side) => (
                  <div key={side.key} className="realm-camp space-y-2 p-3" data-camp={side.camp}>
                    <h3 className="text-xs font-semibold text-fg-secondary">{side.title}</h3>
                    {side.items.length === 0 ? (
                      <p className="text-xs text-fg-muted">{w.nobody}</p>
                    ) : (
                      <ul className="space-y-1">
                        {side.items.map((item) => (
                          <li key={item.key} className="text-sm text-fg">
                            {item.count > 1 ? `${item.count} × ${nameOf(item)}` : nameOf(item)}
                            {item.source === 'party' && <span className="text-xs text-fg-muted"> ({props.partyMembers(item.ref).join(', ') || w.noMembers})</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
            </div>
          </section>
          {mode === 'prepared' && (
            <section className="realm-tile space-y-2 p-4" aria-labelledby="review-loot">
              <div className="flex items-center justify-between gap-3">
                <h2 id="review-loot" className="font-serif font-bold text-heading">
                  {w.loot}
                </h2>
                <button type="button" className="realm-details-link" onClick={() => goTo('loot')}>
                  {w.editStep}
                </button>
              </div>
              <p className="text-sm text-fg-secondary">{t.loot.modes[current.lootMode]}</p>
              {props.loot.context && (current.loot.items?.length || current.loot.coins) ? (
                <p className="text-xs text-fg-muted">
                  {[
                    ...Object.entries(current.loot.coins ?? {}).map(([coin, amount]) => `${amount} ${dictionary.currencies.coins[coin as 'gp'].abbr}`),
                    ...(current.loot.items ?? []).map((line) => (line.quantity > 1 ? `${line.quantity} × ${props.loot.context!.lineLabel(line)}` : props.loot.context!.lineLabel(line))),
                  ].join(', ')}
                </p>
              ) : null}
              {reviewDifficulty && <p className="text-xs text-fg-muted">{reviewDifficulty}</p>}
            </section>
          )}
          {mode === 'quick' && !current.pursuit && (
            <section className="realm-tile space-y-3 p-4" aria-labelledby="review-loot-mode">
              <h2 id="review-loot-mode" className="font-serif font-bold text-heading">
                {t.loot.mode}
              </h2>
              <LootModeChooser dictionary={dictionary} value={current.lootMode} onChange={(lootMode) => update({ lootMode })} quick />
            </section>
          )}
          {mode === 'quick' && !current.pursuit && (
            <section className="realm-tile space-y-3 p-4" aria-labelledby="review-surprise">
              <h2 id="review-surprise" className="font-serif font-bold text-heading">
                {t.surprise.title}
              </h2>
              <SurprisePicker dictionary={dictionary} lang={props.lang} participants={current.participants} seats={seats} value={surprised} onChange={(next) => update({ surprised: next })} imagesFor={props.imagesFor} portraits={props.portraits} />
            </section>
          )}
        </div>
      );
    },
  };

  const steps = mode === 'quick' ? [participants, review] : [basics, participants, lootStep, review];
  const titled = steps.map((step): WizardStep<WizardData> => ({
    ...step,
    render: (context) => (
      <>
        <WizardStepHeader title={step.label} />
        {step.render(context)}
      </>
    ),
  }));
  const submit = () => {
    const payload = payloadOf(data);
    // Nobody is surprised in a pursuit
    if (payload) props.onSubmit(payload, payload.pursuit ? new Set() : surprised);
  };

  return (
    <Wizard<WizardData>
      title={mode === 'quick' ? t.quickTitle : props.editing ? t.editTitle : t.newTitle}
      subtitle={mode === 'quick' ? w.quickSubtitle : w.subtitle}
      steps={titled}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={mode === 'quick' ? w.createAndStart : props.editing ? t.save : w.create}
      submittingLabel={w.saving}
      isSubmitting={props.busy}
      onSubmit={submit}
      cancelHref={props.cancelHref}
      isDirty={dirty && !props.busy}
      saveAnytime={props.editing}
    />
  );
}

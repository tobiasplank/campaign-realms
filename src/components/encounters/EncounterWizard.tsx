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
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import TextField from '../base/TextField';
import type { PartyData } from '../campaign/workspace/usePartyData';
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
import { DEFAULT_PURSUIT } from '../../lib/encounters/pursuit';
import type { PursuitRules } from '../../lib/encounters/pursuitRules';
import { later } from '../base/Later';
import SegmentedControl from '../base/SegmentedControl';
import Toggle from '../base/Toggle';
import { StatBlockFailed } from '../content/useStatBlock';
import type { SourceOption } from '../../lib/encounters/sources';
import { formatMessage } from '../../lib/ui/format';
import ParticipantBoard from './ParticipantBoard';
import SlidesEditor from './SlidesEditor';
import LootStep, { LootItemsFailed, LootModeChooser } from './LootStep';
import { factsKey, opponentGroups, opponentsXp } from '../../lib/encounters/reward';
import type { AskedLootContext } from './useLootContext';
import { srdItemSlugs } from '../../lib/encounters/gear';
import { loadOpponentFacts } from '../../lib/encounters/opponents';
import type { OpponentFacts } from '../../lib/encounters/reward';
import { difficultyOf, partyBudget } from '../../lib/encounters/difficulty';
import type { MonsterData } from '../../lib/srd/schema';
import type { PictureSources } from './SourcePicture';
import styles from '../../styles/encounter-plan.late.css?url';
import '../../styles/fight.css';

export { styles };

interface WizardData extends EncounterDraft {
  /** Tags as typed, separated by commas */
  tagsText: string;
  /** Quick encounters: seats of who is surprised at the start; null for the characters, as until someone chooses */
  surprised: ReadonlySet<string> | null;
}

/** Pursuits are rare: their fields load when one is planned */
const PursuitWizardFields = later(() => import('./PursuitWizardFields'));
const SurprisePicker = later(() => import('./SurprisePicker'), { spinner: true });

export interface EncounterWizardProps extends PictureSources {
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
  speedOf: (item: PreparedParticipant) => Promise<number | null>;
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
  /** The last save failed; nothing typed is lost */
  failed?: boolean;
  /** Something to know above the step, such as lists that may be old */
  note?: ReactNode;
  cancelHref: string;
  /** Everyone who would stand in the fight, for the choice of who is surprised */
  seatsOf: (participants: readonly PreparedParticipant[]) => SurpriseSeat[];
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

  /** How hard the fight is and what it is worth, as far as the values are there */
  const rated = (() => {
    if (!facts) return null;
    const xp = data.xp ?? opponentsXp(data.participants, facts);
    const levels = props.levelsOf(data.participants);
    const difficulty = difficultyOf(xp, partyBudget(levels));
    if (!difficulty) return null;
    const count = levels.length;
    return { difficulty: formatMessage(w.difficultyIs, { difficulty: t.loot.difficulties[difficulty] }), xp: props.xpUsed ? formatMessage(count === 1 ? w.xpFor.one : w.xpFor.many, { xp, count }) : null };
  })();
  const pictures: PictureSources = { imagesFor: props.imagesFor, portraits: props.portraits, faceOf: props.faceOf };

  const seats = mode === 'quick' ? props.seatsOf(data.participants) : [];
  const surprised = data.surprised ?? new Set(seats.flatMap((seat) => (seat.side === 'players' ? [seat.id] : [])));

  /** A fight or a pursuit, with what only a pursuit has; the scene asks for it, quick encounters with their participants */
  const kindFields = (current: WizardData, set: (patch: Partial<WizardData>) => void) => (
    <div className="space-y-5">
      <SegmentedControl
        label={w.kind}
        value={current.pursuit ? 'pursuit' : 'fight'}
        options={[
          { value: 'fight', label: w.kinds.fight },
          { value: 'pursuit', label: w.kinds.pursuit },
        ]}
        onChange={(kind) => set({ pursuit: kind === 'pursuit' ? (current.pursuit ?? movedPursuit(DEFAULT_PURSUIT, props.world.graph, null, current.location ? parseWorldRef(current.location) : null)) : null })}
      />
      {current.pursuit && <PursuitWizardFields dictionary={dictionary} lang={props.lang} rules={props.pursuitRules} value={current.pursuit} onChange={(pursuit) => set({ pursuit })} />}
    </div>
  );

  const basics: WizardStep<WizardData> = {
    key: 'basics',
    label: w.basics,
    validate: (current) => (current.name.trim() ? null : t.nameRequired),
    render: ({ data: current, update: set }) => (
      <div className="realm-encounter-plan">
        <WizardStepHeader title={w.sceneTitle} description={w.sceneIntro} />
        {kindFields(current, set)}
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
      <div className="realm-encounter-plan">
        <WizardStepHeader title={w.whoTitle} description={w.whoIntro} />
        {mode === 'quick' && kindFields(current, set)}
        <ParticipantBoard
          {...pictures}
          dictionary={dictionary}
          options={options}
          participants={current.participants}
          onChange={(next) => set({ participants: next })}
          nameOf={nameOf}
          partyMembers={props.partyMembers}
          details={props.details}
          speedOf={props.speedOf}
          lang={props.lang}
          factions={current.pursuit ? null : { draft: current, onChange: set, sources: { campaignId: props.campaignId, keys: props.keys, identity: props.identity, graph: props.world.graph, parties: props.parties } }}
          aside={
            rated && (
              <p aria-live="polite">
                <strong className="block text-gold">{rated.difficulty}</strong>
                {rated.xp}
              </p>
            )
          }
        />
        {!current.pursuit && (
          <div className="realm-surface realm-list-rule realm-encounter-plan__switches">
            <div>
              <Toggle checked={current.hideOpponents} onChange={(hideOpponents) => set({ hideOpponents })} label={w.hideOpponents} description={w.hideOpponentsHint} />
            </div>
            {current.hideOpponents && (
              <div>
                <Toggle checked={current.hideKind} onChange={(hideKind) => set({ hideKind })} label={w.hideKind} description={w.hideKindHint} />
              </div>
            )}
          </div>
        )}
        {factsMissing}
      </div>
    ),
  };

  const lootStep: WizardStep<WizardData> = {
    key: 'loot',
    label: w.loot,
    render: ({ data: current, update: set }) => (
      <div className="realm-encounter-plan">
      <WizardStepHeader title={w.loot} description={w.lootIntro} />
      <LootStep
        {...pictures}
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
      </div>
    ),
  };

  const review: WizardStep<WizardData> = {
    key: 'review',
    label: w.review,
    validate: (current) => (payloadOf(current) ? null : t.nameRequired),
    render: ({ data: current, goTo }) => {
      const sides: { key: string; title: string; items: PreparedParticipant[] }[] = (
        current.factions && !current.pursuit
          ? reviewFactions(current.factions, current.participants).map(({ faction, items }) => ({ key: faction.id, title: faction.name?.trim() || t.sides[faction.side], items }))
          : [
              { key: 'friend', title: w.ourSide, items: current.participants.filter((item) => campOf(item.side) === 'friend') },
              { key: 'foe', title: w.opponents, items: current.participants.filter((item) => item.side === 'enemies') },
              { key: 'neutral', title: t.sides.neutral, items: current.participants.filter((item) => item.side === 'neutral') },
            ]
      ).filter((side) => side.items.length > 0);
      const several = (item: PreparedParticipant) => (item.count > 1 ? `${item.count} × ${nameOf(item)}` : nameOf(item));
      const counted = (item: PreparedParticipant) => (item.arrives === undefined || current.pursuit ? several(item) : formatMessage(w.lateNamed, { name: several(item), round: item.arrives }));
      const place = locationId ? props.world.graph?.nodes.find((node) => node.id === locationId)?.payload.title : undefined;
      const context = props.loot.context;
      const extra = context
        ? [
            ...Object.entries(current.loot.coins ?? {}).map(([coin, amount]) => `${amount} ${dictionary.currencies.coins[coin as 'gp'].abbr}`),
            ...(current.loot.items ?? []).map((line) => (line.quantity > 1 ? `${line.quantity} × ${context.lineLabel(line)}` : context.lineLabel(line))),
          ].join(', ')
        : '';
      const rows: { step: string; icon: IconName; title: string; lines: string[] }[] = [
        ...(mode === 'prepared' ? [{ step: 'basics', icon: 'map-pin' as const, title: w.basics, lines: [[place, ...splitTags(current.tagsText)].filter(Boolean).join(', ') || w.noPlace, ...(current.dmNotes.trim() ? [formatMessage(w.notesLine, { notes: current.dmNotes.trim() })] : [])] }] : []),
        {
          step: 'participants',
          icon: 'users',
          title: w.participants,
          lines: [
            formatMessage(w.versus, { friends: counts.friend, foes: counts.foe }),
            ...(current.pursuit ? [formatMessage(t.pursuit.summary, { quarry: t.pursuit.quarries[current.pursuit.quarry] })] : []),
            ...sides.map((side) => formatMessage(w.sideLine, { side: side.title, names: side.items.map(counted).join(', ') })),
          ],
        },
        ...(mode === 'prepared'
          ? [
              { step: 'loot', icon: 'package' as const, title: w.loot, lines: [t.loot.modes[current.lootMode], extra, rated?.difficulty ?? '', rated?.xp ?? ''].filter(Boolean) },
              { step: 'basics', icon: 'image' as const, title: t.slides.title, lines: [current.slides.length === 0 ? w.noSlides : formatMessage(current.slides.length === 1 ? w.slideCount.one : w.slideCount.many, { count: current.slides.length })] },
            ]
          : []),
      ];
      return (
        <div className="realm-encounter-plan">
          <WizardStepHeader title={w.readyTitle} description={mode === 'prepared' ? current.name || t.unknownParticipant : undefined} />
          {factsMissing}
          {current.description && <p className="whitespace-pre-line font-serif text-lg leading-relaxed">{current.description}</p>}
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {rows.map((row) => (
              <li key={row.title}>
                <span className="realm-fight-symbol">
                  <Icon name={row.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="realm-picture-rows__name">{row.title}</span>
                  {row.lines.map((line) => (
                    <span key={line} className="realm-picture-rows__detail">
                      {line}
                    </span>
                  ))}
                </span>
                <Button className="realm-btn--icon" icon="pencil" onClick={() => goTo(row.step)} aria-label={formatMessage(w.editNamed, { name: row.title })} title={formatMessage(w.editNamed, { name: row.title })} />
              </li>
            ))}
          </ul>
          {mode === 'quick' && !current.pursuit && (
            <section className="space-y-3" aria-labelledby="review-loot-mode">
              <h3 id="review-loot-mode" className="realm-fight-heading">
                {t.loot.mode}
              </h3>
              <LootModeChooser dictionary={dictionary} value={current.lootMode} onChange={(lootMode) => update({ lootMode })} quick />
            </section>
          )}
          {mode === 'quick' && !current.pursuit && (
            <section className="space-y-3" aria-labelledby="review-surprise">
              <h3 id="review-surprise" className="realm-fight-heading">
                {t.surprise.title}
              </h3>
              <SurprisePicker dictionary={dictionary} lang={props.lang} participants={current.participants} seats={seats} value={surprised} onChange={(next) => update({ surprised: next })} imagesFor={props.imagesFor} portraits={props.portraits} />
            </section>
          )}
        </div>
      );
    },
  };

  const steps = mode === 'quick' ? [participants, review] : [basics, participants, lootStep, review];
  const submit = () => {
    const payload = payloadOf(data);
    // Nobody is surprised in a pursuit
    if (payload) props.onSubmit(payload, payload.pursuit ? new Set() : surprised);
  };

  return (
    <Wizard<WizardData>
      title={mode === 'quick' ? t.quickTitle : props.editing ? t.editTitle : t.newTitle}
      subject={mode === 'quick' ? undefined : data.name.trim() || undefined}
      subtitle={mode === 'quick' ? w.quickSubtitle : w.subtitle}
      steps={steps}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={mode === 'quick' ? w.createAndStart : props.editing ? t.save : w.create}
      submittingLabel={w.saving}
      isSubmitting={props.busy}
      failure={props.failed ? { message: t.saveFailed, action: { label: dictionary.srdEntry.retry, onClick: (again) => again() } } : null}
      contentTop={props.note}
      onSubmit={submit}
      cancelHref={props.cancelHref}
      isDirty={dirty && !props.busy}
      saveAnytime={props.editing}
    />
  );
}

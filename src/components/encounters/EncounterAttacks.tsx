/**
 * Actions in a running encounter (phase P6c, E5): the panel to act (actor,
 * action, targets, advantage), results on the target cards and the log.
 * Players use everything their sheet offers: weapons and spells (slots are
 * spent in the owner's play state as on the sheet). Monsters use their stat
 * block's attacks, save actions and Multiattack. The actor's browser rolls
 * attack and damage together; DM roles resolve attacks against the armor
 * class (automatically when it is known), roll monster saves and may
 * override or take back any result. Players never see a monster's armor
 * class or save values: they only learn the outcome.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Tabs, { tabPanelProps, type TabItem } from '../base/Tabs';
import ActionResult from './ActionResult';
import { resultText } from './resultText';
import TargetPicker from './TargetPicker';
import { actionTargets, lastTargetOf } from '../../lib/encounters/targets';
import type { PortraitRef } from '../../lib/rules/srd521/parse';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { castOptions, castWith, type CastOption } from '../../lib/play/spellbook';
import { setSpentUses, spentUses } from '../../lib/play/state';
import { CUNNING_ACTS, type FeatureAction } from '../../lib/encounters/features';
import { actionEvents, damageRoll, type SpellAction } from '../../lib/encounters/actions';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { ACTION_COSTS, actionKind, parseDamage, type ActionCost, type AttackMode, type AttackOption, type AttackOutcome } from '../../lib/encounters/events';
import type { AttackRecord, Combatant, EncounterState } from '../../lib/encounters/state';
import { ENCOUNTER_SIDES, type EncounterSide } from '../../lib/encounters/prepared';
import { ACT_ACTIONS, ACT_TARGETED, type ActAction } from '../../lib/play/standardActions';
import { clip } from '../../lib/validate';
import { ATTACK_NAME_MAX } from '../../lib/encounters/events';
import type { OwnPlay, PlayBlock } from './CharacterLink';

const LOG_SIZE = 12;

/** Filters of the action log (G6): everything, one side's actions, or what still waits */
type LogFilter = 'all' | 'open' | EncounterSide;

/** Opposing sides: the players' side against the enemies; neutral against everyone */
const opposes = (actor: Combatant, other: Combatant) =>
  actor.side === 'neutral' || other.side === 'neutral'
    ? actor.pid !== other.pid
    : (actor.side === 'enemies') !== (other.side === 'enemies');

/** `reaction`: a melee attack taken as an Opportunity Attack (S2); `act`: a standard action that names a creature (Help) */
type Choice = { from: 'option'; index: number; reaction?: true } | { from: 'spell'; index: number } | { from: 'feature'; index: number } | { from: 'custom' } | { from: 'act'; action: ActAction };

/** Symbols of the standard actions in the panel */
const ACT_ICONS: Record<ActAction, IconName> = {
  dash: 'footprints',
  disengage: 'log-out',
  dodge: 'shield',
  help: 'handshake',
  hide: 'eye-off',
  influence: 'message-square',
  ready: 'hourglass',
  search: 'search',
  study: 'book-open',
  utilize: 'wrench',
};

/** What an option uses of the turn when taken on the own turn */
const costOf = (item: AttackOption): ActionCost => item.cost ?? 'action';

interface ActionPanelProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  /** Combatants the reader may act with */
  canAttackWith: (item: Combatant) => boolean;
  /** Weapon attacks of player characters from their sheets, by character id */
  pcAttacks: ReadonlyMap<string, AttackOption[]>;
  /** Attacks per Attack action of player characters (Extra Attack, G4), by character id */
  pcAttackCount: ReadonlyMap<string, number>;
  /** Spells of player characters from their sheets, by character id */
  pcSpells: ReadonlyMap<string, SpellAction[]>;
  /** Class features with a Bonus Action or Reaction, by character id (S2) */
  pcFeatures: ReadonlyMap<string, FeatureAction[]>;
  /** Play states of the reader's own characters (spell slots) */
  ownPlay: ReadonlyMap<string, OwnPlay>;
  /** Own characters whose play state can't be written here, with the reason (S0, B4) */
  blockedPlay: ReadonlyMap<string, PlayBlock>;
  /** Card portraits of player characters (G1) */
  portraits: ReadonlyMap<string, PortraitRef>;
  busy: boolean;
  /** Sends the events; resolves to whether they were stored */
  onSend: (events: OutgoingEvent[]) => Promise<boolean>;
  /** A reaction prompt's choice (G5): who reacts, with which spell, against whom; read once when the panel mounts */
  preset?: ReactionPreset;
  /** The acting character's sheet parts (limited uses, standard actions), shown in the Actions tab (G2) */
  sheetParts?: ReactNode;
  /** Players outside their turn: the panel offers their Reactions first (S2) */
  reactionMode?: boolean;
}

/** The panel's tabs (G2): pick an action or a spell, then the target, then read the rolls */
type PanelTab = 'actions' | 'spells' | 'target' | 'rolls';

/** What a reaction prompt or the character's sheet (S2) opens the panel with */
export interface ReactionPreset {
  key: string;
  actor: string;
  spell?: string;
  /** Name of a weapon's attack option (the sheet's weapon cards) */
  attack?: string;
  target?: string;
}

export function AttackPanel({ dictionary, state, isDm, canAttackWith, pcAttacks, pcAttackCount, pcSpells, pcFeatures, ownPlay, blockedPlay, portraits, busy, onSend, preset, sheetParts, reactionMode = false }: ActionPanelProps) {
  const t = dictionary.encounters.attack;
  const economy = t.economy;
  const play = dictionary.characters.play;
  const card = dictionary.characters.spellbook.card;
  const abilities = dictionary.rules.abilities;
  const actors = state.combatants.filter(canAttackWith);
  const preferred = actors.find((item) => item.pid === state.turn) ?? actors[0];
  const [actorPid, setActorPid] = useState(preset && actors.some((item) => item.pid === preset.actor) ? preset.actor : (preferred?.pid ?? ''));
  const presetRef = useRef(preset);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [chosenTargets, setChosenTargets] = useState<string[] | null>(null);
  const [mode, setMode] = useState<AttackMode>('normal');
  const [castIndex, setCastIndex] = useState('0');
  /** Several attacks in a row: a stat block's Multiattack (fixed steps) or the Attack action of Extra Attack (`free`: any weapon per step) */
  const [queue, setQueue] = useState<{ steps: string[]; step: number; free?: true } | null>(null);
  const [customName, setCustomName] = useState('');
  const [customHit, setCustomHit] = useState(3);
  const [customDamage, setCustomDamage] = useState('1d6');
  const [tab, setTab] = useState<PanelTab>('actions');
  /** Outside the turn: every action shown as a readied one (Ready), not only the Reactions */
  const [readied, setReadied] = useState(false);
  const sheetTexts = dictionary.characters.sheet.actions;

  // Follow the turn while the reader hasn't picked someone else
  useEffect(() => {
    if (preferred && !actors.some((item) => item.pid === actorPid)) setActorPid(preferred.pid);
  }, [preferred, actors, actorPid]);
  useEffect(() => {
    if (state.turn && actors.some((item) => item.pid === state.turn)) setActorPid(state.turn);
    setTab('actions');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow the turn only; a manual choice stays until the next turn
  }, [state.turn]);

  const actor = state.combatants.find((item) => item.pid === actorPid);
  const options = useMemo(() => (actor ? (actor.characterId ? (pcAttacks.get(actor.characterId) ?? []) : actor.attacks) : []), [actor, pcAttacks]);
  const ownState = actor?.characterId ? ownPlay.get(actor.characterId) : undefined;
  // Spells always show; levelled ones are cast by the owner, whose browser spends the slot (S0, B4)
  const spells = useMemo(() => (actor?.characterId ? (pcSpells.get(actor.characterId) ?? []) : []), [actor, pcSpells]);
  const features = useMemo(() => (actor?.characterId ? (pcFeatures.get(actor.characterId) ?? []) : []), [actor, pcFeatures]);
  const blocked = actor?.characterId && !ownState ? (blockedPlay.get(actor.characterId) ?? 'owner') : null;

  useEffect(() => {
    setQueue(null);
    // A reaction prompt chose the spell and its target
    const wanted = presetRef.current;
    const spellIndex = wanted?.actor === actorPid && wanted.spell !== undefined ? spells.findIndex((item) => item.name === wanted.spell) : -1;
    if (wanted?.actor === actorPid) presetRef.current = undefined;
    if (spellIndex >= 0) {
      setChoice({ from: 'spell', index: spellIndex });
      setChosenTargets(wanted?.target ? [wanted.target] : null);
      setTab('target');
      return;
    }
    // The sheet chose a weapon: its attack opens on the target tab
    const attackIndex = wanted?.actor === actorPid && wanted.attack !== undefined ? options.findIndex((item) => item.name === wanted.attack && item.cost === undefined) : -1;
    if (attackIndex >= 0) {
      setChoice({ from: 'option', index: attackIndex, ...(reactionMode && !options[attackIndex]?.ranged ? { reaction: true as const } : {}) });
      setChosenTargets(null);
      setTab('target');
      return;
    }
    const reactionIndex = options.findIndex((item) => item.cost === 'reaction');
    const meleeIndex = options.findIndex((item) => actionKind(item) === 'attack' && !item.ranged);
    setChoice(
      reactionMode
        ? reactionIndex >= 0
          ? { from: 'option', index: reactionIndex }
          : meleeIndex >= 0
            ? { from: 'option', index: meleeIndex, reaction: true }
            : { from: 'custom' }
        : options.length > 0
          ? { from: 'option', index: 0 }
          : spells.length > 0
            ? { from: 'spell', index: 0 }
            : { from: 'custom' },
    );
    setChosenTargets(null);
    setTab(options.length > 0 || spells.length === 0 ? 'actions' : 'spells');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the actor or its lists change in size; a slot spent on a cast keeps the choice
  }, [actorPid, options.length, spells.length]);

  if (actors.length === 0 || !actor || !choice) return null;

  const spell = choice.from === 'spell' ? spells[choice.index] : undefined;
  const casts: CastOption[] = spell && ownState ? castOptions(spell.entry, ownState.state, ownState.limits) : [];
  const cast = casts[Number(castIndex)] ?? casts[0];
  const castLevel = spell ? (spell.entry.level === 0 ? 0 : (cast?.level ?? spell.entry.level)) : 0;
  const customFormula = customDamage.trim() === '' ? null : customDamage.trim();
  const customValid = customName.trim() !== '' && (customFormula === null || parseDamage(customFormula) !== null);
  const queued = queue && !queue.free ? options.find((item) => item.name === queue.steps[queue.step]) : undefined;
  const attackCount = actor.characterId ? (pcAttackCount.get(actor.characterId) ?? 1) : 1;
  const firstAttack = options.findIndex((item) => actionKind(item) === 'attack');
  /** Weapons stay open to choose during the Attack action of Extra Attack */
  const lockedBy = (item: AttackOption) => !!queue && !(queue.free && actionKind(item) === 'attack');
  const acting = choice.from === 'act' ? choice.action : null;
  const chosenOption = choice.from === 'option' ? options[choice.index] : undefined;
  const opportunity = choice.from === 'option' && choice.reaction === true;
  const feature = choice.from === 'feature' ? features[choice.index] : undefined;
  const option: AttackOption | null = queued
    ? queued
    : feature
      ? (feature.option ?? null)
      : chosenOption
      ? opportunity
        ? { ...chosenOption, name: clip(formatMessage(t.opportunityName, { weapon: chosenOption.name }), ATTACK_NAME_MAX), cost: 'reaction' }
        : chosenOption
      : choice.from === 'spell'
        ? spell && (spell.entry.level === 0 || (cast && ownState))
          ? spell.at(castLevel)
          : null
        : customValid
          ? { name: customName.trim(), toHit: customHit, damage: customFormula }
          : null;
  const kind = option ? actionKind(option) : 'attack';
  const heals = !!option?.heal;
  // Features on the user alone and Second Wind need no target (S2)
  const selfOnly = feature?.kind === 'self' || feature?.kind === 'heal-self';
  const needsTargets = !selfOnly && (acting !== null || feature?.kind === 'target' || kind !== 'effect' || heals || !!option?.damage);

  // No target is chosen for the actor: every target is picked on purpose (S0, B3)
  const others = state.combatants.filter((item) => item.pid !== actor.pid);
  const pool = acting || feature?.kind === 'target' ? others : heals ? state.combatants : kind === 'effect' && !option?.damage ? state.combatants : others;
  const poolPids = pool.map((item) => item.pid);
  const targets = actionTargets(chosenTargets, poolPids);
  const lastTarget = lastTargetOf(state, actor.pid, poolPids);
  const toggleTarget = (pid: string) => setChosenTargets(targets.includes(pid) ? targets.filter((other) => other !== pid) : [...targets, pid]);
  const opponents = pool.filter((item) => opposes(actor, item));

  const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));
  const masteryName = (item: AttackOption) => (item.mastery ? dictionary.contentWizard.vocabulary.masteries[item.mastery] : null);
  /** `withCost` false on the cards, whose section already names the cost (S2) */
  const summary = (item: AttackOption, withCost = true): string => {
    const name = masteryName(item);
    return [withCost && item.cost ? economy[item.cost] : null, values(item), name ? formatMessage(t.mastery, { name }) : null].filter(Boolean).join(' · ');
  };
  const masteryTexts = dictionary.characters.info.weapon.masteryTexts;
  /** The attacker's hint when the weapon's mastery comes into play: on a hit, Graze on a miss */
  const masteryNote = (record: AttackRecord): string | undefined => {
    const used = record.kind === 'attack' ? options.find((item) => item.name === record.name && item.mastery) : undefined;
    if (!used?.mastery) return undefined;
    const landed = record.outcome === 'hit' || record.outcome === 'half';
    const applies = used.mastery === 'graze' ? record.outcome === 'miss' : landed;
    return applies ? formatMessage(t.masteryApplies, { name: masteryName(used) ?? '', text: masteryTexts[used.mastery] }) : undefined;
  };
  const values = (item: AttackOption): string => {
    const kindOf = actionKind(item);
    if (kindOf === 'attack') return item.damage ? `${signed(item.toHit)} · ${item.damage}` : signed(item.toHit);
    if (kindOf === 'save' && item.save) {
      const save = formatMessage(t.saveDc, { ability: abilities[item.save.ability], dc: item.save.dc });
      return [save, item.damage, item.save.half ? t.halfOnSuccess : null].filter(Boolean).join(' · ');
    }
    if (item.heal) return formatMessage(t.heals, { dice: item.heal });
    return item.damage ? formatMessage(t.autoDamage, { dice: item.damage }) : t.noRoll;
  };
  const castLabel = (entry: CastOption): string => {
    const left = 'left' in entry ? formatMessage(card.optionLeft, { left: entry.left }) : null;
    const item = (ref: string) => spell?.itemNames.get(ref) ?? '';
    const label =
      entry.kind === 'slot'
        ? formatMessage(card.optionSlot, { level: entry.level })
        : entry.kind === 'pact'
          ? formatMessage(card.optionPact, { level: entry.level })
          : entry.kind === 'at-will'
            ? formatMessage(card.optionAtWill, { item: item(entry.item) })
            : entry.kind === 'item'
              ? formatMessage(card.optionItem, { item: item(entry.item), cost: entry.cost })
              : card.optionFree;
    return left ? `${label} · ${left}` : label;
  };

  /** A standard action (S2): sent at once, or after the target for Help */
  const takeAction = async (action: ActAction, target?: string, cost?: 'bonus') => {
    const stored = await onSend([{ scope: 'all', event: { t: 'act', pid: actor.pid, action, ...(target ? { target } : {}), ...(cost ? { cost } : {}) } }]);
    if (stored && target) setChoice(options.length > 0 ? { from: 'option', index: 0 } : { from: 'custom' });
    if (stored) setTab('rolls');
  };

  const act = async () => {
    if (acting) {
      if (targets.length === 1) await takeAction(acting, targets[0]);
      return;
    }
    if (!option || (needsTargets && targets.length === 0)) return;
    const limited = resourceOf(option);
    // Outside the own turn an action is a Reaction (G5)
    const cost = option.cost ?? (actor.pid === state.turn ? undefined : 'reaction');
    // Everyone rolls the damage of an attack as its own step once it hit (G4; S2 for DM-run creatures)
    const events = actionEvents(actor.pid, option, feature?.kind === 'heal-self' ? [actor.pid] : needsTargets ? targets : [], kind === 'attack' ? mode : 'normal', spell && castLevel > 0 ? castLevel : undefined, undefined, cost, true);
    // A limited stat block action (Recharge, X/Day) spends its use with it
    if (limited) events.push({ scope: 'gm', event: { t: 'use', pid: actor.pid, key: limited.key, delta: 1 } });
    const stored = await onSend(events);
    if (!stored) return;
    // The owner's browser spends the slot as on the sheet
    if (spell && cast && ownState) ownState.update(castWith(ownState.state, ownState.limits, cast));
    // A feature with limited uses spends one in the owner's play state, as on the sheet
    if (feature?.use && ownState) ownState.update(setSpentUses(ownState.state, ownState.limits, feature.use, spentUses(ownState.state, feature.use) + 1));
    const more = !!queue && queue.step + 1 < queue.steps.length;
    // The Attack action remembers which weapon each attack used
    const steps = queue?.free ? queue.steps.map((name, index) => (index === queue.step ? option.name : name)) : queue?.steps;
    if (queue && steps) setQueue(more ? { ...queue, steps, step: queue.step + 1 } : null);
    // Multiattack stays on its target for the next step; otherwise the rolls show
    if (!more) setTab('rolls');
  };

  const rollDamage = (record: AttackRecord) => {
    const event = damageRoll(record);
    if (event) void onSend([{ scope: 'all', event }]);
  };

  /** The limited ability behind a stat block action (Fire Breath with Recharge, Spellcasting X/Day) */
  const resourceOf = (item: AttackOption) => (isDm && !actor.characterId ? actor.resources.find((resource) => resource.name && resource.name === item.name) : undefined);
  const spent = (item: AttackOption) => {
    const resource = resourceOf(item);
    return !!resource && resource.spent >= resource.max;
  };
  const chip = (key: string, label: string, pressed: boolean, onClick: () => void, disabled = false, title?: string) => (
    <button key={key} type="button" className="realm-filter-chip" aria-pressed={pressed} disabled={disabled || !!queue} title={title} onClick={onClick}>
      {label}
    </button>
  );
  /** The symbol of an action: weapon attack, save, healing, other effect */
  const iconOf = (item: AttackOption): IconName => {
    const kindOf = actionKind(item);
    if (kindOf === 'save') return 'shield-alert';
    if (kindOf === 'effect') return item.heal ? 'heart' : item.damage ? 'zap' : 'sparkles';
    return item.ranged ? 'ranged-weapon' : 'slot-weapon';
  };
  /** A large action card like the sheet's tiles: symbol, name and its values */
  const actionCard = (key: string, icon: IconName, label: string, detail: string | null, pressed: boolean, onClick: () => void, disabled = false, locked = !!queue) => (
    <button key={key} type="button" className="realm-action-card" aria-pressed={pressed} disabled={disabled || locked} onClick={onClick}>
      <span className="realm-action-card__icon">
        <Icon name={icon} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="break-words font-serif text-base font-semibold text-heading">{label}</span>
        {detail && <span className="text-xs text-fg-secondary">{detail}</span>}
      </span>
    </button>
  );
  const pick = (next: Choice) => {
    setChoice(next);
    // During the Attack action the target stays for the next attack
    if (!queue?.free) setChosenTargets(null);
    setCastIndex('0');
    // Custom attacks fill their fields here first
    if (next.from !== 'custom') setTab('target');
  };
  /** What the actor rolled this turn (reactions included) */
  const rolled = state.attacks.filter((record) => record.pid === actor.pid && record.seq > state.turnSeq);
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? '';
  const chosenLabel = acting ? sheetTexts[acting].name : feature ? feature.name : queued ? queued.name : queue?.free && option ? option.name : choice.from === 'spell' && spell ? spell.name : choice.from === 'option' ? (option?.name ?? null) : customName.trim() || t.custom;
  /** Standard actions the actor took this turn (S2) */
  const actsThisTurn = state.acts.filter((record) => record.pid === actor.pid && record.seq > state.turnSeq);
  const reactionOnly = reactionMode && !readied;
  const indexed = options.map((item, index) => ({ item, index }));
  const optionCard = (item: AttackOption, index: number) =>
    actionCard(`o${index}`, iconOf(item), item.name, spent(item) ? t.spentUse : summary(item, false), (!queue || !!queue.free) && choice.from === 'option' && choice.index === index && !opportunity, () => pick({ from: 'option', index }), spent(item), lockedBy(item));
  /** Uses left of a feature's counter; null without a counter or a play state */
  const usesLeft = (entry: FeatureAction): number | null => {
    if (!entry.use || !ownState) return null;
    const max = ownState.limits.uses.find((use) => use.key === entry.use)?.max ?? 0;
    return Math.max(0, max - spentUses(ownState.state, entry.use));
  };
  const featureCards = (cost: 'bonus' | 'reaction') =>
    features.flatMap((entry, index) => {
      if (entry.cost !== cost || entry.kind === 'acts' || !entry.option) return [];
      const left = usesLeft(entry);
      // A counted use needs the owner's play state (S0, B4)
      const locked = !!entry.use && !ownState;
      const detail = locked ? t.castBlocked.short : left === 0 ? t.spentUse : [values(entry.option), left !== null ? formatMessage(t.featureUsesLeft, { left }) : null].filter(Boolean).join(' · ');
      return [actionCard(`f${index}`, entry.kind === 'attack' ? 'swords' : entry.option.heal ? 'heart' : 'sparkles', entry.name, detail, !queue && choice.from === 'feature' && choice.index === index, () => pick({ from: 'feature', index }), locked || left === 0)];
    });
  /** Cards grouped by what they use of the turn (S2); empty groups stay out */
  const costSection = (cost: ActionCost, cards: ReactNode[]) =>
    cards.length === 0 ? null : (
      <section key={cost} className="space-y-1.5" aria-label={economy[cost]}>
        <h4 className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{economy[cost]}</h4>
        <div className="grid gap-2 @md:grid-cols-2 @3xl:grid-cols-3">{cards}</div>
      </section>
    );
  const tabs: TabItem<PanelTab>[] = [
    { id: 'actions', label: t.tabs.actions, icon: 'swords' },
    ...(spells.length > 0 ? [{ id: 'spells' as const, label: t.tabs.spells, icon: 'book-open' as const }] : []),
    { id: 'target', label: t.tabs.target, icon: 'crosshair' },
    { id: 'rolls', label: t.tabs.rolls, icon: 'dices', ...(rolled.length + actsThisTurn.length > 0 ? { count: rolled.length + actsThisTurn.length } : {}) },
  ];
  const shown: PanelTab = tab === 'spells' && spells.length === 0 ? 'actions' : tab;
  const prefix = `action-panel-${actor.pid}`;

  return (
    <div className="@container space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3" role="group" aria-label={t.title}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <p className="text-sm font-semibold text-fg">{t.title}</p>
          <ul className="flex flex-wrap gap-1.5" aria-label={formatMessage(economy.label, { name: actor.name })}>
            {ACTION_COSTS.map((cost) => {
              const used = actor.spent.includes(cost);
              return (
                <li key={cost} className="realm-economy-chip" data-used={used ? 'true' : undefined}>
                  <Icon name={used ? 'check' : 'circle'} />
                  <span className="sr-only">{formatMessage(used ? economy.used : economy.free, { cost: economy[cost] })}</span>
                  <span aria-hidden="true">{economy[cost]}</span>
                </li>
              );
            })}
          </ul>
        </div>
        {actors.length > 1 && (
          <SelectField label={t.attacker} value={actorPid} options={actors.map((item) => ({ value: item.pid, label: item.name }))} onChange={setActorPid} className="w-56" />
        )}
      </div>

      <Tabs tabs={tabs} value={shown} onChange={setTab} label={t.tabs.label} idPrefix={prefix} className="realm-tabs--fill" />

      <div {...tabPanelProps(prefix, 'actions', shown === 'actions')} className="space-y-4">
        {reactionOnly && <p className="text-xs text-fg-secondary">{t.reactionModeHint}</p>}
        {!reactionOnly &&
          costSection('action', [
            ...indexed.filter(({ item }) => costOf(item) === 'action').map(({ item, index }) => optionCard(item, index)),
            ...(attackCount > 1 && firstAttack >= 0
              ? [
                  actionCard('attack-action', 'swords', formatMessage(t.attackAction, { count: attackCount }), t.attackActionDetail, !!queue?.free, () => {
                    // Starts with the chosen weapon (or the first one); each attack keeps the target unless it changes
                    const chosen = choice.from === 'option' ? options[choice.index] : undefined;
                    const index = chosen && actionKind(chosen) === 'attack' ? options.indexOf(chosen) : firstAttack;
                    setChoice({ from: 'option', index });
                    setChosenTargets(targets.length > 0 ? [targets[0]] : null);
                    setQueue({ steps: Array.from({ length: attackCount }, () => options[index].name), step: 0, free: true });
                    setTab('target');
                  }, busy),
                ]
              : []),
            ...(actor.multi.length > 1
              ? [
                  actionCard('multi', 'swords', formatMessage(t.multiattack, { count: actor.multi.length }), actor.multi.join(', '), !!queue, () => {
                    // Each step attacks one target; it stays for the next step
                    setChosenTargets(targets.length > 0 ? [targets[0]] : null);
                    setQueue({ steps: actor.multi, step: 0 });
                    setTab('target');
                  }, busy),
                ]
              : []),
          ])}
        {!reactionOnly &&
          costSection(
            'bonus',
            [
              ...indexed.filter(({ item }) => costOf(item) === 'bonus').map(({ item, index }) => optionCard(item, index)),
              ...featureCards('bonus'),
              ...features
                .filter((entry) => entry.kind === 'acts')
                .flatMap(() =>
                  CUNNING_ACTS.map((action) =>
                    actionCard(`cunning-${action}`, ACT_ICONS[action], sheetTexts[action].name, economy.bonus, false, () => void takeAction(action, undefined, 'bonus'), busy || !!queue),
                  ),
                ),
            ],
          )}
        {costSection('reaction', [
          ...indexed.filter(({ item }) => costOf(item) === 'reaction').map(({ item, index }) => optionCard(item, index)),
          ...featureCards('reaction'),
          ...indexed
            .filter(({ item }) => actionKind(item) === 'attack' && !item.ranged && costOf(item) === 'action')
            .map(({ item, index }) =>
              actionCard(`oa${index}`, 'slot-weapon', formatMessage(t.opportunityName, { weapon: item.name }), summary(item, false), !queue && choice.from === 'option' && choice.index === index && opportunity, () => pick({ from: 'option', index, reaction: true }), spent(item)),
            ),
        ])}
        {!reactionOnly && !queue && (
          <section className="space-y-1.5" aria-label={t.standardActions}>
            <h4 className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.standardActions}</h4>
            <div className="flex flex-wrap gap-1.5">
              {ACT_ACTIONS.map((action) => (
                <Button
                  key={action}
                  size="sm"
                  variant="secondary"
                  icon={ACT_ICONS[action]}
                  aria-pressed={acting === action}
                  title={sheetTexts[action].summary}
                  disabled={busy}
                  onClick={() => (ACT_TARGETED.includes(action) ? pick({ from: 'act', action }) : void takeAction(action))}
                >
                  {sheetTexts[action].name}
                </Button>
              ))}
            </div>
          </section>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {chip('custom', t.custom, !queue && choice.from === 'custom', () => pick({ from: 'custom' }))}
          {reactionMode && chip('readied', t.readied, readied, () => setReadied(!readied))}
        </div>
      {choice.from === 'custom' && !queue && (
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <TextField label={t.customName} value={customName} onChange={setCustomName} maxLength={80} />
          <NumberStepper value={customHit} min={-10} max={30} onChange={setCustomHit} label={t.toHit} decreaseLabel={t.less} increaseLabel={t.more} format={signed} />
          <TextField label={t.damageFormula} value={customDamage} onChange={setCustomDamage} maxLength={40} placeholder={`1${dictionary.characters.rolls.dieSymbol}8+3`} hint={isDm ? undefined : t.damageHint} />
          <Button variant="secondary" icon="crosshair" disabled={!customValid} onClick={() => setTab('target')} className="sm:col-span-3 sm:justify-self-start">
            {t.tabs.toTarget}
          </Button>
        </div>
      )}
      {!reactionMode && sheetParts}
      </div>

      <div {...tabPanelProps(prefix, 'spells', shown === 'spells')} className="space-y-3">
        {blocked && spells.some((item) => item.entry.level > 0) && <Alert tone="warning">{t.castBlocked[blocked]}</Alert>}
        {(reactionOnly ? (['reaction'] as const) : ACTION_COSTS).map((cost) =>
          costSection(
            cost,
            spells.flatMap((item, index) => {
              if (costOf(item.at(item.entry.level)) !== cost) return [];
              const locked = item.entry.level > 0 && !ownState;
              const none = item.entry.level > 0 && !!ownState && castOptions(item.entry, ownState.state, ownState.limits).length === 0;
              const label = item.entry.level === 0 ? item.name : formatMessage(t.spellLevel, { name: item.name, level: item.entry.level });
              return [actionCard(`s${index}`, 'wand', label, locked ? t.castBlocked.short : none ? t.noSlots : summary(item.at(item.entry.level), false), !queue && choice.from === 'spell' && choice.index === index, () => pick({ from: 'spell', index }), locked || none)];
            }),
          ),
        )}
      </div>

      <div {...tabPanelProps(prefix, 'target', shown === 'target')} className="space-y-3">
      {chosenLabel && (
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-serif text-base font-semibold text-heading">{chosenLabel}</span>
          {option && <span className="text-xs text-fg-secondary">{summary(option)}</span>}
        </p>
      )}
      {queue && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line-accent bg-surface px-3 py-2 text-xs">
          <span className="font-semibold text-fg">{formatMessage(queue.free ? t.attackStep : t.multiStep, { step: queue.step + 1, count: queue.steps.length })}</span>
          <ol className="flex flex-wrap gap-1.5">
            {queue.steps.map((name, index) => (
              <li key={index} className={index === queue.step ? 'font-semibold text-accent' : index < queue.step ? 'text-fg-faint line-through' : 'text-fg-muted'}>
                {!queue.free || index < queue.step ? name : index === queue.step ? (option?.name ?? name) : formatMessage(t.attackNumber, { number: index + 1 })}
              </li>
            ))}
          </ol>
          <Button size="sm" variant="ghost" onClick={() => setQueue(null)}>
            {t.multiStop}
          </Button>
        </div>
      )}


      {option?.mastery && (
        <p className="rounded-md border border-line-subtle bg-surface px-3 py-2 text-xs text-fg-secondary">
          {formatMessage(t.masteryRule, { name: masteryName(option) ?? '', text: masteryTexts[option.mastery] })}
        </p>
      )}

      {spell && spell.entry.level > 0 && casts.length > 0 && (
        <SelectField label={t.castWith} value={String(Math.min(Number(castIndex), casts.length - 1))} options={casts.map((entry, index) => ({ value: String(index), label: castLabel(entry) }))} onChange={setCastIndex} className="max-w-sm" />
      )}

      {needsTargets && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg">{kind === 'attack' ? t.targetsEach : t.targets}</span>
            {opponents.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => setChosenTargets(opponents.filter((item) => item.health !== 'defeated').map((item) => item.pid))}>
                {t.allOpponents}
              </Button>
            )}
            {lastTarget && !targets.includes(lastTarget) && (
              <Button size="sm" variant="ghost" icon="history" onClick={() => setChosenTargets([...targets, lastTarget])}>
                {formatMessage(t.lastTarget, { name: nameOf(lastTarget) })}
              </Button>
            )}
            {targets.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setChosenTargets([])}>
                {t.clearTargets}
              </Button>
            )}
          </div>
          <TargetPicker dictionary={dictionary} pool={pool} chosen={targets} isDm={isDm} portraits={portraits} label={t.targets} onToggle={toggleTarget} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {kind === 'attack' && !acting && (
          <SegmentedControl
            options={[
              { value: 'normal' as const, label: play.normal },
              { value: 'advantage' as const, label: play.advantage },
              { value: 'disadvantage' as const, label: play.disadvantage },
            ]}
            value={mode}
            onChange={setMode}
            label={t.mode}
          />
        )}
        {needsTargets && targets.length === 0 && <span className="text-xs text-fg-muted">{t.chooseTarget}</span>}
        {acting ? (
          <Button variant="primary" icon={ACT_ICONS[acting]} disabled={targets.length !== 1 || busy} onClick={() => void act()}>
            {t.takeAction}
          </Button>
        ) : (
          <Button variant="primary" icon={heals ? 'heart' : spell ? 'wand' : 'swords'} disabled={!option || (needsTargets && targets.length === 0) || busy || (!!option && spent(option))} onClick={() => void act()}>
            {kind === 'attack' ? (targets.length > 1 ? formatMessage(t.rollEach, { count: targets.length }) : t.roll) : spell ? t.cast : t.use}
          </Button>
        )}
      </div>
      </div>

      <div {...tabPanelProps(prefix, 'rolls', shown === 'rolls')}>
        {actsThisTurn.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {actsThisTurn.map((record) => (
              <li key={record.seq} className="realm-economy-chip">
                <Icon name={ACT_ICONS[record.action]} />
                {record.target ? formatMessage(t.actLineTarget, { name: actor.name, action: sheetTexts[record.action].name, target: nameOf(record.target) }) : formatMessage(t.actLine, { name: actor.name, action: sheetTexts[record.action].name })}
              </li>
            ))}
          </ul>
        )}
        {rolled.length === 0 ? (
          actsThisTurn.length === 0 && <p className="text-sm text-fg-muted">{t.tabs.noRolls}</p>
        ) : (
          <ul className="grid gap-2 @md:grid-cols-2" aria-live="polite">
            {rolled.map((record) => (
              <ActionResult key={`${record.seq}:${record.target}`} record={record} dictionary={dictionary} nameOf={nameOf} busy={busy} onDamage={rollDamage} note={masteryNote(record)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

interface ResultChipsProps {
  dictionary: TranslationDictionary;
  records: readonly AttackRecord[];
  isDm: boolean;
  busy: boolean;
  name: (pid: string) => string;
  onResolve: (record: AttackRecord, outcome: AttackOutcome) => void;
}

/** Results of this turn on a target's card; DM roles adjust them (Half, No effect, Undo) */
export function ResultChips({ dictionary, records, isDm, busy, name, onResolve }: ResultChipsProps) {
  const t = dictionary.encounters.attack;
  if (records.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t.results}>
      {records.map((record) => {
        const failedSave = record.kind === 'save' && record.save?.total !== null && record.save !== undefined && record.save.total! < record.save.dc;
        const tone = record.outcome === 'void' || record.outcome === 'miss' || record.outcome === 'none' ? 'border-line-subtle text-fg-muted' : record.heals ? 'border-success-line text-success' : record.outcome === 'pending' ? 'border-line text-fg-secondary' : 'border-danger-line text-danger';
        const adjustable = isDm && record.outcome !== 'pending' && record.outcome !== 'void';
        return (
          <li key={`${record.seq}:${record.target}`} className={`flex flex-wrap items-center gap-1 rounded-full border bg-surface px-2.5 py-0.5 text-2xs ${tone}`}>
            <span title={`${name(record.pid)}: ${record.name}`}>
              <span className="text-fg-muted">{record.name}</span> {resultText(record, dictionary)}
            </span>
            {adjustable && !record.heals && record.damage > 0 && (record.outcome === 'hit' || failedSave) && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'half')}>
                {t.outcomes.half}
              </button>
            )}
            {adjustable && !record.heals && record.applied > 0 && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'none')}>
                {t.outcomes.none}
              </button>
            )}
            {adjustable && (
              <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'void')}>
                {t.undo}
              </button>
            )}
            {isDm && record.kind === 'effect' && record.outcome === 'pending' && (
              <>
                <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'hit')}>
                  {t.applyEffect}
                </button>
                <button type="button" className="realm-chip-action" disabled={busy} onClick={() => onResolve(record, 'none')}>
                  {t.outcomes.none}
                </button>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface AttackLogProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  busy: boolean;
  /** DM roles: sets or replaces an outcome */
  onResolve: (record: AttackRecord, outcome: AttackOutcome) => void;
  /** false: the plain list for the stage's log panel, which has its own heading (S1); otherwise collapsed in a box */
  framed?: boolean;
}

/** The recent actions */
export function AttackLog({ dictionary, state, isDm, busy, onResolve, framed = true }: AttackLogProps) {
  const t = dictionary.encounters.attack;
  const [filter, setFilter] = useState<LogFilter>('all');
  if (state.attacks.length === 0 && state.acts.length === 0) return null;
  const actions = dictionary.characters.sheet.actions;
  const sideOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.side;
  // Only the sides that acted, and "Open" only while something waits
  const sides = ENCOUNTER_SIDES.filter((side) => [...state.attacks, ...state.acts].some((record) => sideOf(record.pid) === side));
  const waiting = state.attacks.some((record) => record.outcome === 'pending');
  const shown: LogFilter = filter === 'open' ? (waiting ? 'open' : 'all') : filter === 'all' || sides.includes(filter) ? filter : 'all';
  const matches = (record: AttackRecord) => shown === 'all' || (shown === 'open' ? record.outcome === 'pending' : sideOf(record.pid) === shown);
  // Attacks and standard actions in the order they happened (S2)
  const recent = [
    ...state.attacks.filter(matches).map((record) => ({ seq: record.seq, record })),
    ...(shown === 'open' ? [] : state.acts.filter((record) => shown === 'all' || sideOf(record.pid) === shown).map((record) => ({ seq: record.seq, act: record }))),
  ]
    .sort((a, b) => a.seq - b.seq)
    .slice(-LOG_SIZE)
    .reverse();
  const name = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? dictionary.cockpitChat.encounter.someone;
  const filterChip = (value: LogFilter, label: string) => (
    <button key={value} type="button" className="realm-filter-chip" aria-pressed={shown === value} onClick={() => setFilter(value)}>
      {label}
    </button>
  );
  const pad = framed ? 'px-3 ' : '';
  const body = (
    <>
      {(sides.length > 1 || waiting) && (
        <div className={`flex flex-wrap gap-1.5 ${pad}pb-2`} role="group" aria-label={t.logFilter}>
          {filterChip('all', t.logAll)}
          {sides.length > 1 && sides.map((side) => filterChip(side, dictionary.encounters.sides[side]))}
          {waiting && filterChip('open', t.logOpen)}
        </div>
      )}
      <ol className={`space-y-1.5 ${pad}pb-3`}>
        {recent.map((line) => {
          if ('act' in line)
            return (
            <li key={`act:${line.seq}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-1.5 text-xs">
              <Icon name={ACT_ICONS[line.act.action]} className="text-fg-muted" />
              <span className="min-w-0 flex-1 text-fg-secondary">
                {line.act.target
                  ? formatMessage(t.actLineTarget, { name: name(line.act.pid), action: actions[line.act.action].name, target: name(line.act.target) })
                  : formatMessage(t.actLine, { name: name(line.act.pid), action: actions[line.act.action].name })}
              </span>
            </li>
            );
          const { record } = line;
          return (
          <li key={`${record.seq}:${record.target}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-1.5 text-xs">
            <span className="min-w-0 flex-1 text-fg-secondary">{attackLine(record, name, dictionary)}</span>
            {isDm && record.kind === 'attack' && (
              <span className="flex flex-wrap gap-1">
                {(['hit', 'miss', 'half', 'none', 'void'] as const).map((outcome) => (
                  <Button
                    key={outcome}
                    size="sm"
                    variant={record.outcome === outcome ? 'primary' : 'ghost'}
                    aria-pressed={outcome === 'void' ? undefined : record.outcome === outcome}
                    disabled={busy || record.outcome === outcome || (outcome === 'half' && record.damage === 0)}
                    onClick={() => onResolve(record, outcome)}
                  >
                    {outcome === 'void' ? t.undo : t.outcomes[outcome]}
                  </Button>
                ))}
              </span>
            )}
            {isDm && record.kind === 'effect' && record.outcome === 'pending' && (
              <span className="flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onResolve(record, 'hit')}>
                  {t.applyEffect}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onResolve(record, 'none')}>
                  {t.outcomes.none}
                </Button>
              </span>
            )}
          </li>
          );
        })}
      </ol>
    </>
  );
  if (!framed) return body;
  return (
    <details className="group rounded-lg border border-line-subtle bg-surface">
      <summary className="cursor-pointer px-3 py-2 text-2xs font-semibold uppercase tracking-wider text-fg-muted">{formatMessage(t.logCount, { count: state.attacks.length + state.acts.length })}</summary>
      {body}
    </details>
  );
}

/** One line per action, for the log */
export function attackLine(record: AttackRecord, name: (pid: string) => string, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.attack;
  if (record.kind !== 'attack') return formatMessage(t.lineAction, { actor: name(record.pid), target: name(record.target), action: record.name, result: resultText(record, dictionary) });
  const head = formatMessage(record.critical ? t.lineCritical : t.line, { attacker: name(record.pid), target: name(record.target), attack: record.name, total: record.total });
  if (record.outcome === 'pending') return formatMessage(t.lineWith, { line: head, result: t.pending });
  if (record.outcome === 'void') return formatMessage(t.lineWith, { line: head, result: t.result.void });
  const result = record.outcome === 'miss' || record.outcome === 'none' ? t.outcomes[record.outcome] : formatMessage(t.withDamage, { outcome: t.outcomes[record.outcome], amount: record.applied });
  return formatMessage(t.lineWith, { line: head, result });
}

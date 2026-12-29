/**
 * Actions in a running encounter (phase P6c, E5): the panel to act (actor,
 * action, targets, advantage). The target tab, the rolls, the cards and the
 * words of actions stand in files of their own (TargetTab.tsx,
 * ActionRolls.tsx, ActionCards.tsx, actionTexts.ts).
 * Players use everything their sheet offers: weapons and spells (slots are
 * spent in the owner's play state as on the sheet). Monsters use their stat
 * block's attacks, save actions and Multiattack. The actor's browser rolls
 * attack and damage together; DM roles resolve attacks against the armor
 * class (automatically when it is known), roll monster saves and may
 * override or take back any result. Players never see a monster's armor
 * class or save values: they only learn the outcome.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { later } from '../base/Later';
import Tabs, { tabPanelProps, type TabItem } from '../base/Tabs';
import { ActionCard, CostSection } from './ActionCards';
import ActionRolls from './ActionRolls';
import { SCHOOL_ICONS } from '../character/schoolIcons';
import { actionTexts, iconOf, signed } from './actionTexts';
import { ACT_ICONS } from './logSymbols';
import type { ActionPanelProps, Choice, PanelTab } from './actionPanel';
import type { GrabChoice } from './GrabPart';
import TargetTab, { type AttackQueue } from './TargetTab';
import { actionTargets, lastTargetOf } from '../../lib/encounters/targets';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/terms';
import '../../i18n/parts/vocabulary';
import { formatMessage } from '../../lib/ui/format';
import { plainTerm, termText } from '../../lib/terms/terms';
import { useSrdPictures } from '../../lib/srd/useSrdPicture';
import { castOptions, castWith, type CastOption } from '../../lib/play/spellbook';
import { refundPaid, spendUses, spentUses } from '../../lib/play/state';
import { poolHealing, type FeatureAction } from '../../lib/encounters/features';
import { actionEvents, damageRoll } from '../../lib/encounters/actions';
import type { SpellAction } from '../../lib/encounters/spellActions';
import { ACTION_COSTS, actionKind, parseDamage, type ActionCost, type AttackMode, type AttackOption } from '../../lib/encounters/events';
import { lastAction, type AttackRecord } from '../../lib/encounters/state';
import { paidForCast, paidForUse, type ActionPaid } from '../../lib/play/paid';
import { showToast } from '../../lib/ui/toast';
import { ACT_ACTIONS, ACT_TARGETED, type ActAction } from '../../lib/play/standardActions';
import { clip } from '../../lib/validate';
import { ATTACK_NAME_MAX } from '../../lib/encounters/events';
import { turnMovement } from '../../lib/encounters/movement';
import { formatMeasure } from '../../lib/ui/units';
import { useSneakAttack } from './useSneakAttack';
import '../../styles/play.css';
import '../../styles/fight.css';

const FightSpellDetails = later(() => import('./FightSpellDetails'));
const GrabPart = later(() => import('./GrabPart'));

/** What an option uses of the turn when taken on the own turn */
const costOf = (item: AttackOption): ActionCost => item.cost ?? 'action';

export function AttackPanel({ dictionary, state, isDm, canAttackWith, pcAttacks, pcAttackCount, pcSpells, pcSheets, lang, pcFeatures, pcSpeed, pcChase, exhaustionNow, distance, ownPlay, blockedPlay, portraits, say, busy, onSend, preset, sheetParts, reactionMode = false }: ActionPanelProps) {
  const t = dictionary.encounters.attack;
  const economy = t.economy;
  const actors = state.combatants.filter((item) => !item.away && canAttackWith(item));
  const preferred = actors.find((item) => item.pid === state.turn) ?? actors[0];
  // Whether or not one of the spells has a picture ([SEC-1])
  useSrdPictures('spell');
  const [actorPid, setActorPid] = useState(preset && actors.some((item) => item.pid === preset.actor) ? preset.actor : (preferred?.pid ?? ''));
  const presetRef = useRef(preset);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [chosenTargets, setChosenTargets] = useState<string[] | null>(null);
  const [mode, setMode] = useState<AttackMode>('normal');
  const [castIndex, setCastIndex] = useState('0');
  /** Points taken from a pool feature (Lay On Hands) */
  const [poolPoints, setPoolPoints] = useState(1);
  /** The spell whose details are open */
  const [lookup, setLookup] = useState<SpellAction | null>(null);
  const [queue, setQueue] = useState<AttackQueue | null>(null);
  /** Grapple or Shove, chosen instead of the actions of the sheet */
  const [grabbing, setGrabbing] = useState<GrabChoice | null>(null);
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
    // A preset (reaction prompt, the sheet) names its own actor, also outside its turn (DM roles reacting with a creature)
    const wanted = presetRef.current;
    if (wanted && actors.some((item) => item.pid === wanted.actor)) return;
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
  const weapon = queue && !queue.free ? null : choice?.from === 'option' && actor?.characterId ? (options[choice.index]?.name ?? null) : null;
  const sneak = useSneakAttack({ dictionary, lang, state, actor, sheet: actor?.characterId ? pcSheets.get(actor.characterId) : undefined, weapon, targets: chosenTargets ?? [], mode });
  const blocked = actor?.characterId && !ownState ? (blockedPlay.get(actor.characterId) ?? 'owner') : null;

  useEffect(() => {
    setQueue(null);
    setGrabbing(null);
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
    // A reaction prompt chose a class feature (Uncanny Dodge): it opens on the target tab as a picked card does
    const featureIndex = wanted?.actor === actorPid && wanted.feature !== undefined ? features.findIndex((item) => item.key === wanted.feature) : -1;
    // Standard actions a feature gives need no target: their cards wait among the actions
    if (featureIndex >= 0 && features[featureIndex].kind !== 'acts') {
      setChoice({ from: 'feature', index: featureIndex });
      setChosenTargets(wanted?.target ? [wanted.target] : null);
      setTab('target');
      return;
    }
    // The sheet chose a weapon (or a DM prompt a stat block Reaction): its attack opens on the target tab
    const attackIndex = wanted?.actor === actorPid && wanted.attack !== undefined ? options.findIndex((item) => item.name === wanted.attack && (item.cost === undefined || item.cost === 'reaction')) : -1;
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
  }, [actorPid, options.length, spells.length, features.length]);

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
  /** A pool feature heals as many points as the user takes, never more than are left */
  const poolLeft = feature?.kind === 'heal-pool' && feature.use && ownState ? Math.max(0, (ownState.limits.uses.find((use) => use.key === feature.use)?.max ?? 0) - spentUses(ownState.state, feature.use)) : null;
  const points = poolLeft === null ? 1 : Math.max(1, Math.min(poolPoints, poolLeft));
  /** Uses the chosen feature takes: the points of a pool, otherwise what one time costs */
  const spending = poolLeft === null ? (feature?.spend ?? 1) : points;
  const option: AttackOption | null = queued
    ? queued
    : feature
      ? feature.option && poolLeft !== null
        ? poolHealing(feature.option, points)
        : (feature.option ?? null)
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

  // A spell without a roll may still name whom it is for (Bless); it needs no target
  const mayTarget = !needsTargets && !!spell;

  // No target is chosen for the actor: every target is picked on purpose (S0, B3)
  const present = state.combatants.filter((item) => !item.away);
  const others = present.filter((item) => item.pid !== actor.pid);
  const pool = acting || feature?.kind === 'target' ? others : heals || (kind === 'effect' && !option?.damage) ? present : others;
  const poolPids = pool.map((item) => item.pid);
  const targets = actionTargets(chosenTargets, poolPids);
  const lastTarget = lastTargetOf(state, actor.pid, poolPids);

  const { masteryName, summary, values } = actionTexts(dictionary);
  /** The attacker's hint when the weapon's mastery comes into play: on a hit, Graze on a miss */
  const masteryNote = (record: AttackRecord): string | undefined => {
    const used = record.kind === 'attack' ? options.find((item) => (item.name === record.name || record.name.startsWith(`${item.name} (`)) && item.mastery) : undefined;
    if (!used?.mastery) return undefined;
    const landed = record.outcome === 'hit' || record.outcome === 'half';
    const applies = used.mastery === 'graze' ? record.outcome === 'miss' : landed;
    return applies ? formatMessage(t.masteryApplies, { name: masteryName(used) ?? '', text: plainTerm(termText(used.mastery, dictionary)) }) : undefined;
  };
  /** A standard action (S2): sent at once, or after the target for Help */
  const takeAction = async (action: ActAction, target?: string, cost?: 'bonus', from?: FeatureAction) => {
    const count = from?.spend ?? 1;
    const paid = from?.use && ownState ? paidForUse(from.use, count) : null;
    const stored = await onSend([{ scope: 'all', event: { t: 'act', pid: actor.pid, action, ...(target ? { target } : {}), ...(cost ? { cost } : {}), ...(paid ? { paid } : {}) } }]);
    // A trait that gives the action a few times spends one, as on the sheet
    if (stored && from?.use && ownState) ownState.update(spendUses(ownState.limits, from.use, count));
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
    const events = actionEvents(actor.pid, sneak.add(option), feature?.kind === 'heal-self' ? [actor.pid] : needsTargets || mayTarget ? targets : [], kind === 'attack' ? mode : 'normal', spell && castLevel > 0 ? castLevel : undefined, undefined, cost, true);
    // The action names what the owner's play state spends on it, so taking it back gives exactly that back (S1)
    const paid: ActionPaid | null = spell && cast && ownState ? paidForCast(cast) : feature?.use && ownState ? paidForUse(feature.use, spending) : null;
    const first = events[0];
    if (paid && first?.scope === 'all' && (first.event.t === 'attack' || first.event.t === 'saveact' || first.event.t === 'effect')) events[0] = { scope: 'all', event: { ...first.event, paid } };
    // A limited stat block action (Recharge, X/Day) spends its use with it
    if (limited) events.push({ scope: 'gm', event: { t: 'use', pid: actor.pid, key: limited.key, delta: 1 } });
    const stored = await onSend(events);
    if (!stored) return;
    // What was chosen may be used up: the next cast starts with the best way again
    setCastIndex('0');
    // The owner's browser spends the slot as on the sheet
    if (spell && cast && ownState) ownState.update((now) => castWith(now, ownState.limits, cast));
    // A feature with limited uses spends one in the owner's play state, as on the sheet
    if (feature?.use && ownState) ownState.update(spendUses(ownState.limits, feature.use, spending));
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
  /** A large action card like the sheet's tiles: symbol, name and its values */
  const actionCard = (key: string, icon: IconName, label: string, detail: string | null, pressed: boolean, onClick: () => void, disabled = false, locked = !!queue) => (
    <ActionCard key={key} icon={icon} label={label} detail={detail} pressed={pressed} disabled={disabled || locked} onClick={onClick} />
  );
  const pick = (next: Choice) => {
    setGrabbing(null);
    setChoice(next);
    // During the Attack action the target stays for the next attack
    if (!queue?.free) setChosenTargets(null);
    setCastIndex('0');
    // Custom attacks fill their fields here first
    if (next.from !== 'custom') setTab('target');
  };
  /** What the actor rolled this turn (reactions included) */
  const rolled = state.attacks.filter((record) => record.pid === actor.pid && record.seq > state.turnSeq);
  const chosenLabel = acting ? sheetTexts[acting].name : feature ? feature.name : queued ? queued.name : queue?.free && option ? option.name : choice.from === 'spell' && spell ? spell.name : choice.from === 'option' ? (option?.name ?? null) : customName.trim() || t.custom;
  /** Standard actions the actor took this turn (S2) */
  const actsThisTurn = state.acts.filter((record) => record.pid === actor.pid && record.seq > state.turnSeq);
  const reactionOnly = reactionMode && !readied;
  // Grapple and Shove need the values of a sheet or stat block (plan 20261221/05, phase 4)
  const body = actor.characterId ? pcChase.get(actor.characterId) : actor.chase;
  const grabPart = (part: 'cards' | 'target') =>
    body && (
      <GrabPart
        key="grab"
        {...{ part, dictionary, state, actor, body, isDm, portraits, distance, onSend }}
        exhaustion={exhaustionNow(actor)}
        chosen={grabbing}
        pool={others}
        busy={busy || !!queue}
        onChoose={(next) => {
          setGrabbing(next);
          setTab('target');
        }}
        onDone={() => {
          setGrabbing(null);
          setTab('actions');
        }}
      />
    );
  /** On the track the Dash is the sprint of the turn */
  const running = !!distance && !!state.track?.runners.some((runner) => runner.pid === actor.pid && runner.out === null);
  const standard = running ? ACT_ACTIONS.filter((action) => action !== 'dash') : ACT_ACTIONS;
  const indexed = options.map((item, index) => ({ item, index }));
  const optionCard = (item: AttackOption, index: number) =>
    actionCard(`o${index}`, iconOf(item), item.name, spent(item) ? t.spentUse : summary(item, false), (!queue || !!queue.free) && choice.from === 'option' && choice.index === index && !opportunity, () => pick({ from: 'option', index }), spent(item), lockedBy(item));
  /** Uses left of a feature's counter; null without a counter or a play state */
  const usesLeft = (entry: FeatureAction): number | null => {
    if (!entry.use || !ownState) return null;
    const max = ownState.limits.uses.find((use) => use.key === entry.use)?.max ?? 0;
    return Math.max(0, max - spentUses(ownState.state, entry.use));
  };
  const featureCards = (cost: ActionCost) =>
    features.flatMap((entry, index) => {
      if ((entry.cost ?? 'action') !== cost) return [];
      const left = usesLeft(entry);
      // A counted use needs the owner's play state (S0, B4)
      const locked = !!entry.use && !ownState;
      const used = left !== null && left < (entry.spend ?? 1);
      if (entry.kind === 'acts') {
        const note = locked ? t.castBlocked.short : used ? t.spentUse : [entry.use ? entry.name : null, left !== null ? formatMessage(t.featureUsesLeft, { left }) : economy[cost]].filter(Boolean).join(' · ');
        return (entry.acts ?? []).filter((action) => action !== 'dash' || !running).map((action) => actionCard(`f${index}-${action}`, ACT_ICONS[action], sheetTexts[action].name, note, false, () => void takeAction(action, undefined, cost === 'bonus' ? 'bonus' : undefined, entry), busy || !!queue || locked || used));
      }
      if (!entry.option) return [];
      const detail = locked ? t.castBlocked.short : used ? t.spentUse : [entry.kind === 'heal-pool' ? null : values(entry.option), left !== null ? formatMessage(entry.kind === 'heal-pool' ? t.featurePoolLeft : t.featureUsesLeft, { left }) : null].filter(Boolean).join(' · ');
      return [actionCard(`f${index}`, entry.kind === 'attack' ? 'swords' : iconOf(entry.option), entry.name, detail, !queue && choice.from === 'feature' && choice.index === index, () => pick({ from: 'feature', index }), locked || used)];
    });
  // The spellbook of a fight goes by level, cantrips first; each card names its casting time
  const spellLevels = [...new Set(spells.map((item) => item.entry.level))].sort((a, b) => a - b);
  /** "2 of 4 free" beside a level's heading; Pact Magic pays for every level up to its own */
  const freeSlots = (level: number): string | undefined => {
    if (!ownState || level === 0) return undefined;
    const { limits, state: play } = ownState;
    const max = limits.slots[level - 1] ?? 0;
    const pact = limits.pact && level <= limits.pact.level ? limits.pact.count : 0;
    return [
      max > 0 ? formatMessage(t.slotsFree, { left: max - (play.spentSlots[level - 1] ?? 0), max }) : null,
      pact > 0 ? formatMessage(t.pactFree, { left: pact - play.spentPact, max: pact }) : null,
    ].filter(Boolean).join(' · ') || undefined;
  };
  const spellCard = (item: SpellAction, index: number): ReactNode[] => {
    const { level } = item.entry;
    const cast = item.at(level);
    if (reactionOnly && costOf(cast) !== 'reaction') return [];
    const locked = level > 0 && !ownState;
    const none = level > 0 && !!ownState && castOptions(item.entry, ownState.state, ownState.limits).length === 0;
    const free = !locked && !none && level > 0 && !!ownState && castOptions(item.entry, ownState.state, ownState.limits)[0]?.kind === 'free';
    const detail = [item.longCast ?? economy[costOf(cast)], locked ? t.castBlocked.short : none ? t.noSlots : summary(cast, false), free ? t.freeCast : null].filter(Boolean).join(' · ');
    return [
      <ActionCard
        key={`s${index}`}
        icon={SCHOOL_ICONS[item.school]}
        picture={item.image}
        label={item.name}
        detail={detail}
        pressed={!queue && choice.from === 'spell' && choice.index === index}
        disabled={locked || none || !!queue}
        onClick={() => pick({ from: 'spell', index })}
        info={{ label: formatMessage(dictionary.characters.info.details, { name: item.name }), onOpen: () => setLookup(item) }}
      />,
    ];
  };
  /** Cards grouped by what they use of the turn (S2); empty groups stay out */
  const costSection = (cost: ActionCost, cards: ReactNode[]) => <CostSection key={cost} label={economy[cost]} cards={cards} />;
  const tabs: TabItem<PanelTab>[] = [
    { id: 'actions', label: t.tabs.actions, icon: 'swords' },
    ...(spells.length > 0 ? [{ id: 'spells' as const, label: t.tabs.spells, icon: 'book-open' as const }] : []),
    { id: 'target', label: t.tabs.target, icon: 'crosshair' },
    { id: 'rolls', label: t.tabs.rolls, icon: 'dices', ...(rolled.length + actsThisTurn.length > 0 ? { count: rolled.length + actsThisTurn.length } : {}) },
  ];
  const shown: PanelTab = tab === 'spells' && spells.length === 0 ? 'actions' : tab;
  // The own last action, while its turn runs (S1); only where the play state can give back what it paid
  const last = lastAction(state, (item) => !!item.characterId && ownPlay.has(item.characterId));
  const lastName = last
    ? (() => {
        const act = state.acts.find((record) => record.seq === last.seq);
        const grab = state.grabs.find((record) => record.seq === last.seq);
        if (grab) return grab.way === 'hold' ? t.grabbed.hold : t.grabbed.shove;
        return act ? sheetTexts[act.action].name : (state.attacks.find((record) => record.seq === last.seq)?.name ?? '');
      })()
    : '';
  const takeBack = async () => {
    if (!last) return;
    const owner = state.combatants.find((item) => item.pid === last.pid)?.characterId;
    const stored = await onSend([{ scope: 'all', event: { t: 'withdraw', event: last.seq } }]);
    if (!stored) return;
    const play = owner ? ownPlay.get(owner) : undefined;
    const { paid } = last;
    if (paid && play) play.update((now) => refundPaid(now, play.limits, paid));
    showToast(formatMessage(t.takenBack, { action: lastName }), 'success');
  };
  const looked = actor.characterId ? pcSheets.get(actor.characterId) : undefined;
  const prefix = `action-panel-${actor.pid}`;
  const movement = actor.characterId ? turnMovement(state, actor, pcSpeed.get(actor.characterId), ownState?.state.exhaustion ?? 0) : null;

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
            {movement !== null && (
              <li className="realm-economy-chip">
                <Icon name="footprints" />
                <span className="sr-only">{formatMessage(economy.movementLeft, { distance: formatMeasure(movement, 'foot') })}</span>
                <span aria-hidden="true">{formatMeasure(movement, 'foot')}</span>
              </li>
            )}
          </ul>
        </div>
        {actors.length > 1 && (
          <SelectField label={t.attacker} value={actorPid} options={actors.map((item) => ({ value: item.pid, label: item.name }))} onChange={setActorPid} className="w-56" />
        )}
      </div>

      {last && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-subtle bg-surface px-3 py-2">
          <p className="text-xs text-fg-secondary">{formatMessage(t.takeBackHint, { action: lastName })}</p>
          <Button size="sm" variant="secondary" icon="rotate-ccw" disabled={busy} onClick={() => void takeBack()}>
            {t.takeBack}
          </Button>
        </div>
      )}

      <Tabs tabs={tabs} value={shown} onChange={setTab} label={t.tabs.label} idPrefix={prefix} className="realm-tabs--fill" />

      <div {...tabPanelProps(prefix, 'actions', shown === 'actions')} className="space-y-4">
        {reactionOnly && <p className="text-xs text-fg-secondary">{t.reactionModeHint}</p>}
        {!reactionOnly &&
          costSection('action', [
            ...indexed.filter(({ item }) => costOf(item) === 'action').map(({ item, index }) => optionCard(item, index)),
            ...featureCards('action'),
            ...(body ? [grabPart('cards')] : []),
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
              {standard.map((action) => (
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
        {spellLevels.map((level) => (
          <CostSection key={level} label={level === 0 ? dictionary.characters.view.cantrips : formatMessage(dictionary.rules.spellLevel, { level })} note={freeSlots(level)} cards={spells.flatMap((item, index) => (item.entry.level === level ? spellCard(item, index) : []))} />
        ))}
      </div>

      <div {...tabPanelProps(prefix, 'target', shown === 'target')} className="space-y-3">
        {grabbing && grabPart('target')}
        {!grabbing && <TargetTab
          distance={distance}
          say={say}
          dictionary={dictionary}
          state={state}
          isDm={isDm}
          portraits={portraits}
          busy={busy}
          actor={actor}
          chosenLabel={chosenLabel}
          option={option}
          acting={acting}
          spell={spell}
          onSpellDetails={setLookup}
          casts={casts}
          castIndex={castIndex}
          onCastIndex={setCastIndex}
          poolPoints={poolLeft === null ? null : { value: points, left: poolLeft }}
          onPoolPoints={setPoolPoints}
          queue={queue}
          onStopQueue={() => setQueue(null)}
          needsTargets={needsTargets}
          mayTarget={mayTarget}
          unread={!!spell?.unread}
          extra={sneak.box}
          pool={pool}
          targets={targets}
          lastTarget={lastTarget}
          onTargets={setChosenTargets}
          mode={mode}
          onMode={setMode}
          spent={!!option && spent(option)}
          onAct={() => void act()}
        />}
      </div>

      <div {...tabPanelProps(prefix, 'rolls', shown === 'rolls')}>
        <ActionRolls dictionary={dictionary} actor={actor} actsThisTurn={actsThisTurn} rolled={rolled} say={say} busy={busy} onDamage={rollDamage} noteOf={masteryNote} />
      </div>
      {lookup && looked && <FightSpellDetails spell={lookup} derived={looked} dictionary={dictionary} lang={lang} onClose={() => setLookup(null)} />}
    </div>
  );
}

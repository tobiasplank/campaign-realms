/**
 * Actions in a running encounter (phase P6c, E5): the panel to act (actor,
 * action, targets, advantage). It goes in steps: choose (ActionField.tsx, by
 * category and what fits now, plan 20261229_plan_fight_field.md), aim
 * (TargetTab.tsx), read what happened (ActionRolls.tsx). The cards and the
 * words of actions stand in ActionCards.tsx and actionTexts.ts.
 * Outside their turn players look at everything and keep an action for it.
 * Players use everything their sheet offers: weapons and spells (slots are
 * spent in the owner's play state as on the sheet). Monsters use their stat
 * block's attacks, save actions and Multiattack. The actor's browser rolls
 * attack and damage together; DM roles resolve attacks against the armor
 * class (automatically when it is known), roll monster saves and may
 * override or take back any result. Players never see a monster's armor
 * class or save values: they only learn the outcome.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { later } from '../base/Later';
import ActionField, { type FieldEntry, type FieldLevel } from './ActionField';
import { ActionCard, ActsCard, Fold, type CardMark } from './ActionCards';
import ActionRolls from './ActionRolls';
import { SCHOOL_ICONS } from '../character/schoolIcons';
import { actionTexts, iconOf, signed } from './actionTexts';
import { ACT_ICONS } from './logSymbols';
import { ACTION_LIST, FIELD_CATEGORIES, type ActionPanelProps, type Choice, type FieldCategory, type NotedAction, type PanelStep } from './actionPanel';
import type { GrabChoice } from './GrabPart';
import TargetTab, { type AttackQueue } from './TargetTab';
import { actionTargets, lastTargetOf } from '../../lib/encounters/targets';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import '../../i18n/parts/characters';
import '../../i18n/parts/sheetSearchWords';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import '../../i18n/parts/terms';
import '../../i18n/parts/vocabulary';
import '../../i18n/parts/sheetInfo';
import { formatMessage } from '../../lib/ui/format';
import { plainTerm, termText } from '../../lib/terms/terms';
import { useSrdPictures } from '../../lib/srd/useSrdPicture';
import { checkEntries, creatureChecks, findChecks } from '../../lib/encounters/checks';
import { bySpellRank, groupOf, secondAttack, secondGroup, type FieldTurn } from '../../lib/encounters/fieldGroups';
import { panelAfterTurn } from '../../lib/encounters/panelTurn';
import { opensSecond, weaponFacts, type WeaponFacts } from '../../lib/encounters/weaponFacts';
import { activeConditions } from '../../lib/play/conditions';
import { SKILL_ABILITY } from '../../lib/srd/vocabulary';
import { castOptions, castWith, usesSlots, type CastOption } from '../../lib/play/spellbook';
import { refundPaid, spendUses, spentUses } from '../../lib/play/state';
import { poolHealing, type FeatureAction } from '../../lib/encounters/features';
import { actionEvents, damageRoll } from '../../lib/encounters/actions';
import type { SpellAction } from '../../lib/encounters/spellActions';
import { actionKind, parseDamage, type ActionCost, type AttackMode, type AttackOption } from '../../lib/encounters/events';
import { lastAction, type AttackRecord } from '../../lib/encounters/state';
import { paidForCast, paidForUse, type ActionPaid } from '../../lib/play/paid';
import { showToast } from '../../lib/ui/toast';
import { ACT_ACTIONS, ACT_TARGETED, type ActAction } from '../../lib/play/standardActions';
import { clip } from '../../lib/validate';
import { ATTACK_NAME_MAX } from '../../lib/encounters/events';
import FightEconomy from './FightEconomy';
import { textsMatch } from '../../lib/sheetSearch/search';
import { formatMeasure, inUnits, unbroken } from '../../lib/ui/units';
import { useSneakAttack } from './useSneakAttack';
import '../../styles/play.css';
import '../../styles/fight.css';

const FightSpellDetails = later(() => import('./FightSpellDetails'));
const GrabPart = later(() => import('./GrabPart'));
const FightChecks = later(() => import('./FightChecks'), { spinner: true });
const FightReading = later(() => import('./FightReading'), { start: 'idle' });

/** What an option uses of the turn when taken on the own turn */
const costOf = (item: AttackOption): ActionCost => item.cost ?? 'action';

export function AttackPanel({ dictionary, state, isDm, canAttackWith, pcAttacks, pcAttackCount, pcSpells, pcSheets, lang, pcFeatures, pcSpeed, pcChase, exhaustionNow, distance, ownPlay, blockedPlay, portraits, say, busy, onSend, preset, sheetParts, userId, noted, onNote, veiled = false, split = false, shownEconomy = null, idle, foot }: ActionPanelProps) {
  const t = dictionary.encounters.attack;
  const field = dictionary.fightField;
  const economy = t.economy;
  const actors = state.combatants.filter((item) => !item.away && canAttackWith(item));
  const preferred = actors.find((item) => item.pid === state.turn) ?? actors[0];
  // Whether or not one of the spells or weapons has a picture ([SEC-1])
  useSrdPictures('spell');
  useSrdPictures('item');
  const [actorPid, setActorPid] = useState(preset && actors.some((item) => item.pid === preset.actor) ? preset.actor : (preferred?.pid ?? ''));
  const presetRef = useRef(preset);
  /** What is chosen costs the Reaction (set below, where the choice is known) */
  const reacting = useRef(false);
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
  const [step, setStep] = useState<PanelStep>('field');
  const [category, setCategory] = useState<FieldCategory>('attacks');
  const [query, setQuery] = useState('');
  /** The weapon whose details are open */
  const [weaponLookup, setWeaponLookup] = useState<string | null>(null);
  const sheetTexts = dictionary.characters.sheet.actions;

  // Follow the turn while the reader hasn't picked someone else
  useEffect(() => {
    if (preferred && !actors.some((item) => item.pid === actorPid)) setActorPid(preferred.pid);
  }, [preferred, actors, actorPid]);
  const lastTurn = useRef<string | null>(null);
  useEffect(() => {
    // A preset (reaction prompt, the sheet) names its own actor, also outside its turn (DM roles reacting with a creature)
    const wanted = presetRef.current;
    if (wanted && actors.some((item) => item.pid === wanted.actor)) {
      lastTurn.current = state.turn;
      return;
    }
    const mine = state.turn !== null && actors.some((item) => item.pid === state.turn);
    const change = panelAfterTurn({ before: lastTurn.current, now: state.turn, actor: actorPid, mine, aiming: step === 'target', reaction: reacting.current });
    lastTurn.current = state.turn;
    setQueue(null);
    if (change.ended) {
      setMode('normal');
      setGrabbing(null);
    }
    setActorPid(change.actor);
    if (mine && change.actor === actorPid && openNoted()) return;
    if (!change.stays) setStep('field');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow the turn only (the same combatant may be up twice in a row); a manual choice stays until the next turn
  }, [state.turn, state.turnSeq]);

  const actor = state.combatants.find((item) => item.pid === actorPid);
  const options = useMemo(() => (actor ? (actor.characterId ? (pcAttacks.get(actor.characterId) ?? []) : actor.attacks) : []), [actor, pcAttacks]);
  const ownState = actor?.characterId ? ownPlay.get(actor.characterId) : undefined;
  // Spells always show; levelled ones are cast by the owner, whose browser spends the slot (S0, B4)
  const spells = useMemo(() => (actor?.characterId ? (pcSpells.get(actor.characterId) ?? []) : []), [actor, pcSpells]);
  const features = useMemo(() => (actor?.characterId ? (pcFeatures.get(actor.characterId) ?? []) : []), [actor, pcFeatures]);
  const derived = actor?.characterId ? pcSheets.get(actor.characterId) : undefined;
  /** What the cards show of a sheet's weapons, by the names of their options */
  const weapons = useMemo(
    () => (derived ? weaponFacts(derived.sheet, derived.content, lang, dictionary.characters.play.unarmedStrike, t.offHandName) : new Map<string, WeaponFacts>()),
    [derived, lang, dictionary, t],
  );
  // A creature rolls with its stat block
  const checks = useMemo(() => {
    const values = derived ? derived.sheet : isDm && actor && !actor.characterId ? creatureChecks(actor, SKILL_ABILITY) : null;
    return values ? checkEntries(values, dictionary, SKILL_ABILITY, lang) : [];
  }, [derived, isDm, actor, dictionary, lang]);
  const weaponList = useMemo(() => [...weapons.values()], [weapons]);
  /** A player outside the own turn: Reactions act at once, everything else waits or is readied */
  const offTurn = !isDm && !!actor && actor.pid !== state.turn;
  /** Opens what was kept for this turn, once; false where nothing (that still exists) was kept */
  const openNoted = (): boolean => {
    if (!noted || noted.actor !== state.turn || noted.actor !== actorPid) return false;
    onNote(null);
    const { choice: kept, name } = noted;
    const list: readonly { name: string }[] = kept.from === 'option' ? options : kept.from === 'spell' ? spells : features;
    const index = kept.from === 'act' ? (kept.feature ?? 0) : list.findIndex((item) => item.name === name);
    if (kept.from === 'custom' || index < 0) return false;
    const spell = kept.from === 'spell' ? spells[index] : undefined;
    const way = spell && ownState ? castOptions(spell.entry, ownState.state, ownState.limits).findIndex((item) => item.kind === noted.cast?.kind && item.level === noted.cast.level) : -1;
    setQueue(null);
    setGrabbing(null);
    setChoice(kept.from === 'act' ? kept : { from: kept.from, index });
    setChosenTargets(noted.targets.length > 0 ? noted.targets : null);
    setMode(noted.mode);
    setCastIndex(String(Math.max(0, way)));
    setPoolPoints(noted.points);
    setStep('target');
    return true;
  };
  const weapon = queue && !queue.free ? null : choice?.from === 'option' && actor?.characterId ? (options[choice.index]?.name ?? null) : null;
  const sneak = useSneakAttack({ dictionary, lang, state, actor, sheet: derived, weapon, targets: chosenTargets ?? [], mode });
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
      setStep('target');
      return;
    }
    // A reaction prompt chose a class feature (Uncanny Dodge): it opens on the target tab as a picked card does
    const featureIndex = wanted?.actor === actorPid && wanted.feature !== undefined ? features.findIndex((item) => item.key === wanted.feature) : -1;
    // Standard actions a feature gives need no target: their cards wait among the actions
    if (featureIndex >= 0 && features[featureIndex].kind !== 'acts') {
      setChoice({ from: 'feature', index: featureIndex });
      setChosenTargets(wanted?.target ? [wanted.target] : null);
      setStep('target');
      return;
    }
    // The sheet chose a weapon (or a DM prompt a stat block Reaction): its attack opens on the target tab
    const attackIndex = wanted?.actor === actorPid && wanted.attack !== undefined ? options.findIndex((item) => item.name === wanted.attack && (item.cost === undefined || item.cost === 'reaction')) : -1;
    if (attackIndex >= 0) {
      setChoice({ from: 'option', index: attackIndex, ...(offTurn && !options[attackIndex]?.ranged ? { reaction: true as const } : {}) });
      setChosenTargets(null);
      setStep('target');
      return;
    }
    const reactionIndex = options.findIndex((item) => item.cost === 'reaction');
    const meleeIndex = options.findIndex((item) => actionKind(item) === 'attack' && !item.ranged);
    setChoice(
      offTurn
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
    setCategory(options.length > 0 || spells.length === 0 ? 'attacks' : 'spells');
    setQuery('');
    if (!openNoted()) setStep('field');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the actor or its lists change in size; a slot spent on a cast keeps the choice
  }, [actorPid, options.length, spells.length, features.length]);

  const closeWeapon = useCallback(() => setWeaponLookup(null), []);
  const exhaustion = actor ? exhaustionNow(actor) : 0;
  const rollModes = derived?.sheet.traits?.rollModes;
  const rollConditions = useMemo(
    () => ({ active: activeConditions(actor?.conditions ?? [], exhaustion, actor?.health === 'defeated'), exhaustion, ...(rollModes ? { rollModes } : {}) }),
    [actor?.conditions, actor?.health, exhaustion, rollModes],
  );
  // The card that was pressed is gone with its step: the keyboard goes on inside the panel
  const place = useRef<HTMLDivElement>(null);
  const lastStep = useRef(step);
  useEffect(() => {
    const active = document.activeElement;
    if (lastStep.current !== step && (!active || active === document.body || active.closest('[hidden]'))) place.current?.focus({ preventScroll: true });
    lastStep.current = step;
  }, [step]);

  if (actors.length === 0 || !actor || !choice) return null;

  const spell = choice.from === 'spell' ? spells[choice.index] : undefined;
  const casts: CastOption[] = spell && ownState ? castOptions(spell.entry, ownState.state, ownState.limits) : [];
  const cast = casts[Number(castIndex)] ?? casts[0];
  const castLevel = spell ? (spell.entry.level === 0 ? 0 : (cast?.level ?? spell.entry.level)) : 0;
  const customFormula = customDamage.trim() === '' ? null : customDamage.trim();
  const customValid = customName.trim() !== '' && (customFormula === null || parseDamage(customFormula) !== null);
  const queued = queue && !queue.free ? options.find((item) => item.name === queue.steps[queue.step]) : undefined;
  const attackCount = actor.characterId ? (pcAttackCount.get(actor.characterId) ?? 1) : 1;
  /** The extra attack of a Light weapon: never one of the Attack action's own */
  const isSecond = (item: AttackOption) => weapons.get(item.name)?.second === true;
  const firstAttack = options.findIndex((item) => actionKind(item) === 'attack' && !isSecond(item));
  /** Weapons stay open to choose during the Attack action of Extra Attack */
  const lockedBy = (item: AttackOption) => !!queue && !(queue.free && actionKind(item) === 'attack' && !isSecond(item));
  const acting = choice.from === 'act' ? choice.action : null;
  /** The feature that gives a standard action (Cunning Action) */
  const actingBy = choice.from === 'act' && choice.feature !== undefined ? features[choice.feature] : undefined;
  /** Only Help as an action of its own names a creature */
  const actTarget = acting !== null && !actingBy && ACT_TARGETED.includes(acting);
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
  const needsTargets = !selfOnly && (acting !== null ? actTarget : feature?.kind === 'target' || kind !== 'effect' || heals || !!option?.damage);

  // A spell without a roll may still name whom it is for (Bless); it needs no target
  const mayTarget = !needsTargets && !!spell;

  // No target is chosen for the actor: every target is picked on purpose (S0, B3)
  const present = state.combatants.filter((item) => !item.away);
  const others = present.filter((item) => item.pid !== actor.pid);
  const pool = acting || feature?.kind === 'target' ? others : heals || (kind === 'effect' && !option?.damage) ? present : others;
  const poolPids = pool.map((item) => item.pid);
  const targets = actionTargets(chosenTargets, poolPids);
  const lastTarget = lastTargetOf(state, actor.pid, poolPids);

  const { masteryName, values } = actionTexts(dictionary);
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
    if (stored) setStep('rolls');
  };

  const act = async () => {
    if (acting) {
      if (!actTarget || targets.length === 1) await takeAction(acting, actTarget ? targets[0] : undefined, actingBy?.cost === 'bonus' ? 'bonus' : undefined, actingBy);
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
    if (!more) setStep('rolls');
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
  const pick = (next: Choice) => {
    setGrabbing(null);
    setChoice(next);
    // During the Attack action the target stays for the next attack
    if (!queue?.free) setChosenTargets(null);
    setCastIndex('0');
    // Custom attacks fill their fields here first
    if (next.from !== 'custom') setStep('target');
  };
  /** Beside the list, or while attacks follow each other, the row of what is aimed stays marked */
  const aimed = !grabbing && step !== 'rolls' && (!!queue?.free || (split && (step === 'target' || !offTurn)));
  /** What the actor rolled this turn (reactions included) */
  const rolled = state.attacks.filter((record) => record.pid === actor.pid && record.seq > state.turnSeq);
  const chosenLabel = acting ? sheetTexts[acting].name : feature ? feature.name : queued ? queued.name : queue?.free && option ? option.name : choice.from === 'spell' && spell ? spell.name : choice.from === 'option' ? (option?.name ?? null) : customName.trim() || t.custom;
  /** Standard actions the actor took this turn (S2) */
  const actsThisTurn = state.acts.filter((record) => record.pid === actor.pid && record.seq > state.turnSeq);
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
        busy={busy || !!queue || offTurn}
        onChoose={(next) => {
          setGrabbing(next);
          setStep('target');
        }}
        onDone={() => {
          setGrabbing(null);
          setStep('field');
        }}
      />
    );
  /** On the track the Dash is the sprint of the turn */
  const running = !!distance && !!state.track?.runners.some((runner) => runner.pid === actor.pid && runner.out === null);
  const standard = running ? ACT_ACTIONS.filter((action) => action !== 'dash') : ACT_ACTIONS;
  const turn: FieldTurn = { own: actor.pid === state.turn, spent: actor.spent };
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? '';
  /** How far an action gets: a Dagger reaches and flies */
  const distanceOf = (item: AttackOption): string | null => {
    const feet = (value: number) => unbroken(formatMeasure(value, 'foot'));
    const reach = item.reach ? feet(item.reach) : null;
    const range = item.range ? (item.range[0] === item.range[1] ? feet(item.range[0]) : `${new Intl.NumberFormat(lang).format(inUnits(item.range[0], 'foot'))}/${feet(item.range[1])}`) : null;
    return reach && range ? formatMessage(field.distance.both, { reach, range }) : (reach ?? range);
  };
  /** Nothing where nothing is rolled: the card then speaks through its name and marks */
  const valuesOf = (item: AttackOption) => (actionKind(item) === 'effect' && !item.damage && !item.heal ? null : values(item));
  /** What an option brings: bonus, damage with its type, distance */
  const detailOf = (item: AttackOption): string => {
    const type = item.damage ? weapons.get(item.name)?.attack.damageType : undefined;
    return [type ? `${values(item)} ${dictionary.vocabulary.damageTypes[type]}` : valuesOf(item), distanceOf(item)].filter(Boolean).join(', ');
  };
  const costMark = (cost: ActionCost): CardMark[] => (cost === 'action' ? [] : [{ text: economy[cost] }]);
  const entries: FieldEntry[] = [];

  // Attacks: every option of the sheet or stat block, the extra attack of Light weapons, features that attack
  const extras = [...weapons].filter(([, facts]) => facts.second).map(([name]) => name);
  const secondOf = (facts: WeaponFacts) => secondAttack(turn.own ? rolled : [], opensSecond(weapons, facts), extras);
  const optionCard = (item: AttackOption, index: number, reaction?: true) => {
    const facts = weapons.get(item.name);
    const used = spent(item);
    const mastered = masteryName(item);
    const second = facts?.second ? secondOf(facts) : null;
    const extra = second ? (second === 'waits' ? field.second.waits : second === 'used' ? field.second.used : null) : reaction ? field.opportunity.when : null;
    return (
      <ActionCard
        icon={iconOf(item)}
        picture={facts?.image}
        pictureKind="item"
        label={reaction ? formatMessage(t.opportunityName, { weapon: item.name }) : item.name}
        when={extra}
        detail={used ? t.spentUse : detailOf(item)}
        marks={[...costMark(reaction ? 'reaction' : costOf(item)), ...(mastered ? [{ text: mastered }] : [])]}
        pressed={aimed && choice.from === 'option' && choice.index === index && choice.reaction === reaction}
        disabled={used || (reaction ? !!queue : lockedBy(item))}
        onClick={() => pick({ from: 'option', index, ...(reaction ? { reaction } : {}) })}
        info={facts ? { label: formatMessage(field.weaponInfo, { name: facts.weapon }), onOpen: () => setWeaponLookup(facts.weapon) } : undefined}
      />
    );
  };
  const attackEntry = (key: string, group: FieldEntry['group'], words: string[], node: ReactNode, apart?: true) => entries.push({ key, category: 'attacks', group, words, node, ...(apart ? { apart } : {}) });
  const several = (key: string, label: string, detail: string, pressed: boolean, start: () => void) =>
    attackEntry(key, groupOf('action', turn), [label, detail], <ActionCard icon="swords" label={label} detail={detail} {...(offTurn ? { reason: field.acts.ownTurn } : {})} pressed={pressed} disabled={busy || !!queue || offTurn} onClick={start} />);
  if (attackCount > 1 && firstAttack >= 0)
    several('attack-action', formatMessage(t.attackAction, { count: attackCount }), t.attackActionDetail, !!queue?.free, () => {
      // Starts with the chosen weapon (or the first one); each attack keeps the target unless it changes
      const chosen = choice.from === 'option' ? options[choice.index] : undefined;
      const index = chosen && actionKind(chosen) === 'attack' && !isSecond(chosen) ? options.indexOf(chosen) : firstAttack;
      setChoice({ from: 'option', index });
      setChosenTargets(targets.length > 0 ? [targets[0]] : null);
      setQueue({ steps: Array.from({ length: attackCount }, () => options[index].name), step: 0, free: true });
      setStep('target');
    });
  if (actor.multi.length > 1)
    several('multi', formatMessage(t.multiattack, { count: actor.multi.length }), actor.multi.join(', '), !!queue, () => {
      // Each step attacks one target; it stays for the next step
      setChosenTargets(targets.length > 0 ? [targets[0]] : null);
      setQueue({ steps: actor.multi, step: 0 });
      setStep('target');
    });
  for (const [index, item] of options.entries()) {
    const facts = weapons.get(item.name);
    attackEntry(`o${index}`, facts?.second ? secondGroup(secondOf(facts), item.cost === 'bonus' ? 'bonus' : undefined, turn) : groupOf(costOf(item), turn), [item.name, masteryName(item) ?? ''], optionCard(item, index));
  }
  if (body && (body.grab !== undefined || state.holds.some((hold) => hold.by === actor.pid || hold.target === actor.pid)))
    attackEntry('grab', groupOf('action', turn), [t.grabbed.hold, t.grabbed.shove], grabPart('cards'));
  // An Opportunity Attack goes with every melee weapon: the first one stands open
  const melee = options.flatMap((item, index) => (actionKind(item) === 'attack' && !item.ranged && costOf(item) === 'action' && !isSecond(item) ? [{ item, index }] : []));
  if (melee.length > 0) attackEntry(`oa${melee[0].index}`, groupOf('reaction', turn), [formatMessage(t.opportunityName, { weapon: melee[0].item.name })], optionCard(melee[0].item, melee[0].index, true));
  if (melee.length > 1)
    attackEntry(
      'oa-more',
      groupOf('reaction', turn),
      melee.slice(1).map(({ item }) => formatMessage(t.opportunityName, { weapon: item.name })),
      <Fold icon="slot-weapon" label={field.opportunity.others} detail={melee.slice(1).map(({ item }) => item.name).join(', ')}>
        <div className={ACTION_LIST}>{melee.slice(1).map(({ item, index }) => <Fragment key={index}>{optionCard(item, index, true)}</Fragment>)}</div>
      </Fold>,
      true,
    );

  // Features: attacks stand with the weapons, everything else among the actions
  /** Uses left of a feature's counter; null without a counter or a play state */
  const usesLeft = (entry: FeatureAction): number | null => {
    if (!entry.use || !ownState) return null;
    const max = ownState.limits.uses.find((use) => use.key === entry.use)?.max ?? 0;
    return Math.max(0, max - spentUses(ownState.state, entry.use));
  };
  /** A standard action: at once on the own turn; outside it, and for Help, over the next step */
  const chooseAct = (action: ActAction, index?: number) => {
    const from = index === undefined ? undefined : features[index];
    if (offTurn || (!from && ACT_TARGETED.includes(action))) pick({ from: 'act', action, ...(index === undefined ? {} : { feature: index }) });
    else void takeAction(action, undefined, from?.cost === 'bonus' ? 'bonus' : undefined, from);
  };
  const actsOf = (actions: readonly ActAction[]) => actions.map((action) => ({ action, ...sheetTexts[action] }));
  for (const [index, entry] of features.entries()) {
    const cost = entry.cost ?? 'action';
    const left = usesLeft(entry);
    // A counted use needs the owner's play state (S0, B4)
    const locked = !!entry.use && !ownState;
    const used = left !== null && left < (entry.spend ?? 1);
    const uses = left !== null ? formatMessage(entry.kind === 'heal-pool' ? t.featurePoolLeft : t.featureUsesLeft, { left }) : null;
    const acts = (entry.acts ?? []).filter((action) => action !== 'dash' || !running);
    const base = { key: `f${index}`, category: entry.kind === 'attack' ? ('attacks' as const) : ('actions' as const), group: groupOf(cost, turn) };
    if (entry.kind === 'acts') {
      if (acts.length === 0) continue;
      const detail = locked ? t.castBlocked.short : used ? t.spentUse : [field.acts.oneOf, uses].filter(Boolean).join(', ');
      entries.push({ ...base, words: [entry.name, ...acts.map((action) => sheetTexts[action].name)], node: <ActsCard icon="footprints" label={entry.name} detail={detail} marks={costMark(cost)} acts={actsOf(acts)} disabled={busy || !!queue || locked || used} onTake={(action) => chooseAct(action, index)} /> });
    } else if (entry.option) {
      const detail = locked ? t.castBlocked.short : used ? t.spentUse : [entry.kind === 'heal-pool' ? null : valuesOf(entry.option), uses].filter(Boolean).join(', ');
      entries.push({ ...base, words: [entry.name], node: <ActionCard icon={entry.kind === 'attack' ? 'swords' : iconOf(entry.option)} label={entry.name} detail={detail} marks={costMark(cost)} pressed={aimed && choice.from === 'feature' && choice.index === index} disabled={locked || used || !!queue} onClick={() => pick({ from: 'feature', index })} /> });
    }
  }
  const standardButtons = (
    <div className="realm-surface realm-fight-pairs">
      {actsOf(standard).map(({ action, name, summary }) => (
        <button key={action} type="button" title={summary} disabled={busy || !!queue} onClick={() => chooseAct(action)}>
          <Icon name={ACT_ICONS[action]} />
          <span className="min-w-0">{name}</span>
        </button>
      ))}
    </div>
  );
  const standardNow = groupOf('action', turn) === 'now';
  entries.push({
    key: 'standard',
    category: 'actions',
    group: standardNow ? 'now' : 'later',
    words: [t.standardActions, ...standard.map((action) => sheetTexts[action].name)],
    apart: true,
    node: standardNow ? (
      <section className="space-y-2" aria-label={t.standardActions}>
        <h4 className="realm-fight-heading">{t.standardActions}</h4>
        {standardButtons}
      </section>
    ) : (
      <Fold icon="swords" label={isDm ? field.acts.nextOf : field.acts.next} detail={standard.map((action) => sheetTexts[action].name).join(', ')}>
        {standardButtons}
      </Fold>
    ),
  });

  // Spells: free ones first, then the ones cast most in this fight; what takes a minute or longer is only there to read up
  const castsOf = (name: string) => new Set([...state.attacks, ...state.selfEffects].filter((record) => record.pid === actor.pid && record.name === name).map((record) => record.seq)).size;
  spells
    .flatMap((item, index) => {
      if (item.longCast) return [];
      const { level } = item.entry;
      const ways = level > 0 && ownState ? castOptions(item.entry, ownState.state, ownState.limits) : [];
      const [first] = ways;
      return [{ item, index, ways, level, gratis: first?.kind === 'free' ? first.left : 0, free: first?.kind === 'free', casts: castsOf(item.name) }];
    })
    .sort(bySpellRank)
    .forEach(({ item, index, ways, level, gratis, free }) => {
      const at = item.at(level);
      const locked = level > 0 && !ownState;
      const none = level > 0 && !!ownState && ways.length === 0;
      entries.push({
        key: `s${index}`,
        category: 'spells',
        group: none ? 'later' : groupOf(costOf(at), turn),
        level,
        words: [item.name, level === 0 ? field.marks.cantrip : formatMessage(field.marks.level, { level })],
        node: (
          <ActionCard
            icon={SCHOOL_ICONS[item.school]}
            picture={item.image}
            label={item.name}
            detail={detailOf(at)}
            {...(locked ? { reason: t.castBlocked.short } : none ? { reason: usesSlots(item.entry) ? t.noSlots : t.noCharges } : {})}
            marks={[
              ...(free ? [{ text: formatMessage(field.marks.free, { left: gratis }), gold: true as const }] : []),
              { text: level === 0 ? field.marks.cantrip : formatMessage(field.marks.level, { level }) },
              ...costMark(costOf(at)),
              ...(item.concentration ? [{ text: field.marks.concentration }] : []),
            ]}
            pressed={aimed && choice.from === 'spell' && choice.index === index}
            disabled={locked || none || !!queue}
            onClick={() => pick({ from: 'spell', index })}
            info={{ label: formatMessage(dictionary.sheetInfo.details, { name: item.name }), onOpen: () => setLookup(item) }}
          />
        ),
      });
    });
  /** Slots of a level; Pact Magic pays for every level up to its own */
  const slotsOf = (level: number): FieldLevel['slots'] => {
    if (!ownState || level === 0) return undefined;
    const { limits, state: play } = ownState;
    const max = limits.slots[level - 1] ?? 0;
    const pact = limits.pact && level <= limits.pact.level ? limits.pact.count : 0;
    return max + pact === 0 ? undefined : { left: Math.max(0, max - (play.spentSlots[level - 1] ?? 0)) + Math.max(0, pact - (pact > 0 ? play.spentPact : 0)), max: max + pact };
  };
  const levels = [...new Set(entries.flatMap((entry) => (entry.level === undefined ? [] : [entry.level])))].sort((a, b) => a - b).map((level): FieldLevel => ({ level, slots: slotsOf(level) }));
  /** The latest of the actor's own actions that needs concentration names the spell */
  const concentrating = actor.concentrating
    ? ([...state.attacks, ...state.selfEffects].filter((record) => record.pid === actor.pid && spells.some((item) => item.concentration && item.name === record.name)).sort((a, b) => b.seq - a.seq)[0]?.name ?? null)
    : null;
  const words = field.concentration;
  const concentration = !actor.concentrating ? null : formatMessage(isDm ? (concentrating ? words.other : words.otherUnnamed) : concentrating ? words.own : words.unnamed, { name: actor.name, spell: concentrating ?? '' });

  const categories = FIELD_CATEGORIES.filter((entry) => (entry === 'spells' ? spells.length > 0 : entry === 'checks' ? checks.length > 0 : true));
  const shown = categories.includes(category) ? category : 'attacks';
  const foundChecks = findChecks(checks, query);
  const searching = query.trim() !== '';
  const happened = rolled.length + actsThisTurn.length;

  const chosenCost: ActionCost = acting ? (actingBy?.cost ?? 'action') : (feature?.cost ?? (option ? costOf(option) : 'action'));
  reacting.current = !grabbing && chosenCost === 'reaction';
  /** What a player outside the own turn may do with the chosen action instead of just taking it */
  const waiting =
    offTurn && !queue && !grabbing && chosenCost !== 'reaction'
      ? {
          ready: chosenCost !== 'bonus',
          onKeep:
            choice.from === 'custom'
              ? null
              : () => {
                  const name = choice.from === 'option' ? (chosenOption?.name ?? '') : (chosenLabel ?? '');
                  const note: NotedAction = { actor: actor.pid, choice, name, targets, mode, cast: cast ?? null, points };
                  onNote(note);
                  setStep('field');
                },
        }
      : null;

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

  const choosing = (
    <ActionField
      dictionary={dictionary}
      lang={lang}
      isDm={isDm}
      categories={categories}
      category={shown}
      onCategory={setCategory}
      query={query}
      onQuery={setQuery}
      entries={entries}
      turn={turn}
      levels={levels}
      concentration={concentration}
      notice={{ spells: blocked && spells.some((item) => item.entry.level > 0) && <Alert tone="warning">{t.castBlocked[blocked]}</Alert> }}
      foot={{
        attacks: (
          <Fold icon="plus" label={t.custom}>
            <div className="grid items-end gap-3 sm:grid-cols-3">
              <TextField label={t.customName} value={customName} onChange={setCustomName} maxLength={80} />
              <NumberStepper value={customHit} min={-10} max={30} onChange={setCustomHit} label={t.toHit} decreaseLabel={t.less} increaseLabel={t.more} format={signed} />
              <TextField label={t.damageFormula} value={customDamage} onChange={setCustomDamage} maxLength={40} placeholder={`1${dictionary.characters.rolls.dieSymbol}8+3`} hint={isDm ? undefined : t.damageHint} />
              <Button
                icon="crosshair"
                disabled={!customValid || !!queue}
                onClick={() => {
                  pick({ from: 'custom' });
                  setStep('target');
                }}
                className="sm:col-span-3 sm:justify-self-start"
              >
                {t.tabs.toTarget}
              </Button>
            </div>
          </Fold>
        ),
        actions: actor.characterId ? sheetParts?.(actor) : undefined,
      }}
      checks={
        checks.length > 0 && (!searching || foundChecks.length > 0) && (searching || shown === 'checks') ? (
          <FightChecks key={actor.pid} dictionary={dictionary} userId={userId} pid={actor.pid} name={actor.name} entries={foundChecks} conditions={rollConditions} busy={busy} veiled={veiled || (isDm && actor.hidden === true)} onSend={onSend} />
        ) : null
      }
      reading={
        derived ? (
          <FightReading
            dictionary={dictionary}
            lang={lang}
            category={shown}
            query={query}
            alone={foundChecks.length === 0 && !entries.some((entry) => textsMatch(query, entry.words))}
            derived={derived}
            weapons={weaponList}
            spells={spells}
            features={features}
            play={ownState}
            concentration={concentrating}
            onSpell={setLookup}
            weapon={weaponLookup}
            onWeaponClosed={closeWeapon}
          />
        ) : searching && foundChecks.length === 0 && !entries.some((entry) => textsMatch(query, entry.words)) ? (
          <p className="text-sm text-fg-secondary" role="status">{formatMessage(field.none, { query: query.trim() })}</p>
        ) : null
      }
    />
  );
  const aiming = (
    <div className="space-y-4">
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
        waiting={waiting}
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
  );
  const results = <ActionRolls dictionary={dictionary} actor={actor} actsThisTurn={actsThisTurn} rolled={rolled} say={say} busy={busy} onDamage={rollDamage} noteOf={masteryNote} />;
  const back = (
    <Button size="sm" icon="arrow-left" onClick={() => setStep('field')}>
      {field.back}
    </Button>
  );
  // A hit whose damage nobody rolled yet asks for it in every step, also after the page was opened anew
  const openDamage = rolled.filter((record) => record.kind === 'attack' && !!record.later && (record.outcome === 'hit' || record.outcome === 'half'));
  const damageDue = step !== 'rolls' && openDamage.length > 0 && <ActionRolls dictionary={dictionary} actor={actor} actsThisTurn={[]} rolled={openDamage} say={say} busy={busy} onDamage={rollDamage} noteOf={masteryNote} />;
  const happenedButton = step === 'field' && happened > 0 && (
    <Button fullWidth icon="scroll-text" onClick={() => setStep('rolls')}>
      {formatMessage(field.rolls, { count: happened })}
    </Button>
  );
  /** Beside the list stands what is aimed at; before anything is typed or outside the own turn, what the fight shows */
  const beside = step === 'rolls' ? results : step === 'target' || (!offTurn && choice.from !== 'custom') ? aiming : idle;

  /** Ends the turn; what is being aimed or a damage roll that waits comes first */
  const footer = foot && <div className="realm-turn-foot">{foot(isDm && step !== 'target' && openDamage.length === 0)}</div>;

  return (
    <div className="realm-action-panel" data-fight-step={step} data-damage-due={openDamage.length > 0 || undefined} role="group" aria-label={t.title}>
      {actors.length > 1 && !(isDm && actor.pid === state.turn) && <SelectField label={t.attacker} value={actorPid} options={actors.map((item) => ({ value: item.pid, label: item.name }))} onChange={setActorPid} className="max-w-sm" />}
      {shownEconomy !== actor.pid && shownEconomy !== 'own' && <FightEconomy dictionary={dictionary} state={state} item={actor} speed={actor.characterId ? pcSpeed.get(actor.characterId) : undefined} exhaustion={ownState?.state.exhaustion ?? 0} />}

      {last && (
        <div className="flex flex-wrap items-center justify-between gap-x-5">
          <p className="min-w-0 text-2xs text-fg-secondary">{formatMessage(t.takeBackHint, { action: lastName })}</p>
          <Button size="sm" icon="rotate-ccw" disabled={busy} onClick={() => void takeBack()}>
            {t.takeBack}
          </Button>
        </div>
      )}

      {noted?.actor === actor.pid && offTurn && (
        <div className="flex flex-wrap items-center gap-x-3 text-sm" role="status">
          <Icon name="hourglass" className="shrink-0 text-gold" />
          <span className="min-w-0 flex-1">
            {noted.targets.length > 0
              ? formatMessage(field.note.shownAt, { action: noted.name, targets: new Intl.ListFormat(lang).format(noted.targets.map(nameOf)) })
              : formatMessage(field.note.shown, { action: noted.name })}
          </span>
          <Button size="sm" onClick={() => onNote(null)}>
            {field.note.drop}
          </Button>
        </div>
      )}

      {split ? (
        <div className="realm-action-panel__columns">
          <div className="min-w-0">{choosing}</div>
          <div ref={place} tabIndex={-1} className="min-w-0 space-y-4 outline-none">
            {(step === 'rolls' || (step === 'target' && offTurn)) && back}
            {damageDue}
            {beside}
            {happenedButton}
            {footer}
          </div>
        </div>
      ) : (
        <>
          <div ref={place} tabIndex={-1} className="space-y-4 outline-none">
            {damageDue}
            {happenedButton}
            {step !== 'field' && back}
            {/* Stays there while a target is chosen, so the way back leads to the same place */}
            <div hidden={step !== 'field'}>{choosing}</div>
            {step === 'target' && aiming}
            {step === 'rolls' && results}
          </div>
          {/* Acting with somebody else is rare: the choice stands below while the turn's own combatant acts */}
          {isDm && actors.length > 1 && actor.pid === state.turn && <SelectField label={t.attacker} value={actorPid} options={actors.map((item) => ({ value: item.pid, label: item.name }))} onChange={setActorPid} className="max-w-sm" />}
          {footer}
        </>
      )}
      {lookup && derived && <FightSpellDetails spell={lookup} derived={derived} dictionary={dictionary} lang={lang} onClose={() => setLookup(null)} />}
    </div>
  );
}

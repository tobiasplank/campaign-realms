/**
 * A running encounter (phase P5d), for DM roles and players. The state is
 * derived from the events (src/lib/encounters/state.ts); every action
 * appends an event. DM roles run turns, roll the missing initiatives, set
 * values, reorder, describe monster health, reveal values and add or remove
 * participants. Players roll the initiative of their own characters and end
 * their own turn. Players never see monster values unless revealed.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import type { Locale } from '../../i18n';
import type { CampaignKeys } from '../../lib/campaign/keys';
import EncounterLobby from './EncounterLobby';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { appendEvents, encounterErrorText, endEncounter, pauseEncounter, type LoadedEncounter, type OutgoingEvent } from '../../lib/encounters/client';
import { applyHpChange, attackOutcome, healthOf, HEALTH_STATES, manualInitiative, outcomeAmount, rollD6, rollInitiative, saveOutcome, type AttackOption, type AttackOutcome, type CombatantImage, type EncounterResult, type HealthState, type HpChange } from '../../lib/encounters/events';
import { AttackPanel, ResultChips, type ReactionPreset } from './EncounterAttacks';
import FightLog, { logCount } from './FightLog';
import ReactionPrompt from './ReactionPrompt';
import ActionMenu from '../base/ActionMenu';
import InitiativeTrack from './InitiativeTrack';
import { dmReactionTriggers, reactionStart, reactionTriggers } from '../../lib/encounters/reactions';
import { playerView, unveilEvent } from '../../lib/encounters/conceal';
import ActionResult from './ActionResult';
import RerollOffers from './RerollOffers';
import TurnSheetParts from './TurnSheetParts';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { attacksPerAction } from '../../lib/play/attacks';
import { TurnNoteEditor, TurnNoteReminder } from './TurnNote';
import { formatMeasure } from '../../lib/ui/units';
import type { OwnPlay, PlayBlock } from './CharacterLink';
import { damageRoll, trayRollEvent, type SpellAction } from '../../lib/encounters/actions';
import type { FeatureAction } from '../../lib/encounters/features';
import type { Ability } from '../../lib/srd/schema';
import CombatantStatus from './CombatantStatus';
import CombatantAvatar from './CombatantAvatar';
import CombatantResources, { resourceName } from './CombatantResources';
import { rollD20 } from '../../lib/play/dice';
import ConcentrationBack from './ConcentrationBack';
import HpControl from './HpControl';
import PauseDialog from './PauseDialog';
import SincePause from './SincePause';
import { hasLeft, settledBeforePause } from '../../lib/encounters/pause';
import { bookedThrough } from '../../lib/encounters/pcSync';
import { UpNextSignalToggle, useUpNext } from './UpNext';
import PcChanges from './PcChanges';
import { stateOf } from '../../lib/encounters/openedFights';
import { decidedResult, lastPause, nextTurn, pursuitExhaustion, type AttackRecord, type Combatant, type EncounterState } from '../../lib/encounters/state';
import Alert from '../base/Alert';
import DetailDrawer from '../base/DetailDrawer';
import ProgressBar from '../base/ProgressBar';
import EncounterStage from './EncounterStage';
import { parseSheetAct, SHEET_ACT_MAX, sheetActTarget } from '../../lib/encounters/sheetAct';
import { sheetWeaponName } from '../../lib/encounters/npcCombat';
import { takeHandoff } from '../../lib/ui/handoff';
import RollLogButton from '../play/RollLogButton';
import GroupHp from './GroupHp';
import Checkbox from '../base/Checkbox';
import { PursuitPanel, PursuitStart } from './EncounterPursuit';
import type { ChaseValues, PursuitQuarry, PursuitSettings } from '../../lib/encounters/pursuit';
import '../../styles/play.css';
import '../../styles/fight.css';

interface EncounterRunProps {
  dictionary: TranslationDictionary;
  /** Page language, for lists in running text */
  lang: Locale;
  campaignId: string;
  userId: string;
  isDm: boolean;
  keys: CampaignKeys;
  /** The name a DM role gave the fight while it was paused (FB-5) */
  title?: string;
  loaded: LoadedEncounter & { encounter: NonNullable<LoadedEncounter['encounter']> };
  onChanged: () => void;
  /** DM roles: after ending, opens the distribution with the loot of the defeated opponents (phase L4) */
  onLoot?: (state: EncounterState, result?: EncounterResult) => Promise<void>;
  /** DM roles: Experience Points of the defeated opponents, sent with the end for the end screen (G7) */
  countXp?: (state: EncounterState) => Promise<number | null>;
  /** Initiative modifiers from the character sheets, by character id */
  initiativeMods: ReadonlyMap<string, number>;
  /** Attacks of player characters from their sheets, by character id (phase P6c) */
  pcAttacks: ReadonlyMap<string, AttackOption[]>;
  /** DM roles: armor class of player characters from their sheets */
  pcArmor: ReadonlyMap<string, number>;
  /** Walking Speed of player characters from their sheets, in feet (G2) */
  pcSpeed: ReadonlyMap<string, number>;
  /** Derived sheets of the reader's own characters: the Actions tab parts on their turn (G2) */
  pcSheets: ReadonlyMap<string, DerivedSheet>;
  /** Seconds players have to answer a reaction prompt, 0 for none (module options, G5) */
  reactionSeconds: number;
  /** DM roles may roll hidden (S3); players are told while it is on */
  hiddenRolls: boolean;
  /** DM roles switch hidden rolls during the fight (P8.3) */
  onHiddenRolls?: (on: boolean) => void;
  /** Save bonuses of player characters from their sheets (phase P6d, E5) */
  pcSaves: ReadonlyMap<string, Record<Ability, number>>;
  /** Spells of player characters from their sheets (phase E5) */
  pcSpells: ReadonlyMap<string, SpellAction[]>;
  /** Class features with a Bonus Action or Reaction, by character id (S2) */
  pcFeatures: ReadonlyMap<string, FeatureAction[]>;
  /** Pursuit values of the reader's own characters (phase E6) */
  pcChase: ReadonlyMap<string, ChaseValues>;
  /** Play states of the reader's own characters: spells spend their slots */
  ownPlay: ReadonlyMap<string, OwnPlay>;
  /** Own characters whose play state can't be written here, with the reason (S0, B4) */
  blockedPlay: ReadonlyMap<string, PlayBlock>;
  /** Card portraits of player characters (G1) */
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** DM roles: finds the picture of a monster or NPC again after it was hidden (G1) */
  pictureFor?: (item: Combatant) => Promise<CombatantImage | null>;
  /** DM roles: the panel that adds participants */
  addPanel?: ReactNode;
}

const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

/** Fallback when the sheet can't be read: the last modifier the player entered */
const MOD_KEY = (characterId: string) => `realm-initiative-mod:${characterId}`;

function storedMod(characterId: string): number {
  try {
    const value = Number(localStorage.getItem(MOD_KEY(characterId)));
    return Number.isInteger(value) && value >= -5 && value <= 15 ? value : 0;
  } catch {
    return 0;
  }
}

export default function EncounterRun({ dictionary, lang, campaignId, userId, isDm, keys, initiativeMods, pcAttacks, pcArmor, pcSpeed, pcSheets, reactionSeconds, hiddenRolls, onHiddenRolls, pcSaves, pcSpells, pcFeatures, pcChase, ownPlay, blockedPlay, portraits, pictureFor, title, loaded, onChanged, addPanel, onLoot, countXp }: EncounterRunProps) {
  const t = dictionary.encounters.run;
  const sides = dictionary.encounters.sides;
  const full = useMemo(() => stateOf(loaded), [loaded]);
  /** Players see hidden opponents only as unknown, or with their creature type (G7, phase 8) */
  const state = useMemo(() => (isDm ? full : playerView(full, (type) => (type ? t.unknownKinds[type] : t.unknownCreature))), [full, isDm, t]);
  /** Attacks per Attack action of the characters whose sheets the reader holds (Extra Attack, G4) */
  const attackCounts = useMemo(() => new Map([...pcSheets].map(([id, derived]) => [id, attacksPerAction(derived.sheet)])), [pcSheets]);
  const next = nextTurn(full);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [manual, setManual] = useState(10);
  const [mods, setMods] = useState<Record<string, number>>({});
  /** DM roles: initiative values, order, removal, revealed values and other corrections */
  const [corrections, setCorrections] = useState(false);
  /** The decided result the DM chose to fight on past */
  const [dismissed, setDismissed] = useState<EncounterResult | null>(null);
  /** DM roles: the pursuit start form, with who flees */
  const [pursuing, setPursuing] = useState<PursuitQuarry | null>(null);
  /** Players: what a reaction prompt chose for the panel (G5); outside their turn the panel shows their Reactions (S2) */
  const [reactionPreset, setReactionPreset] = useState<ReactionPreset | undefined>(undefined);
  /** Players: reaction prompts answered or dismissed, and when each one first showed */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  /** Combatant whose full controls are open in the drawer (S1) */
  const [detail, setDetail] = useState<string | null>(null);
  /** DM roles: combatants chosen for damage or healing at once (S1 quick input) */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  /** DM roles: the pause dialog is open */
  const [pausing, setPausing] = useState(false);
  const [reactionsSince] = useState(() => reactionStart(state, loaded.events, reactionSeconds, Date.now()));
  const promptSeen = useRef(new Map<string, number>());
  const [now, setNow] = useState(() => Date.now());

  const mine = (item: Combatant) => !!item.characterId && loaded.authority.owners.get(item.characterId) === userId;
  const current = state.turn ? state.combatants.find((item) => item.pid === state.turn) : undefined;
  const missing = state.combatants.filter((item) => item.initiative === null);
  /** The sheet's modifier wins over the one in the events (sheets change during play) */
  const sheetMod = (item: Combatant) => (item.characterId ? initiativeMods.get(item.characterId) : undefined);

  useEffect(() => {
    const initial: Record<string, number> = {};
    for (const item of state.combatants) if (item.characterId && mine(item)) initial[item.pid] = storedMod(item.characterId);
    setMods((previous) => ({ ...initial, ...previous }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stored modifiers are read when combatants join; later edits stay
  }, [state.combatants.length]);

  // A reaction ends with the turn it was taken in
  useEffect(() => {
    setReactionPreset(undefined);
  }, [state.turn]);

  // The character's sheet chose a weapon or spell for the fight (S2): the panel opens with it
  const sheetReady = state.combatants.filter((item) => item.kind === 'pc' && mine(item) && !!item.characterId && pcSheets.has(item.characterId) && pcSpells.has(item.characterId) && (ownPlay.has(item.characterId) || blockedPlay.has(item.characterId)));
  const sheetReadyKey = sheetReady.map((item) => item.pid).join(' ');
  useEffect(() => {
    for (const item of sheetReady) {
      const characterId = item.characterId!;
      const act = parseSheetAct(takeHandoff(sheetActTarget(characterId), SHEET_ACT_MAX));
      if (!act) continue;
      const key = `sheet:${act.kind}:${act.ref}:${Date.now()}`;
      if (act.kind === 'attack') {
        const derived = pcSheets.get(characterId)!;
        setReactionPreset({ key, actor: item.pid, attack: sheetWeaponName(act.ref, derived.content, lang, dictionary.characters.play.unarmedStrike) });
      } else if (act.kind === 'feature') {
        setReactionPreset({ key, actor: item.pid, feature: act.ref });
      } else {
        const spell = pcSpells.get(characterId)?.find((entry) => entry.entry.ref === act.ref);
        if (spell) setReactionPreset({ key, actor: item.pid, spell: spell.name });
      }
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the handoff is taken once, when the reader's characters and their sheets are there
  }, [sheetReadyKey]);

  // Reaction prompts (G5): attacks and saves against own characters since the reader came; DM roles for creatures with a stat block Reaction
  const triggers = reactionSeconds === 0 ? [] : isDm ? dmReactionTriggers(state, reactionsSince) : reactionTriggers(state, mine, reactionsSince);
  const triggerKeys = triggers.map((item) => item.key).join(' ');
  useEffect(() => {
    const at = Date.now();
    for (const key of triggerKeys.split(' ')) if (key && !promptSeen.current.has(key)) promptSeen.current.set(key, at);
    setNow(at);
  }, [triggerKeys]);
  const prompts = triggers.flatMap((item) => {
    const seen = promptSeen.current.get(item.key);
    const left = seen === undefined ? reactionSeconds : Math.ceil((seen + reactionSeconds * 1000 - now) / 1000);
    return answered.has(item.key) || left <= 0 ? [] : [{ trigger: item, left }];
  });
  const prompting = prompts.length > 0;
  useEffect(() => {
    if (!prompting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [prompting]);
  const answer = (key: string) => setAnswered((before) => new Set([...before, key]));
  /** Reaction spells of a character (casting time "Reaction") */
  const reactionSpells = (item: Combatant | undefined): string[] =>
    item?.characterId ? (pcSpells.get(item.characterId) ?? []).filter((spell) => spell.at(spell.entry.level).cost === 'reaction').map((spell) => spell.name) : [];

  /** Class features a character uses as its Reaction when attacked (Uncanny Dodge, Deflect Attacks) */
  const reactionFeatures = (item: Combatant | undefined): { key: string; name: string }[] =>
    item?.characterId ? (pcFeatures.get(item.characterId) ?? []).filter((feature) => feature.cost === 'reaction').map(({ key, name }) => ({ key, name })) : [];
  /** A DM-run creature's Reactions from its stat block (Parry), keyed by their name */
  const statBlockReactions = (item: Combatant | undefined): { key: string; name: string }[] =>
    item && !item.characterId ? item.attacks.filter((option) => option.cost === 'reaction').map(({ name }) => ({ key: name, name })) : [];

  /** Appends events; resolves to whether they were stored */
  const send = async (label: string, events: OutgoingEvent[]): Promise<boolean> => {
    setBusy(label);
    try {
      await appendEvents(campaignId, loaded.encounter.id, keys, events);
      onChanged();
      return true;
    } catch (err) {
      console.error('[encounters] Sending failed:', err);
      showToast(encounterErrorText(err, t.sendFailed), 'danger');
      onChanged();
      return false;
    } finally {
      setBusy(null);
    }
  };

  /** DM roles reveal a hidden opponent whenever they like (G7, phase 8) */
  const unveil = (pid: string): OutgoingEvent[] => {
    const event = isDm ? unveilEvent(full, pid) : null;
    return event ? [{ scope: 'all', event }] : [];
  };
  const advance = () => next && void send('turn', [{ scope: 'all', event: { t: 'turn', pid: next.pid, round: next.round } }]);
  const rollMissing = () =>
    missing.length > 0 &&
    void send('missing', [{ scope: 'all', event: { t: 'inits', rolls: missing.map((item) => ({ pid: item.pid, ...rollInitiative(sheetMod(item) ?? item.initMod, item.surprised) })) } }]);
  /** The initiative event of an own character, with the sheet's or the remembered modifier */
  const ownRoll = (item: Combatant): OutgoingEvent => {
    const fromSheet = sheetMod(item);
    const mod = fromSheet ?? mods[item.pid] ?? 0;
    if (fromSheet === undefined) try {
      if (item.characterId) localStorage.setItem(MOD_KEY(item.characterId), String(mod));
    } catch {
      // Private mode: the modifier is not remembered
    }
    return { scope: 'all', event: { t: 'init', pid: item.pid, ...rollInitiative(mod, item.surprised) } };
  };
  const rollOwn = (item: Combatant) => void send(`roll:${item.pid}`, [ownRoll(item)]);
  /** Lobby "Ready": rolls every own character still missing an initiative */
  const readyOwn = () => {
    const waiting = missing.filter(mine);
    if (waiting.length > 0) void send('ready', waiting.map(ownRoll));
  };
  const setValue = (item: Combatant) => {
    setEditing(null);
    void send(`set:${item.pid}`, [{ scope: 'all', event: { t: 'init', pid: item.pid, ...manualInitiative(manual) } }]);
  };
  /** Secret hit points change; the description players see and revealed values follow */
  const changeHp = (item: Combatant, change: HpChange, amount: number) => {
    const next = applyHpChange(item.hp, change, amount);
    if (!next) return;
    void send(`hp:${item.pid}`, [{ scope: 'gm', event: { t: 'hp', pid: item.pid, change, amount } }, ...followHp(item, next)]);
  };
  /** Follow-up events when a monster's hit points change: the description and revealed values */
  const followHp = (item: Combatant, hp: { hp: number; hpMax: number } | null): OutgoingEvent[] => {
    if (!hp || item.kind === 'pc') return [];
    const events: OutgoingEvent[] = [];
    const health = healthOf(hp.hp, hp.hpMax);
    if (health !== item.health) events.push({ scope: 'all', event: { t: 'health', pid: item.pid, state: health } });
    if (item.revealed) events.push({ scope: 'all', event: { t: 'reveal', pid: item.pid, ac: item.revealed.ac, hp: hp.hp, hpMax: hp.hpMax } });
    return events;
  };
  /** DM roles: sets or replaces the outcome of an attack */
  const resolve = (record: AttackRecord, outcome: AttackOutcome, extra: OutgoingEvent[] = []) => {
    const amount = outcomeAmount(outcome, record.damage);
    const target = state.combatants.find((item) => item.pid === record.target);
    // Healing counts the other way round
    const delta = (amount - record.applied) * (record.heals ? -1 : 1);
    const nextHp = target?.hp && delta !== 0 ? applyHpChange(target.hp, delta > 0 ? 'damage' : 'heal', Math.abs(delta)) : null;
    return send(`resolve:${record.seq}:${record.target}`, [
      {
        scope: 'all',
        event: { t: 'resolve', attack: record.seq, ...(record.kind !== 'attack' ? { target: record.target } : {}), outcome, amount, ...(record.outcome !== 'pending' ? { override: true as const } : {}) },
      },
      ...(target && nextHp ? followHp(target, nextHp) : []),
      ...extra,
    ]);
  };
  /** Rolls a target's saving throw against a save action */
  const saveMod = (item: Combatant, ability: Ability) => (item.characterId ? (pcSaves.get(item.characterId)?.[ability] ?? 0) : (item.saves[ability] ?? (ability === 'con' ? item.conSave : null) ?? 0));
  const saveEvent = (record: AttackRecord): OutgoingEvent => {
    const item = state.combatants.find((other) => other.pid === record.target)!;
    const mod = saveMod(item, record.save!.ability);
    const roll = rollD20(mod);
    return { scope: 'all', event: { t: 'save', act: record.seq, pid: record.target, mode: 'normal', dice: roll.rolls, mod } };
  };
  const owedSaves = state.attacks.filter((record) => record.kind === 'save' && record.outcome === 'pending' && record.save?.total === null && state.combatants.some((item) => item.pid === record.target));
  const owedMonsterSaves = owedSaves.filter((record) => state.combatants.find((item) => item.pid === record.target)?.kind !== 'pc');
  // DM roles resolve attacks against a known armor class right away
  const resolving = useRef(new Set<string>());
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const key = (record: AttackRecord) => `${record.seq}:${record.target}`;
    // Rolled saves settle right away: a failure takes it all and gives the condition
    const saved = state.attacks.find((item) => item.kind === 'save' && item.outcome === 'pending' && item.save?.total !== null && !resolving.current.has(key(item)));
    if (saved?.save && saved.save.total !== null) {
      resolving.current.add(key(saved));
      const outcome = saveOutcome(saved.save.total, saved.save.dc, saved.save.half, saved.damage);
      const target = state.combatants.find((item) => item.pid === saved.target);
      const condition = outcome === 'hit' && saved.condition && target && !target.conditions.includes(saved.condition) ? saved.condition : null;
      void resolve(saved, outcome, condition ? [{ scope: 'all', event: { t: 'cond', pid: saved.target, condition, on: true } }] : []);
      return;
    }
    const record = state.attacks.find((item) => item.kind === 'attack' && item.outcome === 'pending' && !resolving.current.has(key(item)));
    if (!record) return;
    const target = state.combatants.find((item) => item.pid === record.target);
    const ac = target ? (target.characterId ? pcArmor.get(target.characterId) : target.stats?.ac) : undefined;
    if (ac === undefined || ac === null) return;
    resolving.current.add(key(record));
    const roll = { mode: 'normal' as const, dice: [record.natural], mod: record.total - record.natural };
    void resolve(record, attackOutcome(roll, ac));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when attacks change; the resolving set stops repeats
  }, [isDm, busy, state.attacks, pcArmor]);

  // DM roles bring the players' health description in line after damage or
  // healing that took effect at once (effects of DM roles and players, G3;
  // damage a player rolled after the hit, G4; an action its player took back, S1)
  const synced = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const key = (record: AttackRecord) => `${record.seq}:${record.target}${record.withdrawn ? ':back' : ''}`;
    const effects = state.attacks.filter((record) => record.withdrawn || ((record.kind === 'effect' || record.rolledLater) && (record.outcome === 'hit' || record.outcome === 'half') && record.applied > 0));
    if (synced.current === null) {
      synced.current = new Set(effects.map(key));
      return;
    }
    const record = effects.find((item) => !synced.current!.has(key(item)));
    if (!record) return;
    synced.current.add(key(record));
    const target = state.combatants.find((item) => item.pid === record.target);
    const events = target?.hp ? followHp(target, target.hp) : [];
    if (events.length > 0) void send(`health:${record.target}`, events);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when attacks change; the synced set stops repeats
  }, [isDm, busy, state.attacks]);

  /** Constitution save to keep concentration */
  const concentrationSave = (item: Combatant, dc: number) => {
    const mod = item.characterId ? (pcSaves.get(item.characterId)?.con ?? 0) : (item.conSave ?? 0);
    const roll = rollD20(mod);
    return send(`conc:${item.pid}`, [{ scope: 'all', event: { t: 'concsave', pid: item.pid, dc, mode: 'normal', dice: roll.rolls, mod } }]);
  };
  // DM roles roll Recharge abilities due at the start of a creature's turn right away
  const recharging = useRef(new Set<string>());
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const item = state.combatants.find((other) => other.resources.some((resource) => resource.due));
    if (!item) return;
    const key = `${item.pid}:${loaded.events.length}`;
    if (recharging.current.has(key)) return;
    recharging.current.add(key);
    const due = item.resources.filter((resource) => resource.due);
    const rolls = due.map((resource) => ({ resource, die: rollD6() }));
    void send(`recharge:${item.pid}`, rolls.map(({ resource, die }) => ({ scope: 'gm' as const, event: { t: 'recharge' as const, pid: item.pid, key: resource.key, die } }))).then((stored) => {
      if (!stored) return;
      for (const { resource, die } of rolls) {
        const success = die >= (resource.min ?? 6);
        showToast(formatMessage(success ? dictionary.encounters.resources.recharged : dictionary.encounters.resources.notRecharged, { name: resourceName(resource, dictionary), roll: die }), success ? 'success' : 'info');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when combatants change; the guard set stops repeats
  }, [isDm, busy, state.combatants]);

  // DM roles roll owed saves of monsters with known values right away
  const saving = useRef(new Set<string>());
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const item = state.combatants.find((other) => other.kind !== 'pc' && other.conSave !== null && other.concChecks.length > 0);
    if (!item) return;
    const key = `${item.pid}:${loaded.events.length}`;
    if (saving.current.has(key)) return;
    saving.current.add(key);
    void concentrationSave(item, item.concChecks[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when combatants change; the saving set stops repeats
  }, [isDm, busy, state.combatants]);

  /** Player characters: the owner's browser books the change into the sheet (P6b) */
  /** Damage or healing for every chosen combatant in one go; combatants without tracked values are left out */
  const changeGroupHp = (group: 'damage' | 'heal' | 'set', value: number) => {
    const events = state.combatants
      .filter((item) => picked?.has(item.pid))
      .flatMap((item): OutgoingEvent[] => {
        // Setting: the DM's final word for player characters (S4), the difference for creatures
        if (item.kind === 'pc') return [{ scope: 'all', event: group === 'set' ? { t: 'pcset', pid: item.pid, hp: value } : { t: 'pchp', pid: item.pid, change: group, amount: value } }];
        if (!item.hp) return [];
        const target = Math.min(value, item.hp.hpMax);
        const change = group === 'set' ? (target < item.hp.hp ? 'damage' : 'heal') : group;
        const amount = group === 'set' ? Math.abs(item.hp.hp - target) : value;
        if (amount === 0) return [];
        const next = applyHpChange(item.hp, change, amount);
        return next ? [{ scope: 'gm', event: { t: 'hp', pid: item.pid, change, amount } }, ...followHp(item, next)] : [];
      });
    if (events.length > 0) void send('hp:group', events);
  };
  const changePcHp = (item: Combatant, change: HpChange, amount: number) => {
    if (change === 'max') return;
    void send(`hp:${item.pid}`, [{ scope: 'all', event: { t: 'pchp', pid: item.pid, change, amount } }]);
  };
  const move = (item: Combatant, by: -1 | 1) => {
    const ranked = state.combatants.filter((other) => other.initiative !== null).map((other) => other.pid);
    const index = ranked.indexOf(item.pid);
    const target = index + by;
    if (index === -1 || target < 0 || target >= ranked.length) return;
    [ranked[index], ranked[target]] = [ranked[target], ranked[index]];
    void send(`move:${item.pid}`, [{ scope: 'all', event: { t: 'order', pids: ranked } }]);
  };
  const end = async (withLoot = false, result?: EncounterResult) => {
    setBusy(withLoot ? 'loot' : 'end');
    try {
      // The end screen shows the XP; without it the screen says they follow with the distribution
      const xp = countXp
        ? await countXp(state).catch((err: unknown) => {
            console.error('[encounters] Counting the XP failed:', err);
            return null;
          })
        : null;
      await appendEvents(campaignId, loaded.encounter.id, keys, [{ scope: 'all', event: { t: 'end', ...(result ? { result } : {}), ...(xp !== null ? { xp } : {}) } }]);
      await endEncounter(campaignId, loaded.encounter.id);
      showToast(t.ended);
      if (withLoot && onLoot) {
        await onLoot(state, result);
        return;
      }
      onChanged();
    } catch (err) {
      console.error('[encounters] Ending failed:', err);
      showToast(t.sendFailed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  /** Freezes the fight for everyone until a DM role resumes it (phase 4) */
  const pause = async () => {
    setBusy('pause');
    try {
      await pauseEncounter(campaignId, loaded.encounter.id);
      showToast(dictionary.encounters.pause.done);
      setPausing(false);
    } catch (err) {
      console.error('[encounters] Pausing failed:', err);
      showToast(encounterErrorText(err, dictionary.encounters.pause.failed), 'danger');
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  /** Before the first turn the encounter is in its lobby (phase E3) */
  const lobby = !state.ended && state.turn === null && !state.pursuit;
  /** While a pursuit runs the fight pauses (phase E6) */
  const chasing = !state.ended && !!state.pursuit;
  /**
   * Exhaustion a combatant rolls with in a pursuit: own characters from the
   * play state plus failed strain saves not booked yet; monsters and NPCs
   * from their level before plus the pursuit's
   */
  const exhaustionOf = (item: Combatant): number => {
    const play = item.characterId ? ownPlay.get(item.characterId) : undefined;
    if (item.kind !== 'pc' || !play) return item.kind === 'pc' ? (state.pursuit?.exhaustion[item.pid] ?? 0) : pursuitExhaustion(state, item);
    const booked = Math.max(bookedThrough(play.state, loaded.encounter.id), item.reported);
    const pending = state.pcEffects.filter((effect) => effect.pid === item.pid && effect.change === 'exhaustion' && effect.rev > booked).length;
    return (play.state.exhaustion ?? 0) + pending;
  };
  const startPursuit = (settings: PursuitSettings) =>
    void send('chase', [{ scope: 'all', event: { t: 'chase', quarry: settings.quarry, lead: settings.lead, strainFrom: settings.strainFrom } }]).then((stored) => stored && setPursuing(null));
  const healthOptions = HEALTH_STATES.map((value) => ({ value, label: t.health[value] }));
  const ranked = state.combatants.filter((item) => item.initiative !== null);
  const decided = isDm ? decidedResult(state) : null;
  const showDecided = decided !== null && decided !== dismissed && !state.pursuit;
  /** Corrections show when DM roles open them (in the lobby too: ties, values, the order list) */
  const correcting = isDm && corrections;
  /** The running fight is a stage: combatants and the log beside the turn (S1); the lobby and pursuits keep one column */
  const stage = !lobby && !chasing;
  const ownInFight = state.combatants.filter((item) => item.kind === 'pc' && mine(item));
  // The log beside the turn (and under a pursuit); "Mine" are DM-run creatures for DM roles
  const fightLog = (
    <FightLog dictionary={dictionary} lang={lang} state={state} isDm={isDm} busy={busy !== null} portraits={portraits} mine={(item) => (isDm ? !item.characterId : mine(item))} onResolve={(record, outcome) => void resolve(record, outcome)} />
  );

  /** Results of this turn against a combatant */
  const results = (item: Combatant) => state.attacks.filter((record) => record.target === item.pid && record.seq > state.turnSeq);
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? dictionary.cockpitChat.encounter.someone;
  /** Players: one of their characters is on turn (G2) */
  const myTurn = !isDm && !!current && mine(current) && !chasing && !lobby;
  // "You're next" from the full order: an opponent hidden from players still takes its turn (S7)
  const upNextText = useUpNext(full, (item) => !isDm && mine(item), dictionary);
  const fightsHere = !isDm && state.combatants.some(mine);
  /** Phones: "End turn" waits at the bottom of the screen instead of the header (G8) */
  const turnBar = !lobby && !chasing && !state.ended && !!state.turn && !!next && (isDm || myTurn);
  /** Players outside their turn: their own characters at a glance (G8) */
  const conditionNames = dictionary.vocabulary.conditions;
  const andList = new Intl.ListFormat(lang, { type: 'conjunction' });
  const ownCard = (item: Combatant) => {
    const armor = item.characterId ? pcArmor.get(item.characterId) : undefined;
    const values = [
      item.pc ? `${formatMessage(t.hpValue, { hp: item.pc.hp, hpMax: item.pc.hpMax })}${item.pc.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: item.pc.temp })}` : ''}` : null,
      armor === undefined ? null : formatMessage(t.acValue, { ac: armor }),
      item.pc?.dead ? t.dead : item.pc?.dying ? t.dying : null,
      item.gaveUp ? t.gaveUp : null,
    ].filter((value): value is string => value !== null);
    return (
      <li key={item.pid} className="flex items-start gap-3 rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2">
        <CombatantAvatar combatant={item} portraits={portraits} size="md" sheetOf={item.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">{item.name}</p>
          <p className="text-xs text-fg-secondary">{values.join(' · ')}</p>
          {(item.conditions.length > 0 || item.concentrating || item.dodging) && (
            <p className="text-xs text-warning">
              {andList.format([...item.conditions.map((condition) => conditionNames[condition]), ...(item.concentrating ? [dictionary.encounters.run.track.concentrating] : []), ...(item.dodging ? [dictionary.encounters.run.track.dodging] : [])])}
            </p>
          )}
          {item.characterId && ownPlay.has(item.characterId) && !item.pc?.dead && <TurnNoteEditor dictionary={dictionary} play={ownPlay.get(item.characterId)!} />}
        </div>
      </li>
    );
  };
  /** What the acting combatant did this turn, for everyone to follow */
  const rollDamage = (record: AttackRecord) => {
    const event = damageRoll(record);
    if (event) void send('damage', [{ scope: 'all', event }]);
  };
  const turnLines = current ? state.attacks.filter((record) => record.pid === current.pid && record.seq > state.turnSeq) : [];
  const abilities = dictionary.rules.abilities;
  const savesHere = owedSaves.filter((record) => {
    const target = state.combatants.find((item) => item.pid === record.target);
    return target?.kind === 'pc' && (isDm || mine(target));
  });

  /** DM roles hide a picture from the players or show it again (G1) */
  const togglePicture = async (item: Combatant) => {
    if (item.image) {
      await send(`look:${item.pid}`, [{ scope: 'all', event: { t: 'look', pid: item.pid, image: null } }]);
      return;
    }
    const image = pictureFor ? await pictureFor(item) : null;
    if (!image) {
      showToast(t.noPicture);
      return;
    }
    await send(`look:${item.pid}`, [{ scope: 'all', event: { t: 'look', pid: item.pid, image } }]);
  };

  /** Players on their turn: the sheet's key values as tiles (G2) */
  const turnStats = (item: Combatant, characterId: string) => {
    const sheet = dictionary.statBlock;
    const armor = pcArmor.get(characterId);
    const speed = pcSpeed.get(characterId);
    const tiles: [string, string, string | null][] = [
      [sheet.hitPoints, item.pc ? `${item.pc.hp}/${item.pc.hpMax}` : '–', item.pc && item.pc.temp > 0 ? formatMessage(t.hpTemp, { temp: item.pc.temp }) : null],
      [sheet.armorClass, armor === undefined ? '–' : String(armor), null],
      [sheet.speed, speed === undefined ? '–' : formatMeasure(speed, 'foot'), null],
      [sheet.initiative, item.initiative === null ? '–' : String(item.initiative), null],
    ];
    return (
      <dl className="grid basis-full grid-cols-2 gap-2 sm:grid-cols-4" aria-label={formatMessage(t.turnStats, { name: item.name })}>
        {tiles.map(([label, value, extra]) => (
          <div key={label} className="realm-stat-tile realm-stat-tile--fit">
            <dt className="block truncate text-2xs text-fg-muted">{label}</dt>
            <dd className="block whitespace-nowrap font-mono text-xl font-bold leading-tight text-fg sm:text-2xl">{value}</dd>
            {extra && <dd className="text-2xs text-accent">{extra}</dd>}
          </div>
        ))}
      </dl>
    );
  };

  /** `featured`: the "Now acting" card, with a larger picture; `stats`: the player's values on its turn, shown before conditions (G8) */
  const row = (item: Combatant, compact: boolean, featured = false, stats: ReactNode = null) => {
    const active = item.pid === state.turn;
    const own = mine(item);
    const rankIndex = ranked.findIndex((other) => other.pid === item.pid);
    const isMonster = item.kind !== 'pc';
    return (
      <>
        <span className="w-10 shrink-0 text-center font-mono text-lg font-bold text-gold" title={item.dice.length > 0 ? formatMessage(t.diceTitle, { dice: item.dice.join(', '), mod: item.initMod }) : undefined}>
          {item.initiative ?? '–'}
        </span>
        <CombatantAvatar combatant={item} portraits={portraits} size={featured ? 'lg' : 'md'} sheetOf={item.name} />
        <div className="min-w-32 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
            {active && <Icon name="chevron-right" className="text-accent" />}
            {item.name}
            {item.surprised && item.initiative === null && <Tag variant="warning">{t.surprised}</Tag>}
            {isDm && item.hidden && (
              <Tag variant="neutral">
                <Icon name="eye-off" />
                {t.hiddenFromPlayers}
              </Tag>
            )}
            {item.gaveUp && <Tag variant="warning">{t.gaveUp}</Tag>}
            {compact && active && <span className="text-2xs font-normal text-accent">{t.actingNow}</span>}
            {compact && !active && next?.pid === item.pid && state.turn !== null && <span className="text-2xs font-normal text-fg-muted">{t.upNext}</span>}
          </p>
          <p className="text-2xs text-fg-muted">
            {sides[item.side]}
            {isMonster && !isDm && ` · ${t.health[item.health]}`}
            {!isMonster && !isDm && item.pc && ` · ${formatMessage(t.hpValue, { hp: item.pc.hp, hpMax: item.pc.hpMax })}${item.pc.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: item.pc.temp })}` : ''}${item.pc.dead ? ` · ${t.dead}` : item.pc.dying ? ` · ${t.dying}` : ''}`}
            {item.revealed && ` · ${formatMessage(t.values, { ac: item.revealed.ac, hp: item.revealed.hp, hpMax: item.revealed.hpMax })}`}
            {isDm && item.stats?.ac != null && !item.revealed && ` · ${formatMessage(t.secretAc, { ac: item.stats.ac })}`}
            {isDm && isMonster && item.hp && ` · ${formatMessage(t.hpValue, { hp: item.hp.hp, hpMax: item.hp.hpMax })}`}
          </p>
        </div>
        {stats}

        {results(item).length > 0 && (
          <div className="basis-full sm:pl-13">
            <ResultChips dictionary={dictionary} settled={(record) => settledBeforePause(state, record)} records={results(item)} isDm={isDm} busy={busy !== null} name={nameOf} onResolve={(record, outcome) => void resolve(record, outcome)} />
          </div>
        )}

        {/* Players roll their own initiative */}
        {!compact && !isDm && own && item.initiative === null && (
          <div className="flex flex-wrap items-center gap-2">
            {sheetMod(item) !== undefined ? (
              <span className="text-xs text-fg-secondary">{formatMessage(t.fromSheet, { mod: signed(sheetMod(item) ?? 0) })}</span>
            ) : (
              <NumberStepper
                value={mods[item.pid] ?? 0}
                min={-5}
                max={15}
                onChange={(value) => setMods((previous) => ({ ...previous, [item.pid]: value }))}
                label={t.modifier}
                decreaseLabel={t.modLess}
                increaseLabel={t.modMore}
                format={signed}
              />
            )}
            <Button size="sm" variant="primary" icon="dices" busy={busy === `roll:${item.pid}`} disabled={busy !== null} onClick={() => rollOwn(item)}>
              {item.surprised ? t.rollDisadvantage : t.rollInitiative}
            </Button>
          </div>
        )}

        {!compact && isDm && (
          <div className="flex flex-wrap items-center gap-1.5">
            {isMonster && (
              <SelectField<HealthState>
                label={t.healthLabel}
                value={item.health}
                options={healthOptions}
                onChange={(value) => void send(`health:${item.pid}`, [{ scope: 'all', event: { t: 'health', pid: item.pid, state: value } }])}
                className="w-44"
              />
            )}
            {correcting && isMonster && item.stats?.ac != null && item.hp && (
              <Button
                size="sm"
                variant="ghost"
                icon={item.revealed ? 'eye-off' : 'eye'}
                disabled={busy !== null}
                onClick={() =>
                  void send(`reveal:${item.pid}`, [
                    item.revealed
                      ? { scope: 'all', event: { t: 'hide', pid: item.pid } }
                      : { scope: 'all', event: { t: 'reveal', pid: item.pid, ac: item.stats!.ac!, hp: item.hp!.hp, hpMax: item.hp!.hpMax } },
                  ])
                }
              >
                {item.revealed ? t.hideValues : t.revealValues}
              </Button>
            )}
            {item.hidden && (
              <Button size="sm" variant="secondary" icon="eye" busy={busy === `unveil:${item.pid}`} disabled={busy !== null} onClick={() => void send(`unveil:${item.pid}`, unveil(item.pid))}>
                {t.unveilNow}
              </Button>
            )}
            {/* A hidden opponent's picture would reach players before its name; it shows with the unveil */}
            {correcting && isMonster && !item.hidden && (item.image || pictureFor) && (
              <Button size="sm" variant="ghost" icon={item.image ? 'image-off' : 'image'} busy={busy === `look:${item.pid}`} disabled={busy !== null} onClick={() => void togglePicture(item)}>
                {item.image ? t.hidePicture : t.showPicture}
              </Button>
            )}
            {correcting &&
              (editing === item.pid ? (
                <>
                  <NumberStepper value={manual} min={-5} max={40} onChange={setManual} label={t.setInitiative} decreaseLabel={t.modLess} increaseLabel={t.modMore} />
                  <Button size="sm" variant="primary" onClick={() => setValue(item)}>
                    {t.set}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  icon="pencil"
                  aria-label={formatMessage(t.setFor, { name: item.name })}
                  onClick={() => {
                    setManual(item.initiative ?? 10);
                    setEditing(item.pid);
                  }}
                >
                  {t.set}
                </Button>
              ))}
            {correcting && (
              <>
                <Button size="sm" variant="ghost" icon="chevron-up" aria-label={formatMessage(t.moveUp, { name: item.name })} disabled={rankIndex <= 0 || busy !== null} onClick={() => move(item, -1)} />
                <Button size="sm" variant="ghost" icon="chevron-down" aria-label={formatMessage(t.moveDown, { name: item.name })} disabled={rankIndex === -1 || rankIndex >= ranked.length - 1 || busy !== null} onClick={() => move(item, 1)} />
                <ConfirmButton size="sm" variant="ghost" icon="close" confirmLabel={t.confirmRemove} ariaLabel={formatMessage(t.removeNamed, { name: item.name })} onConfirm={async () => { await send(`leave:${item.pid}`, [{ scope: 'all', event: { t: 'leave', pid: item.pid } }]); }}>
                  {t.remove}
                </ConfirmButton>
              </>
            )}
          </div>
        )}

        {!compact && (
          <div className="basis-full sm:pl-13 empty:hidden">
            <CombatantStatus
              item={item}
              dictionary={dictionary}
              editable={isDm || own}
              rolls={isDm || own}
              busy={busy !== null}
              concentrationToggle={correcting || (!isDm && own)}
              onCondition={(condition, on) => void send(`cond:${item.pid}`, [{ scope: 'all', event: { t: 'cond', pid: item.pid, condition, on } }])}
              onConcentration={(on) => void send(`conc:${item.pid}`, [{ scope: 'all', event: { t: 'conc', pid: item.pid, on } }])}
              onConcentrationSave={(dc) => void concentrationSave(item, dc)}
              onDeathSave={() => void send(`death:${item.pid}`, [{ scope: 'all', event: { t: 'deathsave', pid: item.pid, die: rollD20(0).natural } }])}
            />
          </div>
        )}

        {!compact && isDm && (
          <div className="basis-full sm:pl-13">
            {isMonster ? (
              <div className="flex flex-col gap-2">
                <HpControl name={item.name} hp={item.hp} busy={busy !== null} dictionary={dictionary} full={correcting} onChange={(change, amount) => changeHp(item, change, amount)} />
                <CombatantResources item={item} dictionary={dictionary} busy={busy !== null} onUse={(key, delta) => void send(`use:${item.pid}`, [{ scope: 'gm', event: { t: 'use', pid: item.pid, key, delta } }])} />
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <HpControl
                  name={item.name}
                  hp={item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax, temp: item.pc.temp } : null}
                  pc={{ pending: item.pendingHp, awaiting: item.awaiting, dying: item.pc?.dying ?? false, dead: item.pc?.dead ?? false }}
                  busy={busy !== null}
                  dictionary={dictionary}
                  full={correcting}
                  onChange={(change, amount) => changePcHp(item, change, amount)}
                  onRevive={(hp, lower) => void send(`hp:${item.pid}`, [{ scope: 'all', event: { t: 'pchp', pid: item.pid, change: 'revive', amount: hp, ...(lower ? { lower: true as const } : {}) } }])}
                  onSet={(hp) => void send(`hp:${item.pid}`, [{ scope: 'all', event: { t: 'pcset', pid: item.pid, hp } }])}
                />
                {(correcting || item.pc?.dying || item.pc?.dead) && (
                  <PcChanges pid={item.pid} effects={state.pcEffects} after={lastPause(state)} busy={busy !== null} dictionary={dictionary} onTakeBack={(event) => void send(`undo:${item.pid}`, [{ scope: 'all', event: { t: 'pcundo', event } }])} />
                )}
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  /** Combatants beside the turn as short rows; a row opens its full controls in the drawer (S1) */
  const togglePick = (pid: string, on: boolean) =>
    setPicked((previous) => {
      const next = new Set(previous ?? []);
      if (on) next.add(pid);
      else next.delete(pid);
      return next;
    });
  const sideRows = (
    <div className="space-y-2">
    {isDm && (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="ghost" icon="list-checks" aria-pressed={picked !== null} onClick={() => setPicked((previous) => (previous ? null : new Set()))}>
          {dictionary.encounters.stage.pickSeveral}
        </Button>
      </div>
    )}
    {isDm && picked && <GroupHp count={picked.size} busy={busy !== null} dictionary={dictionary} onApply={changeGroupHp} />}
    <ol className="space-y-1.5" aria-label={t.order}>
      {state.combatants.map((item) => {
        const active = item.pid === state.turn;
        const hp = item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax } : isDm && item.hp ? item.hp : null;
        const health = item.pc ? (item.pc.dead ? t.dead : item.pc.dying ? t.dying : null) : isDm ? null : t.health[item.health];
        const marks = [...item.conditions.map((condition) => conditionNames[condition]), ...(item.concentrating ? [dictionary.encounters.run.track.concentrating] : []), ...(item.dodging ? [dictionary.encounters.run.track.dodging] : [])];
        return (
          <li key={item.pid} id={`combatant-${item.pid}`} className={`flex flex-wrap items-center rounded-lg border ${active ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface'}`}>
            {picked && <Checkbox className="pl-2" checked={picked.has(item.pid)} onChange={(on) => togglePick(item.pid, on)} label={formatMessage(dictionary.encounters.stage.pick, { name: item.name })} hideLabel />}
            <button type="button" className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left" aria-current={active ? 'true' : undefined} aria-haspopup="dialog" onClick={() => setDetail(item.pid)}>
              <span className="w-7 shrink-0 text-center font-mono text-sm font-bold text-gold">{item.initiative ?? '–'}</span>
              <CombatantAvatar combatant={item} portraits={portraits} size="sm" />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="flex items-center gap-1 text-sm font-semibold text-fg">
                  {active && <Icon name="chevron-right" className="text-accent" />}
                  <span className="truncate">{item.name}</span>
                  {isDm && item.hidden && <Icon name="eye-off" label={t.hiddenFromPlayers} className="text-fg-muted" />}
                </span>
                {hp && <ProgressBar value={hp.hp} max={hp.hpMax} label={formatMessage(t.hpValue, { hp: hp.hp, hpMax: hp.hpMax })} aside={`${hp.hp}/${hp.hpMax}`} />}
                {(item.awaiting || hasLeft(item, loaded.authority)) && (
                  <span className="flex items-center gap-1 text-2xs text-fg-muted">
                    <Icon name={hasLeft(item, loaded.authority) ? 'log-out' : 'hourglass'} />
                    {hasLeft(item, loaded.authority) ? dictionary.encounters.pause.leftMark : dictionary.encounters.pause.awaiting}
                  </span>
                )}
                {(health || marks.length > 0 || item.gaveUp) && (
                  <span className="block truncate text-2xs text-warning">{[health, item.gaveUp ? t.gaveUp : null, marks.length > 0 ? andList.format(marks) : null].filter(Boolean).join(' · ')}</span>
                )}
              </span>
            </button>
            {isDm && results(item).length > 0 && (
              <div className="basis-full px-2 pb-2">
                <ResultChips dictionary={dictionary} settled={(record) => settledBeforePause(state, record)} records={results(item)} isDm={isDm} busy={busy !== null} name={nameOf} onResolve={(record, outcome) => void resolve(record, outcome)} />
              </div>
            )}
          </li>
        );
      })}
    </ol>
    </div>
  );
  const detailItem = detail ? state.combatants.find((item) => item.pid === detail) : undefined;

  const card = (
    <section className="space-y-4 rounded-xl border border-line-accent realm-surface p-3 sm:p-5" aria-labelledby="running-encounter">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id="running-encounter" className="flex items-center gap-2 font-serif text-xl font-semibold text-heading">
            <Icon name="swords" className="text-accent" />
            {title || state.title || t.untitled}
          </h2>
          <p className="text-sm text-fg-secondary">
            {chasing ? dictionary.encounters.pursuit.title : state.round > 0 ? formatMessage(t.round, { round: state.round }) : t.notStarted}
            {current && !chasing && ` · ${formatMessage(t.turnOf, { name: current.name })}`}
          </p>
          {loaded.unreadable > 0 && <p className="text-2xs text-warning">{formatMessage(t.unreadable, { count: loaded.unreadable })}</p>}
          {isDm && onHiddenRolls && !state.ended && <Toggle size="sm" checked={hiddenRolls} onChange={onHiddenRolls} label={t.hiddenRolls} description={t.hiddenRollsHint} className="max-w-md" />}
          {hiddenRolls && !isDm && (
            <p className="flex items-center gap-1 text-2xs text-fg-muted">
              <Icon name="eye-off" />
              {t.hiddenRollsOn}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {fightsHere && <UpNextSignalToggle dictionary={dictionary} />}
            <p className="text-sm font-semibold text-accent" aria-live="polite">
              {upNextText}
            </p>
          </div>
        </div>
        {isDm ? (
          <div className="flex flex-wrap gap-2">
            {!chasing && !lobby && (
              <Button variant="primary" icon="chevron-right" busy={busy === 'turn'} disabled={!next || busy !== null} onClick={advance} className={turnBar ? 'realm-turn-bar-twin' : undefined}>
                {state.turn ? t.endTurn : t.startFight}
              </Button>
            )}
            {correcting && !lobby && !chasing && (
              <Button variant="ghost" icon="footprints" aria-pressed={pursuing !== null} onClick={() => setPursuing((open) => (open ? null : 'players'))}>
                {dictionary.encounters.pursuit.startButton}
              </Button>
            )}
            <Button variant="ghost" icon="wrench" aria-pressed={corrections} onClick={() => setCorrections((open) => !open)}>
              {corrections ? t.correctionsDone : t.corrections}
            </Button>
            <Button variant="ghost" icon="plus" onClick={() => setAdding((open) => !open)}>
              {t.addParticipants}
            </Button>
            <Button variant="secondary" icon="circle-pause" disabled={busy !== null} onClick={() => setPausing(true)}>
              {dictionary.encounters.pause.action}
            </Button>
            {onLoot && (
              <ConfirmButton variant="secondary" icon="package" confirmLabel={t.confirmEndLoot} busy={busy === 'loot'} onConfirm={() => end(true, decided ?? undefined)}>
                {t.endLoot}
              </ConfirmButton>
            )}
            <ConfirmButton variant="danger" icon="flag" confirmLabel={t.confirmEnd} busy={busy === 'end'} onConfirm={() => end(false, decided ?? undefined)}>
              {t.end}
            </ConfirmButton>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {current && mine(current) && next && !chasing && (
              <Button variant="primary" icon="chevron-right" busy={busy === 'turn'} disabled={busy !== null} onClick={advance} className={turnBar ? 'realm-turn-bar-twin' : undefined}>
                {t.endMyTurn}
              </Button>
            )}
            {!lobby &&
              !chasing &&
              ownInFight
                .filter((item) => item.gaveUp)
                .map((item) => (
                  <Button key={item.pid} variant="secondary" icon="swords" disabled={busy !== null} onClick={() => void send(`giveup:${item.pid}`, [{ scope: 'all', event: { t: 'giveup', pid: item.pid, on: false } }])}>
                    {ownInFight.length > 1 ? formatMessage(t.rejoinNamed, { name: item.name }) : t.rejoin}
                  </Button>
                ))}
            {/* Giving up sits in a menu (G8); the rejoin button above takes it back */}
            {!lobby && !chasing && ownInFight.some((item) => !item.gaveUp) && (
              <ActionMenu
                label={t.moreActions}
                busy={busy !== null && busy.startsWith('giveup:')}
                items={ownInFight
                  .filter((item) => !item.gaveUp)
                  .map((item) => ({
                    id: `giveup:${item.pid}`,
                    label: ownInFight.length > 1 ? formatMessage(t.giveUpNamed, { name: item.name }) : t.giveUp,
                    icon: 'flag' as const,
                    tone: 'danger' as const,
                    disabled: busy !== null,
                    onSelect: () => void send(`giveup:${item.pid}`, [{ scope: 'all', event: { t: 'giveup', pid: item.pid, on: true } }]),
                  }))}
              />
            )}
          </div>
        )}
      </div>

      {isDm && <PauseDialog open={pausing} state={state} dictionary={dictionary} busy={busy === 'pause'} onClose={() => setPausing(false)} onPause={() => void pause()} />}
      {isDm && (
        <SincePause
          encounterId={loaded.encounter.id}
          state={state}
          authority={loaded.authority}
          busy={busy !== null}
          lang={lang}
          dictionary={dictionary}
          onRemove={(pid) => void send(`leave:${pid}`, [{ scope: 'all', event: { t: 'leave', pid } }])}
        />
      )}

      {isDm && (
        <ConcentrationBack
          state={state}
          busy={busy !== null}
          dictionary={dictionary}
          onCondition={(pid, condition, on) => void send(`cond:${pid}`, [{ scope: 'all', event: { t: 'cond', pid, condition, on } }])}
        />
      )}

      {showDecided && (
        <Alert tone={decided === 'victory' ? 'success' : 'warning'}>
          <span className="block font-semibold">{decided === 'victory' ? t.decided.victory : t.decided.defeat}</span>
          <span className="block">{decided === 'victory' ? t.decided.victoryHint : t.decided.defeatHint}</span>
          <span className="mt-2 flex flex-wrap gap-2">
            {decided === 'victory' && onLoot && (
              <Button size="sm" variant="primary" icon="package" busy={busy === 'loot'} disabled={busy !== null} onClick={() => void end(true, 'victory')}>
                {t.endLoot}
              </Button>
            )}
            {decided === 'defeat' && onLoot && (
              <Button size="sm" variant="secondary" icon="package" busy={busy === 'loot'} disabled={busy !== null} onClick={() => void end(true, 'defeat')}>
                {t.decided.endDefeatDistribute}
              </Button>
            )}
            <Button size="sm" variant="secondary" icon="flag" busy={busy === 'end'} disabled={busy !== null} onClick={() => void end(false, decided)}>
              {decided === 'victory' ? t.decided.endVictory : t.decided.endDefeat}
            </Button>
            {decided === 'defeat' && (
              <Button size="sm" variant="secondary" icon="footprints" disabled={busy !== null} onClick={() => setPursuing('players')}>
                {dictionary.encounters.pursuit.start}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setDismissed(decided)}>
              {t.decided.fightOn}
            </Button>
          </span>
        </Alert>
      )}

      {isDm && pursuing && !chasing && <PursuitStart key={pursuing} dictionary={dictionary} initial={pursuing} busy={busy === 'chase'} onStart={startPursuit} onCancel={() => setPursuing(null)} />}

      {chasing && (
        <PursuitPanel
          dictionary={dictionary}
          state={state}
          isDm={isDm}
          mine={mine}
          pcChase={pcChase}
          exhaustionOf={exhaustionOf}
          busy={busy}
          onSend={send}
          canDistribute={!!onLoot}
          {...(isDm ? { onEnd: (withLoot: boolean, result?: EncounterResult) => void end(withLoot, result) } : {})}
        />
      )}

      {isDm && adding && addPanel}

      {isDm && state.notes && (
        <p className="whitespace-pre-wrap rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2 text-xs text-fg-secondary">
          <span className="font-semibold text-fg">{t.notes}: </span>
          {state.notes}
        </p>
      )}

      {lobby && (
        <EncounterLobby dictionary={dictionary} state={state} isDm={isDm} mine={mine} portraits={portraits} busy={busy} onReady={readyOwn} onRollMissing={rollMissing} onStart={advance} onUnveil={(pids) => void send(`unveil:${pids[0] ?? ''}`, pids.flatMap(unveil))}
          onFlee={(on) => void send('flee', state.combatants.filter((item) => item.kind === 'pc' && mine(item)).map((item) => ({ scope: 'all', event: { t: 'flee', pid: item.pid, on } })))}
          onPursue={() => setPursuing('players')}
          lang={lang}
        />
      )}

      {!lobby && !chasing && state.combatants.length > 1 && (
        <InitiativeTrack
          dictionary={dictionary}
          lang={lang}
          state={state}
          next={next?.pid ?? null}
          portraits={portraits}
          onSelect={(item) => setDetail(item.pid)}
        />
      )}

      {/* Reaction prompts sit right under the track, where a player looks first (G8) */}
      {!lobby &&
        !chasing &&
        prompts.map(({ trigger, left }) => (
          <ReactionPrompt
            key={trigger.key}
            dictionary={dictionary}
            trigger={trigger}
            targetName={nameOf(trigger.target)}
            actorName={nameOf(trigger.actor)}
            spells={reactionSpells(state.combatants.find((item) => item.pid === trigger.target))}
            features={trigger.kind !== 'attack' ? [] : isDm ? statBlockReactions(state.combatants.find((item) => item.pid === trigger.target)) : reactionFeatures(state.combatants.find((item) => item.pid === trigger.target))}
            secondsLeft={left}
            onChoose={(chosen) => {
              answer(trigger.key);
              if (chosen && isDm && 'feature' in chosen) {
                // Stat block Reactions: effects like Parry act on the creature itself, attacks aim at the attacker
                const option = state.combatants.find((item) => item.pid === trigger.target)?.attacks.find((item) => item.name === chosen.feature);
                setReactionPreset({ key: trigger.key, actor: trigger.target, attack: chosen.feature, ...(option?.effect ? {} : { target: trigger.actor }) });
                return;
              }
              setReactionPreset({ key: trigger.key, actor: trigger.target, ...(chosen ? { ...chosen, target: trigger.actor } : {}) });
            }}
            onDismiss={() => answer(trigger.key)}
          />
        ))}

      {!isDm && !myTurn && !lobby && !chasing && !state.ended && ownInFight.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2" aria-label={t.ownCharacters}>
          {ownInFight.map(ownCard)}
        </ul>
      )}

      <div className="space-y-4">

      {!lobby && !chasing && current && !state.ended && (
        <section className="space-y-2" aria-labelledby="now-acting">
          <h3 id="now-acting" className={`font-semibold uppercase tracking-wider text-accent ${myTurn ? 'font-serif text-lg' : 'text-2xs'}`}>
            {myTurn ? t.yourTurn : t.nowActing}
          </h3>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-line-accent bg-surface-hover px-3 py-3">
            {row(current, false, true, myTurn && current.characterId ? turnStats(current, current.characterId) : null)}
          </div>
          {myTurn && current.characterId && ownPlay.has(current.characterId) && <TurnNoteReminder dictionary={dictionary} play={ownPlay.get(current.characterId)!} />}
          {turnLines.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2" aria-label={t.thisTurn} aria-live="polite">
              {turnLines.map((record) => (
                <ActionResult key={`${record.seq}:${record.target}`} record={record} dictionary={dictionary} nameOf={nameOf} busy={!!busy} onDamage={mine(current) ? rollDamage : undefined} />
              ))}
            </ul>
          )}
        </section>
      )}

      {!state.ended && !lobby && (savesHere.length > 0 || (isDm && owedMonsterSaves.length > 0)) && (
        <section className="space-y-2 rounded-lg border border-line-gold bg-surface-sunken p-3" aria-label={dictionary.encounters.attack.save.roll}>
          {isDm && owedMonsterSaves.length > 0 && (
            <Button size="sm" variant="primary" icon="dices" busy={busy === 'saves'} disabled={busy !== null} onClick={() => void send('saves', owedMonsterSaves.map(saveEvent))}>
              {formatMessage(dictionary.encounters.attack.save.rollMonsters, { count: owedMonsterSaves.length })}
            </Button>
          )}
          {savesHere.map((record) => (
            <div key={`${record.seq}:${record.target}`} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 text-fg">
                {formatMessage(dictionary.encounters.attack.save.prompt, { name: nameOf(record.target), ability: abilities[record.save!.ability], action: record.name })}
              </span>
              <Button size="sm" variant={isDm ? 'secondary' : 'primary'} icon="dices" busy={busy === `save:${record.seq}:${record.target}`} disabled={busy !== null} onClick={() => void send(`save:${record.seq}:${record.target}`, [saveEvent(record)])}>
                {dictionary.encounters.attack.save.roll}
              </Button>
            </div>
          ))}
        </section>
      )}

      {!isDm && !state.ended && !lobby && !chasing && ownInFight.length > 0 && (
        <RerollOffers
          dictionary={dictionary}
          lang={lang}
          records={state.attacks}
          combatants={state.combatants}
          mine={mine}
          pcSheets={pcSheets}
          ownPlay={ownPlay}
          busy={busy !== null}
          onSend={(event) => send('reroll', [{ scope: 'all', event }])}
        />
      )}

      {!state.ended && !lobby && !chasing && state.combatants.length > 1 && (isDm || myTurn || ownInFight.length > 0) && (
        <AttackPanel
          key={reactionPreset?.key ?? (myTurn || isDm ? 'panel' : 'reaction')}
          preset={reactionPreset}
          reactionMode={!isDm && !myTurn}
          dictionary={dictionary}
          state={state}
          isDm={isDm}
          canAttackWith={(item) => isDm || mine(item)}
          pcAttacks={pcAttacks}
          pcAttackCount={attackCounts}
          pcSpells={pcSpells}
          pcFeatures={pcFeatures}
          pcSpeed={pcSpeed}
          ownPlay={ownPlay}
          blockedPlay={blockedPlay}
          portraits={portraits}
          busy={busy !== null}
          onSend={(events) => send('attack', events)}
          sheetParts={
            current?.characterId && mine(current) && pcSheets.has(current.characterId) ? (
              <TurnSheetParts dictionary={dictionary} lang={lang} name={current.name} derived={pcSheets.get(current.characterId)!} play={ownPlay.get(current.characterId)} />
            ) : undefined
          }
        />
      )}
      </div>

      {chasing && logCount(state) > 0 && (
        <details className="rounded-lg border border-line-subtle bg-surface">
          <summary className="cursor-pointer px-3 py-2 text-2xs font-semibold uppercase tracking-wider text-fg-muted">{formatMessage(dictionary.encounters.attack.logCount, { count: logCount(state) })}</summary>
          <div className="px-3 pb-3">{fightLog}</div>
        </details>
      )}

      {/* The lobby and pursuits keep the list in the card; the running fight shows it beside the turn */}
      {stage || (lobby && !correcting) ? null : state.combatants.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ol className="space-y-1.5" aria-label={t.order}>
          {state.combatants.map((item) => {
            const active = item.pid === state.turn && !chasing;
            return (
              <li
                key={item.pid}
                id={`combatant-${item.pid}`}
                aria-current={active ? 'true' : undefined}
                className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 ${active ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface'}`}
              >
                {row(item, active && !lobby && !chasing)}
              </li>
            );
          })}
        </ol>
      )}

      {turnBar && (
        <div className="realm-turn-bar">
          <Button variant="primary" size="lg" icon="chevron-right" fullWidth busy={busy === 'turn'} disabled={busy !== null} onClick={advance}>
            {isDm ? t.endTurn : t.endMyTurn}
          </Button>
        </div>
      )}
    </section>
  );

  // The dice tray (S3): free rolls go to the fight as well, a player's as the own character
  const rollActor = isDm ? undefined : current && mine(current) ? current.pid : ownInFight[0]?.pid;
  const tray = !state.ended && (
    <RollLogButton
      userId={userId}
      lang={lang}
      dictionary={dictionary}
      hiddenRolls={isDm && hiddenRolls}
      onRoll={(entry, hidden) => {
        const event = trayRollEvent(entry, hidden ? undefined : rollActor);
        if (!event) {
          showToast(dictionary.characters.rolls.notSent, 'warning');
          return;
        }
        void send('roll', [hidden ? { scope: 'gm', event } : { scope: 'all', event }]);
      }}
    />
  );

  if (!stage)
    return (
      <>
        {card}
        {tray}
      </>
    );
  return (
    <>
      {tray}
      <EncounterStage
        combatants={{ title: t.order, icon: 'users', content: sideRows }}
        log={{
          title: formatMessage(dictionary.encounters.attack.logCount, { count: logCount(state) }),
          icon: 'scroll-text',
          content:
            logCount(state) > 0 ? (
              fightLog
            ) : (
              <p className="text-xs text-fg-muted">{dictionary.encounters.stage.noActions}</p>
            ),
        }}
        labels={{ show: dictionary.encounters.stage.showPanel, hide: dictionary.encounters.stage.hidePanel, close: dictionary.ui.close }}
      >
        {card}
      </EncounterStage>
      <DetailDrawer open={!!detailItem} title={detailItem?.name ?? ''} subtitle={detailItem ? sides[detailItem.side] : undefined} onClose={() => setDetail(null)} closeLabel={dictionary.ui.close}>
        {detailItem && <div className="flex flex-wrap items-center gap-3">{row(detailItem, false)}</div>}
      </DetailDrawer>
    </>
  );
}

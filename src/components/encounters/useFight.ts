/**
 * The running fight as its page sees it (phase P5d; split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * the state derived from the events, whose characters are the reader's, and
 * the one way to send events. What members do with it stands in
 * fightActions.ts.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { encounterErrorText, encounterErrorTone, holdsDmKey, readsAll, readsCourse, readsWhole, type LoadedEncounter, type OutgoingEvent } from '../../lib/encounters/client';
import { appendEvents, movesCourse } from '../../lib/encounters/sending';
import { playerView } from '../../lib/encounters/conceal';
import type { AttackOption, CombatantImage, EncounterResult } from '../../lib/encounters/events';
import type { BodyOf } from '../../lib/encounters/escape';
import type { FeatureAction } from '../../lib/encounters/features';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { isFightStale } from '../../lib/encounters/liveFight';
import { stateOf } from '../../lib/encounters/openedFights';
import { fightReader } from '../../lib/encounters/reader';
import type { ChaseValues } from '../../lib/encounters/pursuit';
import type { PursuitRules } from '../../lib/encounters/pursuitRules';
import { nextTurn, type Combatant, type EncounterState } from '../../lib/encounters/state';
import type { Ability } from '../../lib/srd/schema';
import { bookedThrough } from '../../lib/encounters/pcSync';
import { pursuitExhaustion } from '../../lib/encounters/pursuitRound';
import { sayTo } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { OwnPlay, PlayBlock } from './CharacterLink';
import type { CharacterPicture } from './useCharacterPortraits';
import { useSheetSpells } from './useSheetSpells';

export interface EncounterRunProps {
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
  /** The newest state could not be loaded: everything stays readable, but nobody acts on what may be old */
  stale: boolean;
  onChanged: () => void;
  /** DM roles: after ending, opens the distribution with the loot of the defeated opponents (phase L4) */
  onLoot?: (state: EncounterState, result?: EncounterResult) => Promise<boolean>;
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
  /** Class features with a Bonus Action or Reaction, by character id (S2) */
  pcFeatures: ReadonlyMap<string, FeatureAction[]>;
  /** The campaign's numbers for pursuits (house rule) */
  pursuitRules: PursuitRules;
  /** Pursuit values of the characters whose sheets the reader holds (phase E6) */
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

/** Fallback when the sheet can't be read: the last modifier the player entered */
export const MOD_KEY = (characterId: string) => `realm-initiative-mod:${characterId}`;

function storedMod(characterId: string): number {
  try {
    const value = Number(localStorage.getItem(MOD_KEY(characterId)));
    return Number.isInteger(value) && value >= -5 && value <= 15 ? value : 0;
  } catch {
    return 0;
  }
}

/** The combatant with this id */
export const combatantOf = (state: EncounterState, pid: string): Combatant | undefined => state.combatants.find((item) => item.pid === pid);

export function useFightState(props: EncounterRunProps) {
  const pcSpells = useSheetSpells(props.pcSheets, props.ownPlay, props.lang);
  const { dictionary, campaignId, userId, isDm, keys, initiativeMods, ownPlay, loaded, onChanged } = props;
  const t = dictionary.encounters.run;
  const full = useMemo(() => stateOf(loaded), [loaded]);
  /** Players see hidden opponents only as unknown, or with their creature type (G7, phase 8) */
  const state = useMemo(() => (isDm ? full : playerView(full, (type) => (type ? t.unknownKinds[type] : t.unknownCreature))), [full, isDm, t]);
  const next = nextTurn(full);
  const [sending, setBusy] = useState<string | null>(null);
  // One lock for buttons and for what the browser does by itself
  const busy = sending ?? (props.stale ? 'stale' : null);
  const [mods, setMods] = useState<Record<string, number>>({});

  const mine = (item: Combatant) => !!item.characterId && loaded.authority.owners.get(item.characterId) === userId;
  const current = state.turn ? combatantOf(state, state.turn) : undefined;
  const missing = state.combatants.filter((item) => item.initiative === null);
  /** The sheet's modifier wins over the one in the events (sheets change during play) */
  const sheetMod = (item: Combatant) => (item.characterId ? initiativeMods.get(item.characterId) : undefined);

  useEffect(() => {
    const initial: Record<string, number> = {};
    for (const item of state.combatants) if (item.characterId && mine(item)) initial[item.pid] = storedMod(item.characterId);
    setMods((previous) => ({ ...initial, ...previous }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stored modifiers are read when combatants join; later edits stay
  }, [state.combatants.length]);

  /** False, with a note, while the newest state is missing; asked at the moment of sending, since a load can fail in between */
  const mayAct = (): boolean => {
    if (!isFightStale(campaignId, userId)) return true;
    showToast(dictionary.encounters.staleLocked, 'warning');
    return false;
  };

  /** False while public events of the fight are locked here: nothing that moves it on may come from this browser */
  const course = readsCourse(loaded);

  /** Appends events; resolves to whether they were stored */
  const send = async (label: string, events: OutgoingEvent[]): Promise<boolean> => {
    if (!mayAct()) return false;
    // The buttons are off as well; this covers the rest, such as the order of the list
    if (!course && movesCourse(events)) {
      showToast(formatMessage(t.unreadable, { count: loaded.unreadable }), 'warning');
      return false;
    }
    setBusy(label);
    try {
      await appendEvents(campaignId, loaded.encounter.id, keys, events);
      onChanged();
      return true;
    } catch (err) {
      console.error('[encounters] Sending failed:', err);
      showToast(encounterErrorText(err, t.sendFailed), encounterErrorTone(err));
      onChanged();
      return false;
    } finally {
      setBusy(null);
    }
  };

  /** Before the first turn the encounter is in its lobby (phase E3) */
  const lobby = !state.ended && state.turn === null && !state.pursuit;
  /** While a pursuit runs the fight pauses (phase E6) */
  const chasing = !state.ended && !!state.pursuit;
  const ownInFight = state.combatants.filter((item) => item.kind === 'pc' && mine(item));
  const nameOf = (pid: string) => combatantOf(state, pid)?.name ?? dictionary.cockpitChat.encounter.someone;
  /** The reader's one character of this fight: sentences about it say "you" (`[I18N-7]`) */
  const you = useMemo(() => fightReader(loaded, userId), [loaded, userId]);
  const say = sayTo(you, nameOf, props.lang);
  /** Players: one of their characters is on turn (G2) */
  const myTurn = !isDm && !!current && mine(current) && !chasing && !lobby && !state.track?.closing;

  /** On the distance track (plan 20261221/05, phase 4); before the first turn it is only set up */
  const tracking = !state.ended && !!state.track && state.turn !== null;

  /**
   * Exhaustion a combatant rolls with: on the track the level it brought plus
   * the pursuit's, own characters from the play state plus failed saves not
   * booked yet, monsters and NPCs from their level before plus the pursuit's
   */
  const exhaustionNow = (item: Combatant): number => {
    const runner = state.track?.runners.find((entry) => entry.pid === item.pid);
    if (runner) return runner.before + runner.gained;
    const play = item.characterId ? ownPlay.get(item.characterId) : undefined;
    if (item.kind !== 'pc' || !play) return item.kind === 'pc' ? (state.pursuit?.exhaustion[item.pid] ?? 0) : pursuitExhaustion(state, item);
    const booked = Math.max(bookedThrough(play.state, loaded.encounter.id), item.reported);
    const pending = state.pcEffects.filter((effect) => effect.pid === item.pid && effect.change === 'exhaustion' && effect.rev > booked).length;
    return (play.state.exhaustion ?? 0) + pending;
  };

  /** What someone brings to a pursuit: the sheet of a character, the stat block of a creature */
  const bodyOf: BodyOf = (item) => (item.characterId ? props.pcChase.get(item.characterId) : item.chase);

  /**
   * False while a key of the fight is missing here: nothing happens by itself then. Players see and play a fight
   * they read from copies; what a DM role's browser does by itself reaches NPCs and rewards, so it needs the keys
   */
  const whole = isDm ? readsWhole(loaded) : readsAll(loaded);
  /** This browser can read and seal what only DM roles see */
  const hasDmKey = holdsDmKey(keys);

  return { ...props, whole, course, hasDmKey, pcSpells, tracking, exhaustionNow, bodyOf, t, full, state, next, busy, setBusy, mods, setMods, mine, current, missing, sheetMod, mayAct, send, lobby, chasing, ownInFight, nameOf, you, say, myTurn };
}

/** The running fight and how to send to it */
export type FightState = ReturnType<typeof useFightState>;

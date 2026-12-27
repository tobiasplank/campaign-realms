/**
 * What members do in a running fight, each as the events it sends (phase P5d;
 * split from EncounterRun.tsx, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): turns, initiative, hit
 * points, outcomes, saves, pictures, pausing and the end. Whether an event
 * counts is decided by every reader (src/lib/encounters/state.ts).
 */
import '../../i18n/parts/encounters';
import { damageRoll } from '../../lib/encounters/actions';
import { encounterErrorText, encounterErrorTone, type OutgoingEvent } from '../../lib/encounters/client';
import { hasEnded } from '../../lib/encounters/pastFights';
import { finishEncounter, pauseEncounter } from '../../lib/encounters/sending';
import { unveilEvent } from '../../lib/encounters/conceal';
import { applyHpChange, healthOf, manualInitiative, outcomeAmount, rollInitiative, type AttackOutcome, type EncounterResult, type HpChange } from '../../lib/encounters/events';
import { endTurn } from '../../lib/encounters/complications';
import type { AttackRecord, Combatant } from '../../lib/encounters/state';
import { rollD20 } from '../../lib/play/dice';
import type { Ability } from '../../lib/srd/schema';
import { showToast } from '../../lib/ui/toast';
import { combatantOf, MOD_KEY, type FightState } from './useFight';
import type { usePursuitEnd } from './usePursuitEnd';

export function fightActions(fight: FightState) {
  const { dictionary, t, campaignId, isDm, whole, keys, loaded, full, state, mods, mine, missing, ownInFight, sheetMod, mayAct, send, setBusy, onChanged, onLoot, countXp, pcSaves, pictureFor } = fight;

  /** DM roles reveal a hidden opponent whenever they like (G7, phase 8) */
  const unveil = (pid: string): OutgoingEvent[] => {
    const event = isDm ? unveilEvent(full, pid) : null;
    return event ? [{ scope: 'all', event }] : [];
  };
  /** The next turn; a pursuit's round closes first when someone could slip away or something gets in the way (plan 20261221/05, phases 4 and 5) */
  const advance = () => {
    const events = endTurn(full, undefined, fight.hiddenRolls);
    if (events.length > 0) void send('turn', events.map((event) => ({ scope: 'all', event })));
  };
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
  /** The initiative window: rolls every own character still missing one */
  const rollOwnMissing = () => {
    const waiting = missing.filter(mine);
    if (waiting.length > 0) void send('ready', waiting.map(ownRoll));
  };
  /** Players in the lobby: what their characters want */
  const sendWish = (wish: 'flee' | 'fight') => void send(`wish:${wish}`, ownInFight.map((item) => ({ scope: 'all', event: { t: 'flee', pid: item.pid, on: wish === 'flee' } })));
  /** DM roles: a fight begins, or the lobby opens again (which takes a pursuit set up there back) */
  const setLobby = (mode: 'fight' | 'open') =>
    void send(`lobby:${mode}`, [...(mode === 'open' && state.track ? [{ scope: 'all', event: { t: 'chaseoff' } } as const] : []), { scope: 'all', event: { t: 'lobbymode', mode } }]);
  const setValue = (item: Combatant, value: number) => void send(`set:${item.pid}`, [{ scope: 'all', event: { t: 'init', pid: item.pid, ...manualInitiative(value) } }]);
  /** Secret hit points change; the description players see and revealed values follow */
  const changeHp = (item: Combatant, change: HpChange, amount: number) => {
    const next = applyHpChange(item.hp, change, amount);
    if (!next) return;
    void send(`hp:${item.pid}`, [{ scope: 'gm', event: { t: 'hp', pid: item.pid, change, amount } }, ...followHp(item, next)]);
  };
  /** Follow-up events when a monster's hit points change: the description and revealed values; none from values this browser only knows in part */
  const followHp = (item: Combatant, hp: { hp: number; hpMax: number } | null): OutgoingEvent[] => {
    if (!hp || item.kind === 'pc' || !whole) return [];
    const events: OutgoingEvent[] = [];
    const health = healthOf(hp.hp, hp.hpMax);
    if (health !== item.health) events.push({ scope: 'all', event: { t: 'health', pid: item.pid, state: health } });
    if (item.revealed && (item.revealed.hp !== hp.hp || item.revealed.hpMax !== hp.hpMax)) events.push({ scope: 'all', event: { t: 'reveal', pid: item.pid, ac: item.revealed.ac, hp: hp.hp, hpMax: hp.hpMax } });
    return events;
  };
  /** DM roles: sets or replaces the outcome of an attack */
  const resolve = (record: AttackRecord, outcome: AttackOutcome, extra: OutgoingEvent[] = []) => {
    const amount = outcomeAmount(outcome, record.damage);
    const target = combatantOf(state, record.target);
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
  /** What a combatant adds to a saving throw */
  const saveMod = (item: Combatant, ability: Ability) => (item.characterId ? (pcSaves.get(item.characterId)?.[ability] ?? 0) : (item.saves[ability] ?? (ability === 'con' ? item.conSave : null) ?? 0));
  /** Rolls a target's saving throw against a save action */
  const saveEvent = (record: AttackRecord): OutgoingEvent => {
    const item = combatantOf(state, record.target)!;
    const mod = saveMod(item, record.save!.ability);
    const roll = rollD20(mod);
    return { scope: 'all', event: { t: 'save', act: record.seq, pid: record.target, mode: 'normal', dice: roll.rolls, mod } };
  };
  const owedSaves = state.attacks.filter((record) => record.kind === 'save' && record.outcome === 'pending' && record.save?.total === null && combatantOf(state, record.target));
  const owedMonsterSaves = owedSaves.filter((record) => combatantOf(state, record.target)?.kind !== 'pc');

  /** Constitution save to keep concentration */
  const concentrationSave = (item: Combatant, dc: number) => {
    const mod = item.characterId ? (pcSaves.get(item.characterId)?.con ?? 0) : (item.conSave ?? 0);
    const roll = rollD20(mod);
    return send(`conc:${item.pid}`, [{ scope: 'all', event: { t: 'concsave', pid: item.pid, dc, mode: 'normal', dice: roll.rolls, mod } }]);
  };

  /** Damage or healing for every chosen combatant in one go; combatants without tracked values are left out */
  const changeGroupHp = (picked: ReadonlySet<string>, group: 'damage' | 'heal' | 'set', value: number) => {
    const events = state.combatants
      .filter((item) => picked.has(item.pid))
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
    if (!mayAct()) return;
    setBusy(withLoot ? 'loot' : 'end');
    try {
      // The end screen shows the XP; without it the screen says they follow with the distribution
      const xp = countXp && whole
        ? await countXp(state).catch((err: unknown) => {
            console.error('[encounters] Counting the XP failed:', err);
            return null;
          })
        : null;
      await finishEncounter(campaignId, loaded.encounter.id, keys, { ...(result ? { result } : {}), ...(xp !== null ? { xp } : {}) });
      showToast(t.ended);
      // Without the distribution the end screen shows, which offers it again
      if (withLoot && onLoot && (await onLoot(state, result))) return;
      onChanged();
    } catch (err) {
      // Another window was faster: the encounter is over, as wanted here
      if (await hasEnded(campaignId, loaded.encounter.id)) {
        showToast(t.ended);
        onChanged();
        return;
      }
      console.error('[encounters] Ending failed:', err);
      showToast(t.sendFailed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  /** Freezes the fight for everyone until a DM role resumes it (phase 4) */
  const pause = async (onPaused: () => void) => {
    setBusy('pause');
    try {
      await pauseEncounter(campaignId, loaded.encounter.id);
      showToast(dictionary.encounters.pause.done);
      onPaused();
    } catch (err) {
      console.error('[encounters] Pausing failed:', err);
      showToast(encounterErrorText(err, dictionary.encounters.pause.failed), encounterErrorTone(err));
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  /** The damage of an attack, rolled after its hit (G4) */
  const rollDamage = (record: AttackRecord) => {
    const event = damageRoll(record);
    if (event) void send('damage', [{ scope: 'all', event }]);
  };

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

  return { unveil, advance, rollMissing, rollOwn, rollOwnMissing, sendWish, setLobby, setValue, changeHp, changePcHp, changeGroupHp, followHp, resolve, saveEvent, owedSaves, owedMonsterSaves, saveMod, concentrationSave, move, end, pause, rollDamage, togglePicture };
}

/** The running fight with everything members do in it, as the parts of its page take it */
export type Fight = FightState & ReturnType<typeof fightActions> & { endPursuit: ReturnType<typeof usePursuitEnd> };

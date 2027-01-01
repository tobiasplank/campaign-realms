/**
 * What a DM role's browser does by itself in a running fight (split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * settles attacks against a known Armor Class and rolled saves, keeps the
 * health description in line, rolls Recharge abilities, the concentration
 * saves of creatures and their saves against Grapple and Shove, and compares
 * attempts to escape a pursuit; reinforcements stand in useArrivals.ts. Several DM browsers may do it at once; an
 * outcome counts only once. A browser that lacks a key of the fight does none
 * of it.
 */
import { useEffect, useRef, useState } from 'react';
import '../../i18n/parts/encounters';
import { secretQueue, secretRoll } from '../../lib/encounters/complications';
import { attackOutcome, rollD6, saveOutcome } from '../../lib/encounters/events';
import { compareQueue } from '../../lib/encounters/escape';
import { betterAbility, grabMods, grabSave } from '../../lib/encounters/grabbing';
import { healthChanges, missedChanges } from '../../lib/encounters/healthFollow';
import type { AttackRecord } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { resourceName } from './CombatantResources';
import type { Fight } from './fightActions';
import { useArrivals } from './useArrivals';
import { combatantOf } from './useFight';

export function useFightAutomation(fight: Fight): void {
  const { dictionary, isDm: dmRole, whole, busy, state, loaded, pcArmor, pcChase, bodyOf, send, resolve, followHp, concentrationSave, exhaustionNow, hasDmKey } = fight;
  useArrivals(fight);
  const isDm = dmRole && whole;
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
      const target = combatantOf(state, saved.target);
      const condition = outcome === 'hit' && saved.condition && target && !target.conditions.includes(saved.condition) ? saved.condition : null;
      void resolve(saved, outcome, condition ? [{ scope: 'all', event: { t: 'cond', pid: saved.target, condition, on: true } }] : []);
      return;
    }
    const record = state.attacks.find((item) => item.kind === 'attack' && item.outcome === 'pending' && !resolving.current.has(key(item)));
    if (!record) return;
    const target = combatantOf(state, record.target);
    const ac = target ? (target.characterId ? pcArmor.get(target.characterId) : target.stats?.ac) : undefined;
    if (ac === undefined || ac === null) return;
    resolving.current.add(key(record));
    const roll = { mode: 'normal' as const, dice: [record.natural], mod: record.total - record.natural };
    void resolve(record, attackOutcome(roll, ac));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when attacks change; the resolving set stops repeats
  }, [isDm, busy, state.attacks, pcArmor]);

  // DM roles bring the players' health description in line after damage or
  // healing that took effect at once (effects of DM roles and players, G3;
  // damage a player rolled after the hit, G4; an action its player took back,
  // S1; damage a creature took on its run, plan 20261221/05, phase 4). What was
  // left open when the last window of a DM role closed is sent on opening
  const synced = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const effects = healthChanges(state);
    const known = synced.current;
    synced.current = new Set(effects.map(({ key }) => key));
    const due = known ? effects.filter(({ key }) => !known.has(key)) : missedChanges(effects, loaded.events, state.accepted);
    const changed = new Set(due.map(({ pid }) => pid));
    const events = [...changed].flatMap((pid) => {
      const target = combatantOf(state, pid);
      return target?.hp ? followHp(target, target.hp) : [];
    });
    if (events.length > 0) void send('health', events);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when attacks or runs change; the synced set stops repeats
  }, [isDm, busy, state.attacks, state.chaseMarks]);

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

  // DM roles roll the saves of creatures against Grapple and Shove right away (plan 20261221/05, phase 4)
  const grabbed = useRef(new Set<number>());
  useEffect(() => {
    if (!isDm || busy !== null) return;
    const grab = state.grabs.find((item) => item.outcome === 'pending' && !grabbed.current.has(item.seq) && combatantOf(state, item.target)?.kind !== 'pc');
    const target = grab && combatantOf(state, grab.target);
    if (!grab || !target) return;
    grabbed.current.add(grab.seq);
    const mods = grabMods(target.saves, exhaustionNow(target));
    void send(`grabsave:${grab.seq}`, [{ scope: 'all', event: grabSave(grab, betterAbility(mods), mods) }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when grabs change; the grabbed set stops repeats
  }, [isDm, busy, state.grabs]);

  // The die for what gets in the way, rolled in secret where the campaign has hidden rolls on
  const [secret] = useState(secretQueue);
  const rollAgain = useRef<number | undefined>(undefined);
  const [rolledAgain, setRolledAgain] = useState(0);
  useEffect(() => () => window.clearTimeout(rollAgain.current), []);
  useEffect(() => {
    const closing = state.track?.closing;
    // Without the DM key the die could not be sealed; another DM role's browser rolls
    if (!isDm || !hasDmKey || busy !== null || !secret.take(closing)) return;
    const { seq, round } = closing;
    void send('tabledie', [{ scope: 'gm', event: secretRoll(round) }]).then((stored) => {
      const wait = secret.settle(seq, stored);
      if (wait === null) return;
      window.clearTimeout(rollAgain.current);
      rollAgain.current = window.setTimeout(() => {
        secret.release(seq);
        setRolledAgain((count) => count + 1);
      }, wait);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the closing step changes or a failed roll is due again; the queue stops repeats
  }, [isDm, hasDmKey, busy, state.track, rolledAgain]);

  // DM roles compare a Stealth roll with the passive Perception of the pursuers (phase 5); a roll other than suggested waits for them
  const [compared] = useState(compareQueue);
  const retry = useRef<number | undefined>(undefined);
  const [retried, setRetried] = useState(0);
  useEffect(() => () => window.clearTimeout(retry.current), []);
  useEffect(() => {
    const { track } = state;
    if (!isDm || busy !== null || !track?.closing) return;
    const due = compared.take(state, bodyOf);
    if (due.length === 0) return;
    void send('slipped', [{ scope: 'all', event: { t: 'slipped', round: track.closing.round, results: due.map(({ pid, seq, escaped }) => ({ pid, roll: seq, escaped })) } }]).then((stored) => {
      const wait = compared.settle(stored);
      if (wait === null) return;
      retry.current = window.setTimeout(() => {
        compared.release(due);
        setRetried((count) => count + 1);
      }, wait);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the closing step or the sheets change, or a failed comparison is due again; the queue stops repeats
  }, [isDm, busy, state.track, pcChase, retried]);
}

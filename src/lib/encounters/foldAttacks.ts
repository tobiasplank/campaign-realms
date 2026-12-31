/**
 * Attacks, save actions, effects and standard actions in the state of an
 * encounter (split from state.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): how they are recorded,
 * settled, corrected and taken back. Changes the fold it is given.
 */
import { attackTotal, damageTotal, isCritical, naturalOf, outcomeAmount, parseDamage, rolledTotal, type AttackOutcome, type PublicEvent, type RerollEvent, type RolledDice } from './events';
import { applyCourse } from './foldCombatants';
import { changeCreatureHp, damaged, find, findEver, ownedBy, retract, setCondition, startConcentration, type Fold } from './fold';
import { answerGrab, applyBreak, applyGrab, grabOwed, release, withdrawGrab } from './foldGrabs';
import type { ActionMark, AttackRecord, PcEffect, RollRecord } from './stateTypes';
import { lastAction, lastPause } from './turns';

/** Records an action or what follows from it, once `applies` (foldPermissions.ts) has checked it; hands on every other event */
export function applyAction(fold: Fold, event: PublicEvent, seq: number, authorId: string | null, isDm: boolean): void {
  const { state } = fold;
  switch (event.t) {
    case 'withdraw':
      withdraw(fold, state.actionMarks.find((mark) => mark.seq === event.event)!, seq);
      break;
    case 'attack':
      state.attacks.push({
        seq,
        pid: event.pid,
        target: event.target,
        name: event.name,
        natural: naturalOf(event.mode, event.dice),
        total: attackTotal(event),
        critical: isCritical(event),
        damage: damageTotal(event),
        outcome: 'pending',
        applied: 0,
        kind: 'attack',
        dice: event.dice,
        mode: event.mode,
        ...(event.level ? { level: event.level } : {}),
        ...(event.later ? { later: event.later } : {}),
        ...(event.ranged ? { ranged: true as const } : {}),
        ...(event.more ? { more: true as const } : {}),
        ...(event.run ? { run: event.run } : {}),
      });
      if (event.conc) startConcentration(fold, event.pid);
      break;
    case 'act': {
      const item = find(fold, event.pid)!;
      state.acts.push({ seq, pid: event.pid, action: event.action, ...(event.target ? { target: event.target } : {}), cost: event.cost ?? (state.turn === event.pid ? 'action' : 'reaction') });
      if (event.action === 'dodge') item.dodging = true;
      break;
    }
    case 'roll':
      state.rolls.push(rollRecord(event, seq, false, isDm));
      break;
    case 'dmg': {
      const record = recordOf(fold, event.attack, event.target)!;
      record.damage = rolledTotal(event.damage);
      record.later = undefined;
      record.rolledLater = true;
      // Once the hit stands, the damage counts at once; a pending attack takes it when it is resolved
      if (record.outcome === 'hit' || record.outcome === 'half') settle(fold, record, record.outcome, outcomeAmount(record.outcome, record.damage), seq);
      break;
    }
    case 'reroll': {
      const record = recordOf(fold, event.attack, event.target)!;
      if (record.kind === 'save') {
        const save = record.save!;
        const old = save.natural!;
        noteReroll(record, event, old);
        if (event.keep === 'new') record.save = { ...save, natural: event.die, total: save.total! - old + event.die };
      } else {
        noteReroll(record, event, record.natural);
        if (event.keep === 'new') {
          record.total += event.die - record.natural;
          record.natural = event.die;
          record.critical = event.die === 20;
        }
      }
      break;
    }
    case 'saveact':
      for (const target of event.targets) {
        if (!find(fold, target)) continue;
        state.attacks.push({
          seq,
          pid: event.pid,
          target,
          name: event.name,
          natural: 0,
          total: 0,
          critical: false,
          damage: rolledTotal(event.damage),
          outcome: 'pending',
          applied: 0,
          kind: 'save',
          save: { ability: event.ability, dc: event.dc, half: event.half, total: null, natural: null },
          ...(event.condition ? { condition: event.condition } : {}),
          ...(event.level ? { level: event.level } : {}),
        });
      }
      if (event.conc) startConcentration(fold, event.pid);
      break;
    case 'grab':
      applyGrab(fold, event, seq);
      break;
    case 'break':
      applyBreak(fold, event, seq);
      break;
    case 'letgo':
      release(fold, (hold) => hold.by === event.by && hold.target === event.target, seq);
      break;
    case 'save': {
      const grab = event.ability ? grabOwed(state, event.act, event.pid) : undefined;
      if (grab && event.ability) {
        answerGrab(fold, grab, { ...event, ability: event.ability }, seq);
        break;
      }
      const record = recordOf(fold, event.act, event.pid, 'save')!;
      const natural = naturalOf(event.mode, event.dice);
      record.save = { ...record.save!, natural, total: natural + event.mod };
      break;
    }
    case 'effect': {
      const amount = rolledTotal(event.heal ?? event.damage);
      if (event.targets.length === 0) state.selfEffects.push({ seq, pid: event.pid, name: event.name });
      for (const target of event.targets) {
        if (!find(fold, target)) continue;
        const record: AttackRecord = {
          seq,
          pid: event.pid,
          target,
          name: event.name,
          natural: 0,
          total: 0,
          critical: false,
          damage: amount,
          outcome: event.heal || event.damage ? 'pending' : 'hit',
          applied: 0,
          kind: 'effect',
          ...(event.heal ? { heals: true } : {}),
          ...(event.level ? { level: event.level } : {}),
        };
        state.attacks.push(record);
        // Healing and automatic damage take effect right away when a DM role
        // sent it, the author acts for the target, a player heals a player
        // character, or a player damages a monster or NPC (plan
        // 20261215_plan_encounter_gui.md, G3: DM roles undo or correct it).
        // Damage on other players' characters and healing of monsters and
        // NPCs wait for a DM role to resolve it (audit WP-05, F-A5-7)
        const aimed = find(fold, target);
        const character = aimed?.characterId;
        const owned = ownedBy(fold, aimed, authorId);
        const onCreature = !character && !!event.damage && !event.heal;
        if ((event.heal || event.damage) && (isDm || owned || (!!event.heal && !!character) || onCreature)) settle(fold, record, 'hit', amount, seq);
      }
      if (event.conc) startConcentration(fold, event.pid);
      break;
    }
    case 'resolve': {
      const record = recordOf(fold, event.attack, event.target)!;
      // A decided result that changes is a correction; the log shows both
      if (record.outcome !== 'pending' && !record.original && (record.outcome !== event.outcome || record.applied !== event.amount)) record.original = { outcome: record.outcome, applied: record.applied };
      settle(fold, record, event.outcome, event.amount, seq);
      break;
    }
    default:
      applyCourse(fold, event, seq);
  }
}

/** Sets an outcome and applies the change in hit points against what was applied before */
function settle(fold: Fold, record: AttackRecord, outcome: AttackOutcome, amount: number, seq: number) {
  const { state } = fold;
  const first = record.outcome === 'pending';
  const before = record.applied;
  // Healing counts the other way round
  const delta = (amount - record.applied) * (record.heals ? -1 : 1);
  record.outcome = outcome;
  record.applied = amount;
  const target = findEver(fold, record.target);
  if (!target || delta === 0) return;
  const critical = delta > 0 && (first || before === 0) && record.critical;
  if (target.kind === 'pc') {
    // One effect per attack and target at the attack's place, whose amount follows every correction (S4)
    target.pendingHp++;
    const key = `${record.seq}:${target.pid}`;
    const effect = fold.attackEffects.get(key);
    if (effect && (effect.change === 'damage' || effect.change === 'heal')) {
      effect.amount = amount;
      effect.critical = !record.heals && record.critical;
      effect.rev = seq;
    } else {
      const created: PcEffect = { seq: record.seq, pid: target.pid, change: record.heals ? 'heal' : 'damage', amount, critical: !record.heals && record.critical, born: seq, rev: seq, attack: true };
      fold.attackEffects.set(key, created);
      state.pcEffects.push(created);
    }
  } else {
    changeCreatureHp(fold, target, delta > 0 ? 'damage' : 'heal', Math.abs(delta), seq, critical);
  }
  if (delta > 0) damaged(fold, target, delta, record.seq);
  // Damage taken back in full no longer counts for concentration (S4)
  else if (!record.heals && amount === 0) retract(fold, target, record.seq);
}

/** The record of an attack or of a target's part in an action */
export function recordOf(fold: Fold, seq: number, target: string | undefined, kind?: AttackRecord['kind']): AttackRecord | undefined {
  return fold.state.attacks.find((item) => item.seq === seq && (target === undefined || item.target === target) && (!kind || item.kind === kind));
}

/** An attack whose damage is still to roll, with dice that fit its formula and a Critical Hit */
export function damageOwed(fold: Fold, seq: number, target: string, damage: RolledDice): boolean {
  const record = recordOf(fold, seq, target, 'attack');
  if (!record?.later || record.outcome === 'miss' || record.outcome === 'none' || record.outcome === 'void' || damage.formula !== record.later) return false;
  const parsed = parseDamage(record.later);
  const count = parsed ? parsed.terms.reduce((sum, term) => sum + term.count, 0) * (record.critical ? 2 : 1) : -1;
  return damage.dice.length === count;
}

/** The one entry of a combatant for a roll: a choice left open is closed by its second event */
function noteReroll(record: AttackRecord, { pid, die, keep }: RerollEvent, old: number): void {
  const rolled = record.rerolls?.find((entry) => entry.pid === pid);
  if (rolled) rolled.keep = keep;
  else (record.rerolls ??= []).push({ pid, old, die, keep });
}

/**
 * A re-roll may change a d20 that waits for its outcome: the attacker's or
 * the target's on an attack, the saver's on a rolled save; once per
 * combatant and roll (M9). A die rolled with the choice left open stays as it
 * is: the second event only says which of the two counts.
 */
export function rerollOpen(fold: Fold, { attack: seq, target, pid, die, keep }: RerollEvent): boolean {
  const record = fold.state.attacks.find((item) => item.seq === seq && item.target === target && item.kind !== 'effect');
  if (!record || record.outcome !== 'pending') return false;
  const rolled = record.rerolls?.find((entry) => entry.pid === pid);
  if (rolled) return rolled.keep === 'open' && keep !== 'open' && rolled.die === die;
  if (record.kind === 'save') return pid === record.target && record.save?.natural !== null && record.save?.natural !== undefined;
  return pid === record.pid || pid === record.target;
}

/** A save the target still owes */
export function owedSave(fold: Fold, seq: number, target: string): boolean {
  const record = recordOf(fold, seq, target, 'save');
  return !!record && record.outcome === 'pending' && record.save?.total === null;
}

/** The author's own last action, while the turn it was taken in runs and no DM role corrected it (S1) */
export function withdrawable(fold: Fold, seq: number, authorId: string | null): boolean {
  if (authorId === null) return false;
  const mark = lastAction(fold.state, (item) => ownedBy(fold, item, authorId));
  return !!mark && mark.seq === seq;
}

/**
 * Takes an action back (S1): its attacks and save parts count as never
 * dealt (hit points, death and concentration checks through `settle`), a
 * condition its failed save gave comes off, a standard action and the
 * concentration it started end, and the action economy it used is free
 * again. The owner's browser gives back what it paid (`paid`).
 */
function withdraw(fold: Fold, mark: ActionMark, seq: number) {
  const { state } = fold;
  mark.withdrawn = true;
  for (const record of state.attacks.filter((item) => mark.events.includes(item.seq))) {
    const gave = record.kind === 'save' && record.outcome === 'hit' ? record.condition : undefined;
    record.withdrawn = true;
    if (record.outcome !== 'void') settle(fold, record, 'void', 0, seq);
    const target = gave ? findEver(fold, record.target) : undefined;
    const given = !!gave && state.conditionMarks.some((entry) => entry.pid === record.target && entry.condition === gave && entry.on && entry.seq > mark.seq);
    if (target && gave && given && target.conditions.includes(gave)) setCondition(fold, target, gave, false, seq);
  }
  for (const grab of state.grabs.filter((item) => mark.events.includes(item.seq) && item.outcome !== 'void')) withdrawGrab(fold, grab, seq);
  state.acts = state.acts.filter((record) => !mark.events.includes(record.seq));
  state.selfEffects = state.selfEffects.filter((record) => !mark.events.includes(record.seq));
  const item = find(fold, mark.pid);
  if (!item) return;
  const since = state.turns.findLast((turn) => turn.pid === item.pid)?.seq ?? 0;
  if (!state.acts.some((record) => record.pid === item.pid && record.action === 'dodge' && record.seq > since)) item.dodging = false;
  if (fold.concStart.get(item.pid) === mark.seq && item.concentrating) {
    item.concentrating = false;
    item.concChecks = [];
    fold.checkSources.delete(item.pid);
    fold.concStart.delete(item.pid);
  }
  if (!state.actionMarks.some((other) => !other.withdrawn && other.pid === item.pid && other.cost === mark.cost && other.seq > since)) item.spent = item.spent.filter((cost) => cost !== mark.cost);
}

/** An attack resolves once; later outcomes must say they replace it */
export function resolvable(fold: Fold, seq: number, target: string | undefined, override: boolean): boolean {
  const record = recordOf(fold, seq, target);
  if (!record) return false;
  // What a player character took before a pause is final (phase 4, 4.3)
  if (override && fold.attackEffects.has(`${record.seq}:${record.target}`) && fold.attackEffects.get(`${record.seq}:${record.target}`)!.born <= lastPause(fold.state)) return false;
  // A save action's part waits for the save, unless DM roles settle it by hand
  return (record.outcome === 'pending') !== override;
}

export function rollRecord(event: { label: string; roll: RolledDice; pid?: string }, seq: number, hidden: boolean, byDm: boolean): RollRecord {
  return { seq, ...(event.pid !== undefined ? { pid: event.pid } : {}), label: event.label, roll: event.roll, total: rolledTotal(event.roll), hidden, byDm };
}

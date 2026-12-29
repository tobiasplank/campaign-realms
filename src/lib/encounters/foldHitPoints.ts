/**
 * Hit points, conditions and concentration of combatants in the state of an
 * encounter (split from state.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): what DM roles change, what
 * owners report, and the saves that follow. Changes the fold it is given.
 */
import { naturalOf, type PublicEvent } from './events';
import { damaged, endConcentration, find, findEver, owe, retract, setCondition, type Fold } from './fold';
import { undoablePcEffect } from './stateTypes';

export type HitPointEvent = Extract<PublicEvent, { t: 'pchp' | 'pcset' | 'pcundo' | 'pcstate' | 'cond' | 'conc' | 'concsave' | 'deathsave' }>;

export function applyHitPoints(fold: Fold, event: HitPointEvent, seq: number): void {
  const { state } = fold;
  if (event.t === 'pcundo') {
    for (const effect of state.pcEffects) {
      if (effect.seq !== event.event || !undoablePcEffect(effect)) continue;
      effect.voided = true;
      effect.rev = seq;
      const item = find(fold, effect.pid);
      if (!item) continue;
      item.pendingHp++;
      if (effect.change === 'damage') retract(fold, item, effect.seq);
      if (effect.change === 'set' && item.setPending === effect.seq) item.setPending = null;
    }
    return;
  }
  const item = find(fold, event.pid);
  if (!item) {
    // Taken out of the fight: only how far its owner booked still counts
    const gone = event.t === 'pcstate' ? findEver(fold, event.pid) : undefined;
    if (gone && event.t === 'pcstate') gone.reported = Math.max(gone.reported, event.applied ?? 0);
    return;
  }
  switch (event.t) {
    case 'cond':
      setCondition(fold, item, event.condition, event.on, seq);
      return;
    case 'conc':
      if (event.on) {
        item.concentrating = true;
        item.concBack = null;
        fold.lost.delete(item.pid);
      } else endConcentration(fold, item);
      return;
    case 'concsave': {
      const index = item.concChecks.indexOf(event.dc);
      if (index >= 0) item.concChecks.splice(index, 1);
      const sources = fold.checkSources.get(item.pid) ?? [];
      const owed = sources.findIndex((check) => check.dc === event.dc);
      const source = owed >= 0 ? sources.splice(owed, 1)[0].source : null;
      if (naturalOf(event.mode, event.dice) + event.mod < event.dc) endConcentration(fold, item, source);
      return;
    }
  }
  if (item.kind !== 'pc') return;
  switch (event.t) {
    case 'pchp':
      owe(fold, item, seq, event.change === 'revive' ? { change: 'revive', amount: event.amount, lower: event.lower === true } : { change: event.change, amount: event.amount, critical: event.critical === true });
      if (event.change === 'damage') damaged(fold, item, event.amount, seq);
      break;
    case 'pcset': {
      item.setPending = seq;
      owe(fold, item, seq, { change: 'set', hp: event.hp, ...(event.temp !== undefined ? { temp: event.temp } : {}), ...(event.deathSaves ? { deathSaves: event.deathSaves } : {}), lower: event.lower === true });
      // Everyone sees the DM's values at once; the owner's report wins again once it booked them
      const before = item.pc;
      const deathSaves = event.deathSaves ?? (event.hp > 0 ? { successes: 0, failures: 0 } : (before?.deathSaves ?? { successes: 0, failures: 0 }));
      const dead = event.hp === 0 && deathSaves.failures >= 3;
      item.pc = {
        hp: event.hp,
        hpMax: Math.max(before?.hpMax ?? 1, event.hp, 1),
        temp: event.temp ?? before?.temp ?? 0,
        dying: event.hp === 0 && !dead && deathSaves.successes < 3,
        dead,
        conditions: before?.conditions ?? item.conditions,
        deathSaves,
      };
      if (event.hp === 0) endConcentration(fold, item, fold.lastHit.get(item.pid) ?? null);
      break;
    }
    case 'deathsave':
      owe(fold, item, seq, { change: 'deathsave', die: event.die });
      break;
    case 'pcstate': {
      // Reports from before the owner booked a DM role's set don't replace it (S4); older reports carry no `applied`
      const applied = event.applied ?? seq;
      // An older report that comes late (from another device) says less than what is known already
      if (event.applied !== undefined && event.applied < item.reported) break;
      item.reported = Math.max(item.reported, event.applied ?? 0);
      const reported = { hp: event.hp, hpMax: event.hpMax, temp: event.temp, dying: event.dying, dead: event.dead, conditions: event.conditions, deathSaves: event.deathSaves };
      if (item.setPending === null || event.applied !== undefined) {
        const within = state.pcEffects.filter((effect) => effect.pid === item.pid && effect.born <= applied);
        item.reports = [...item.reports, { applied, pc: reported, effects: within.some((effect) => effect.rev > applied) ? null : within.map((effect) => ({ ...effect })) }];
      }
      if (item.setPending !== null && (event.applied === undefined || event.applied < item.setPending)) break;
      item.setPending = null;
      item.awaiting = false;
      item.pc = reported;
      item.pendingHp = state.pcEffects.filter((effect) => effect.pid === item.pid && effect.rev > applied).length;
      // A report from before the owner booked a hold doesn't loosen it
      item.conditions = !event.conditions.includes('grappled') && state.holds.some((hold) => hold.target === item.pid && hold.seq > applied) ? [...event.conditions, 'grappled'] : event.conditions;
      const change = state.pauses.at(-1)?.changes.find((entry) => entry.pid === item.pid);
      if (change && !change.after) change.after = item.pc;
      if (event.dying || event.dead) endConcentration(fold, item, fold.lastHit.get(item.pid) ?? null);
      break;
    }
  }
}

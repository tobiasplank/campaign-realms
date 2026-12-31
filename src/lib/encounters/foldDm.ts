/**
 * Events only DM roles read in the state of an encounter (split from state.ts,
 * fix plan documentation/20261223_audit_2a_fixplan.md, S9): values of
 * opponents, notes, planned loot, limited abilities, hit points and hidden
 * rolls. Changes the fold it is given.
 */
import type { DmEvent } from './events';
import { applyFactions, isFactionEvent } from './foldFactions';
import { changeCreatureHp, damaged, find, spentChanged, type Fold } from './fold';
import { moveLater } from './foldArrivals';
import { rollRecord } from './foldAttacks';
import { newCombatant } from './foldCombatants';

export function applyDm(fold: Fold, event: DmEvent, seq: number) {
  const { state } = fold;
  const inReserve = (pid: string) => state.reserve.find(({ item }) => item.pid === pid)?.item;
  if (isFactionEvent(event)) {
    applyFactions(fold, event, seq, true);
    return;
  }
  if (event.t === 'notes') {
    state.notes = event.text;
    return;
  }
  if (event.t === 'planned') {
    const { t: _t, ...planned } = event;
    state.planned = planned;
    return;
  }
  if (event.t === 'ground') {
    state.ground = event.surroundings;
    return;
  }
  if (event.t === 'tabledie') {
    // Several browsers of DM roles may roll: the first die counts
    const closing = state.track?.closing;
    if (closing?.hidden && closing.round === event.round && closing.die === undefined) closing.die = Number(event.die);
    return;
  }
  if (event.t === 'reward') {
    const { t: _t, ...plan } = event;
    state.reward = plan;
    return;
  }
  if (event.t === 'use' || event.t === 'recharge') {
    const item = find(fold, event.pid);
    const resource = item?.resources.find((candidate) => candidate.key === event.key);
    if (!item || !resource) return;
    const before = resource.spent;
    if (event.t === 'use') {
      resource.spent = Math.min(resource.max, Math.max(0, resource.spent + event.delta));
    } else if (resource.reset === 'recharge') {
      resource.due = false;
      if (event.die >= (resource.min ?? 6)) resource.spent = 0;
    }
    if (resource.spent !== before) spentChanged(fold, item, resource, seq);
    return;
  }
  if (event.t === 'reserve') {
    for (const join of event.combatants) if (!find(fold, join.pid) && !inReserve(join.pid)) state.reserve.push({ join, item: newCombatant(join, 0) });
    return;
  }
  if (event.t === 'arrive') {
    for (const pid of event.pids) {
      const secret = inReserve(pid);
      if (secret) secret.arrives = event.round;
      // Announced in the same moment: only an event for everyone moves it now
      else if (find(fold, pid)?.away && !find(fold, pid)?.there) moveLater(fold, pid, event.round);
    }
    return;
  }
  if (event.t === 'roll') {
    if (event.pid === undefined || find(fold, event.pid)) state.rolls.push(rollRecord(event, seq, true, true));
    return;
  }
  if (event.t === 'hp') {
    const item = find(fold, event.pid);
    if (item && item.kind !== 'pc') {
      changeCreatureHp(fold, item, event.change, event.amount, seq);
      if (event.change === 'damage') damaged(fold, item, event.amount, seq);
    }
    return;
  }
  for (const entry of event.entries) {
    const item = find(fold, entry.pid) ?? inReserve(entry.pid);
    if (!item) continue;
    item.stats = { ac: entry.ac, hpMax: entry.hpMax };
    if (entry.attacks) item.attacks = entry.attacks;
    if (entry.conSave !== undefined) item.conSave = entry.conSave;
    if (entry.saves) item.saves = entry.saves;
    if (entry.multi) item.multi = entry.multi;
    if (entry.npcId && item.kind === 'npc') item.npcId = entry.npcId;
    if (entry.source && item.kind === 'monster') item.source = entry.source;
    if (entry.chase) item.chase = entry.chase;
    // Only hidden opponents take name and picture from the DM-only stats
    if (item.hidden && entry.name) item.name = entry.name;
    if (item.hidden && entry.image) item.image = entry.image;
    if (entry.resources) item.resources = entry.resources.map((resource) => ({ ...resource, spent: resource.spent ?? 0, due: false }));
    if (!item.hp && entry.hpMax !== null && item.kind !== 'pc') item.hp = { hp: entry.hp ?? entry.hpMax, hpMax: entry.hpMax, temp: entry.temp ?? 0 };
    if (item.initiative === null) item.initMod = entry.initMod;
  }
}

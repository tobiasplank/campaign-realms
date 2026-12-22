/**
 * What a pause leaves open, what changed during it, and how the log, the
 * cockpit and the reaction prompts treat it (plan
 * 20261221_plan_next_stage/02_interface_polish.md, 4.1 to 4.4).
 */
import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import type { DmEvent, EncounterEvent, PcHitPoints, PublicEvent } from '../events';
import { describeEncounter } from '../describe';
import { fightLog, logActions } from '../fightLog';
import { groupChanges, isOldPause, isRecentPause, openItems, settledBeforePause, sincePause } from '../pause';
import { reactionStart, reactionTriggers } from '../reactions';
import { deriveState, type Authority, type EncounterPause } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const dmIds = new Set([DM]);
const owners = new Map([[BRAM, PLAYER]]);
const values = (over: Partial<PcHitPoints> = {}): PcHitPoints => ({ hp: 12, hpMax: 30, temp: 0, dying: false, dead: false, conditions: ['poisoned'], deathSaves: { successes: 0, failures: 0 }, ...over });
const pause = (seq: number, over: Partial<EncounterPause> = {}): EncounterPause => ({ seq, pausedAt: '2026-12-01T19:00:05Z', resumedAt: '2026-12-08T18:00:00Z', dmIds, owners, ...over });
const roles = (...pauses: EncounterPause[]): Authority => ({ dmIds, owners, ...(pauses.length ? { pauses } : {}) });

function fight() {
  const events: EncounterEvent[] = [];
  const add = (event: PublicEvent | DmEvent, authorId = DM): number => events.push({ seq: events.length + 1, authorId, scope: 'all', createdAt: '2026-12-01T19:00:00Z', event });
  add({ t: 'start', title: 'Ambush' });
  add({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster' }] });
  add({ t: 'pcstate', pid: 'bram', ...values() }, PLAYER);
  add({ t: 'turn', pid: 'bram', round: 1 });
  return { events, add };
}
const swing = (pid: string, target: string): PublicEvent => ({ t: 'attack', pid, target, name: 'Bite', mode: 'normal', dice: [15], mod: 3, damage: { formula: '1d6', dice: [4], mod: 0 } });

describe('open items', () => {
  it('lists a hit without damage until it is rolled', () => {
    const { events, add } = fight();
    const attack = add({ t: 'attack', pid: 'bram', target: 'wolf', name: 'Longsword', mode: 'normal', dice: [15], mod: 5, damage: null, later: '1d8+3' }, PLAYER);
    expect(openItems(deriveState(events, roles()))).toEqual([{ kind: 'decide', pid: 'bram' }]);
    add({ t: 'resolve', attack, outcome: 'hit', amount: 0 });
    expect(openItems(deriveState(events, roles()))).toEqual([{ kind: 'damage', pid: 'bram' }]);
    // It survives the pause and is rolled afterwards
    const after = roles(pause(events.length));
    expect(openItems(deriveState(events, after))).toEqual([{ kind: 'damage', pid: 'bram' }]);
    add({ t: 'dmg', attack, target: 'wolf', damage: { formula: '1d8+3', dice: [6], mod: 3 } }, PLAYER);
    expect(openItems(deriveState(events, after))).toEqual([]);
  });

  it('lists saves the targets still owe, and nothing for combatants that left', () => {
    const { events, add } = fight();
    add({ t: 'saveact', pid: 'wolf', targets: ['bram'], name: 'Howl', ability: 'wis', dc: 12, half: false, damage: null });
    expect(openItems(deriveState(events, roles()))).toEqual([{ kind: 'save', pid: 'bram' }]);
    add({ t: 'leave', pid: 'bram' });
    expect(openItems(deriveState(events, roles()))).toEqual([]);
  });
});

describe('since the pause', () => {
  it('compares the values before with the first report after it', () => {
    const { events, add } = fight();
    const after = roles(pause(events.length));
    expect(sincePause(deriveState(events, after))).toEqual([]);
    add({ t: 'pcstate', pid: 'bram', applied: 0, ...values({ hp: 27, conditions: ['prone'] }) }, PLAYER);
    expect(sincePause(deriveState(events, after))).toEqual([{ pid: 'bram', hp: { from: 12, to: 27 }, gained: ['prone'], lost: ['poisoned'] }]);
    // Damage in the running fight is no change of the pause
    add({ t: 'pcstate', pid: 'bram', applied: 0, ...values({ hp: 20, conditions: ['prone'] }) }, PLAYER);
    expect(sincePause(deriveState(events, after))[0].hp).toEqual({ from: 12, to: 27 });
  });

  it('marks characters that left, changed owners or died', () => {
    const { events, add } = fight();
    const before = pause(events.length);
    const state = deriveState(events, roles(before));
    expect(groupChanges(state, before, { dmIds, owners })).toEqual([]);
    expect(groupChanges(state, before, { dmIds, owners: new Map() })).toEqual([{ pid: 'bram', why: 'left' }]);
    expect(groupChanges(state, before, { dmIds, owners: new Map([[BRAM, 'someone']]) })).toEqual([{ pid: 'bram', why: 'owner' }]);
    add({ t: 'pcstate', pid: 'bram', applied: 0, ...values({ hp: 0, dead: true }) }, PLAYER);
    expect(groupChanges(deriveState(events, roles(before)), before, { dmIds, owners })).toEqual([{ pid: 'bram', why: 'dead' }]);
  });

  it('says which results the pause made final', () => {
    const { events, add } = fight();
    const attack = add(swing('wolf', 'bram'));
    add({ t: 'resolve', attack, outcome: 'hit', amount: 4 });
    const record = { seq: attack, target: 'bram' };
    expect(settledBeforePause(deriveState(events, roles()), record)).toBe(false);
    expect(settledBeforePause(deriveState(events, roles(pause(events.length))), record)).toBe(true);
  });

  it('knows recent and old pauses', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(isRecentPause('2026-12-22T01:00:00Z', now)).toBe(true);
    expect(isRecentPause('2026-12-21T12:00:00Z', now)).toBe(false);
    expect(isOldPause('2026-09-24T00:00:00Z', now)).toBe(false);
    expect(isOldPause('2026-09-20T00:00:00Z', now)).toBe(true);
  });
});

describe('the log and the cockpit', () => {
  it('put the pause between the actions before and after it', () => {
    const { events, add } = fight();
    const first = add(swing('bram', 'wolf'), PLAYER);
    const break1 = pause(events.length);
    const second = add(swing('bram', 'wolf'), PLAYER);
    const state = deriveState(events, roles(break1));
    expect(logActions(state).map((item) => item.kind)).toEqual(['attack', 'pause', 'attack']);
    const turns = fightLog(state, 'all', { mine: () => true }, 20);
    expect(turns).toHaveLength(1);
    expect(turns[0].actions.map((item) => item.seq)).toEqual([second, first + 0.5, first]);
    expect(fightLog(state, 'mine', { mine: () => true }, 20)[0].actions.map((item) => item.kind)).toEqual(['attack', 'attack']);
  });

  it('describe pause and return with their times, also when nothing happened since', () => {
    const { events } = fight();
    const t = en.cockpitChat.encounter;
    const lines = describeEncounter(events, roles(pause(events.length)), t, {}, {});
    expect(lines.slice(-2).map((line) => [line.text, line.createdAt])).toEqual([
      [t.paused, '2026-12-01T19:00:05Z'],
      [t.resumed, '2026-12-08T18:00:00Z'],
    ]);
  });
});

describe('reaction prompts', () => {
  const own = (item: { characterId?: string }) => item.characterId === BRAM;
  const soon = Date.parse('2026-12-08T18:00:10Z');

  it('ask again when the pause stopped their time', () => {
    const { events, add } = fight();
    const attack = add(swing('wolf', 'bram'));
    const state = deriveState(events, roles(pause(events.length)));
    const since = reactionStart(state, events, 15, soon);
    expect(reactionTriggers(state, own, since).map((item) => item.seq)).toEqual([attack]);
  });

  it('stay answered when their time had run out, or long after resuming', () => {
    const { events, add } = fight();
    const attack = add(swing('wolf', 'bram'));
    const state = deriveState(events, roles(pause(events.length)));
    expect(reactionStart(state, events, 3, soon)).toBe(attack);
    expect(reactionStart(state, events, 15, soon + 10 * 60_000)).toBe(attack);
    expect(reactionStart(deriveState(events, roles()), events, 15, soon)).toBe(attack);
  });
});

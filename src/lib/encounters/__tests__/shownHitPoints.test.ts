import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PcHitPoints, PublicEvent } from '../events';
import { bookedThrough, bookEncounterChanges } from '../pcSync';
import { pcHitPoints } from '../pcTrack';
import { canMove } from '../pursuitState';
import { shownState } from '../shownHitPoints';
import { emptyPlayState, setCurrentHp, type CharacterPlayState, type PlayLimits } from '../../play/state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const ENCOUNTER = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
const limits: PlayLimits = { maxHp: 11, conModifier: 2, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };

/** A fight with Bram, and the browser of his player, which books and reports only when told to */
function fight() {
  const events: EncounterEvent[] = [];
  let sheet: CharacterPlayState = emptyPlayState();
  const add = (event: PublicEvent | DmEvent, authorId = DM) => {
    events.push({ seq: events.length + 1, authorId, scope: 'all', createdAt: '2026-12-12T10:00:00Z', event });
    return events.length;
  };
  const hurt = (change: 'damage' | 'heal' | 'temp' | 'revive', amount: number) => add({ t: 'pchp', pid: 'bram', change, amount });
  const book = () => (sheet = bookEncounterChanges(sheet, limits, ENCOUNTER, events, authority, BRAM).state);
  const said = (): PublicEvent => ({ t: 'pcstate', pid: 'bram', applied: bookedThrough(sheet, ENCOUNTER), ...pcHitPoints(sheet, limits) });
  const report = () => add(said(), PLAYER);
  const bram = () => shownState({ events, authority, lockedPublic: 0 }).combatants[0];
  add({ t: 'start', title: 'Ambush' });
  add({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }] });
  return { events, add, hurt, book, said, report, bram, shown: () => bram().pc, own: () => pcHitPoints(sheet, limits), change: (to: (state: CharacterPlayState) => CharacterPlayState) => (sheet = to(sheet)) };
}

const alive: Partial<PcHitPoints> = { dying: false, dead: false, deathSaves: { successes: 0, failures: 0 } };

/** Dead at the table and reported so */
function deadBram() {
  const f = fight();
  f.report();
  const hit = f.hurt('damage', 22);
  f.book();
  f.report();
  expect(f.shown()).toMatchObject({ hp: 0, dead: true });
  return { ...f, hit };
}

describe('hit points shown before the owner has booked them', () => {
  it('shows a corrected death at once while the player is away, and the sheet agrees later', () => {
    const f = deadBram();
    f.hurt('revive', 4);
    expect(f.shown()).toMatchObject({ hp: 4, ...alive });
    // Still open for the sheet, and the rules of a pursuit wait for the report as every reader's do
    expect(canMove(f.bram())).toBe(false);
    expect(f.bram().pendingHp).toBe(1);
    f.book();
    expect(f.own()).toEqual(f.shown());
    f.report();
    expect(f.shown()).toMatchObject({ hp: 4, ...alive });
    expect(f.bram().pendingHp).toBe(0);
    expect(canMove(f.bram())).toBe(true);
  });

  it('shows a death taken back with the values from before it', () => {
    const f = fight();
    f.report();
    f.hurt('damage', 3);
    f.book();
    f.report();
    const hit = f.hurt('damage', 30);
    f.book();
    f.report();
    expect(f.shown()).toMatchObject({ hp: 0, dead: true });
    f.add({ t: 'pcundo', event: hit });
    expect(f.shown()).toMatchObject({ hp: 8, ...alive });
    f.book();
    f.report();
    expect(f.shown()).toMatchObject({ hp: 8, ...alive });
  });

  it('counts nothing twice when an older report arrives late', () => {
    const f = fight();
    f.report();
    f.hurt('damage', 3);
    f.book();
    const late = f.said();
    f.hurt('damage', 2);
    f.hurt('temp', 4);
    expect(f.shown()).toMatchObject({ hp: 6, temp: 4 });
    // Sent before the last two were booked
    f.add(late, PLAYER);
    expect(f.shown()).toMatchObject({ hp: 6, temp: 4 });
    f.book();
    f.report();
    expect(f.shown()).toMatchObject({ hp: 6, temp: 4 });
    // The same old report once more says nothing new
    f.add(late, PLAYER);
    expect(f.shown()).toMatchObject({ hp: 6, temp: 4 });
    expect(f.bram().pendingHp).toBe(0);
  });

  it('keeps a corrected death when a report from before it arrives', () => {
    const f = deadBram();
    const late = f.said();
    f.hurt('revive', 5);
    f.add(late, PLAYER);
    expect(f.shown()).toMatchObject({ hp: 5, ...alive });
    f.add({ t: 'pcset', pid: 'bram', hp: 7 });
    f.hurt('damage', 1);
    f.add(late, PLAYER);
    expect(f.shown()).toMatchObject({ hp: 6, ...alive });
  });

  it('keeps the last report where public events are still locked', () => {
    const f = deadBram();
    f.hurt('revive', 4);
    const loaded = { events: f.events, authority };
    expect(shownState({ ...loaded, lockedPublic: 1 }).combatants[0].pc).toMatchObject({ hp: 0, dead: true });
    expect(shownState({ ...loaded, lockedPublic: 0 }).combatants[0].pc).toMatchObject({ hp: 4, dead: false });
  });

  it('takes what the player changed on the sheet from the report', () => {
    const f = fight();
    f.report();
    f.hurt('damage', 6);
    f.book();
    f.change((state) => setCurrentHp(state, limits, 9));
    f.report();
    f.hurt('damage', 2);
    expect(f.shown()).toMatchObject({ hp: 7 });
    f.book();
    f.report();
    expect(f.shown()).toMatchObject({ hp: 7 });
  });

  it('goes on from a new maximum the owner reported, also for a change taken back from before it', () => {
    const f = fight();
    f.report();
    const hit = f.hurt('damage', 5);
    f.book();
    f.report();
    // A new level: the damage stays, the maximum grows
    const grown = { hp: 14, hpMax: 19, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } };
    f.add({ t: 'pcstate', pid: 'bram', applied: hit, ...grown }, PLAYER);
    f.hurt('heal', 30);
    expect(f.shown()).toMatchObject({ hp: 19, hpMax: 19 });
    f.hurt('damage', 4);
    f.add({ t: 'pcundo', event: hit });
    expect(f.shown()).toMatchObject({ hp: 15, hpMax: 19 });
  });

  it('counts a Death Saving Throw at once and leaves death by Exhaustion', () => {
    const f = fight();
    f.report();
    f.hurt('damage', 11);
    expect(f.shown()).toMatchObject({ hp: 0, dying: true });
    f.add({ t: 'deathsave', pid: 'bram', die: 5 });
    expect(f.shown()?.deathSaves).toEqual({ successes: 0, failures: 1 });
    f.add({ t: 'pcstate', pid: 'bram', applied: 5, hp: 0, hpMax: 11, temp: 0, dying: false, dead: true, conditions: [], deathSaves: { successes: 0, failures: 0 } }, PLAYER);
    f.hurt('revive', 5);
    expect(f.shown()).toMatchObject({ hp: 5, dead: true });
    f.add({ t: 'pchp', pid: 'bram', change: 'revive', amount: 5, lower: true });
    expect(f.shown()).toMatchObject({ hp: 5, dead: false });
  });

  it('shows nothing while the player has never reported, and ignores what players may not do', () => {
    const f = fight();
    f.hurt('damage', 3);
    expect(f.shown()).toBeNull();
    f.book();
    f.report();
    f.add({ t: 'pchp', pid: 'bram', change: 'heal', amount: 3 }, PLAYER);
    expect(f.shown()).toMatchObject({ hp: 8 });
  });
});

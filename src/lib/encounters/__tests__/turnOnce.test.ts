/** Ending a turn counts once, whoever presses first (two DM roles at the same moment) */
import { describe, expect, it, vi } from 'vitest';
import { endTurn } from '../complications';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { DEFAULT_PURSUIT_RULES } from '../pursuitRules';
import { deriveState, type EncounterState } from '../state';
import { mayEndTurn, turnEndEvents } from '../turnEnd';

const turnEnd = (state: EncounterState): PublicEvent | null => endTurn(state)[0] ?? null;
const authority = { dmIds: new Set(['dm', 'second']), owners: new Map([['c1', 'player']]) };

/** A fight that grows like the stored one: every event gets the next number */
function fight() {
  const events: EncounterEvent[] = [];
  const state = () => deriveState(events, authority);
  const add = (event: PublicEvent | DmEvent | null, authorId = 'dm', scope: 'all' | 'gm' = 'all') => {
    if (event) events.push({ seq: events.length + 1, authorId, scope, createdAt: '2026-12-25T10:00:00Z', event });
    return state();
  };
  add({ t: 'start', title: 'Ambush' });
  add({
    t: 'join',
    combatants: [
      { pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: 'c1' },
      { pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster' },
      { pid: 'ogre', name: 'Ogre', side: 'enemies', kind: 'monster' },
    ],
  });
  add({ t: 'stats', entries: [{ pid: 'wolf', ac: 12, hpMax: 11, initMod: 1, resources: [{ key: 'howl', max: 3, reset: 'turn' }] }] }, 'dm', 'gm');
  add({ t: 'inits', rolls: [{ pid: 'mira', value: 18, dice: [18], mod: 0 }, { pid: 'wolf', value: 12, dice: [12], mod: 0 }, { pid: 'ogre', value: 5, dice: [5], mod: 0 }] });
  return { state, add };
}

describe('ending a turn', () => {
  it('names the turn it ends, 0 before the first one', () => {
    const { state, add } = fight();
    expect(turnEnd(state())).toEqual({ t: 'turn', pid: 'mira', round: 1, ends: 0 });
    const begun = add(turnEnd(state()));
    expect(turnEnd(begun)).toEqual({ t: 'turn', pid: 'wolf', round: 1, ends: begun.turnSeq });
  });

  it('never jumps back when an end arrives after others', () => {
    const { state, add } = fight();
    add(turnEnd(state()));
    const late = turnEnd(state());
    add(turnEnd(state()));
    add(turnEnd(state()));
    const after = add(late, 'second');
    expect([after.turn, after.round, after.turns.length]).toEqual(['ogre', 1, 3]);
  });

  it('begins the next turn once when two press at the same moment', () => {
    const { state, add } = fight();
    add(turnEnd(state()));
    const both = turnEnd(state());
    const once = add(both);
    // What the wolf spent on its turn stays spent
    add({ t: 'use', pid: 'wolf', key: 'howl', delta: 1 }, 'dm', 'gm');
    const twice = add(both, 'second');
    expect(twice.turnSeq).toBe(once.turnSeq);
    expect(twice.turns).toHaveLength(2);
    expect(twice.combatants.find((item) => item.pid === 'wolf')?.resources[0].spent).toBe(1);
  });

  it('also when a player and a DM role end the same turn', () => {
    const { state, add } = fight();
    add(turnEnd(state()));
    const both = turnEnd(state());
    const ended = add(both, 'player');
    expect(ended.turn).toBe('wolf');
    expect(add(both).turnSeq).toBe(ended.turnSeq);
  });

  it('starts the first round once', () => {
    const { state, add } = fight();
    const both = turnEnd(state());
    add(both);
    expect(add(both, 'second').turns).toHaveLength(1);
  });

  it('counts although the order changed since', () => {
    const { state, add } = fight();
    add(turnEnd(state()));
    const end = turnEnd(state());
    add({ t: 'order', pids: ['mira', 'ogre', 'wolf'] }, 'second');
    expect(add(end).turn).toBe('wolf');
  });

  it('leaves fights from before as they were', () => {
    const { add } = fight();
    add({ t: 'turn', pid: 'mira', round: 1 });
    add({ t: 'turn', pid: 'wolf', round: 1 });
    add({ t: 'turn', pid: 'ogre', round: 1 });
    expect(add({ t: 'turn', pid: 'wolf', round: 1 })).toMatchObject({ turn: 'wolf', round: 1 });
  });

  it('is read only with a whole number', () => {
    expect(parsePublicEvent({ t: 'turn', pid: 'wolf', round: 1, ends: 7 })).toEqual({ t: 'turn', pid: 'wolf', round: 1, ends: 7 });
    expect(parsePublicEvent({ t: 'turn', pid: 'wolf', round: 1 })).toEqual({ t: 'turn', pid: 'wolf', round: 1 });
    for (const ends of [-1, 1.5, '7', null]) expect(parsePublicEvent({ t: 'turn', pid: 'wolf', round: 1, ends })).toBeNull();
  });
});

describe('who may end a turn, in the fight and on a map', () => {
  const dm = { isDm: true, owns: () => false };
  const player = { isDm: false, owns: (item: { characterId?: string }) => item.characterId === 'c1' };

  it('is a DM role on every turn and a player on the own one', () => {
    const { state, add } = fight();
    // The lobby has no turn to end
    expect(mayEndTurn(state(), dm)).toBe(false);
    add(turnEnd(state()));
    expect([mayEndTurn(state(), dm), mayEndTurn(state(), player)]).toEqual([true, true]);
    add(turnEnd(state()));
    expect([mayEndTurn(state(), dm), mayEndTurn(state(), player)]).toEqual([true, false]);
    add({ t: 'end' });
    expect(mayEndTurn(state(), dm)).toBe(false);
  });

  it('sends the next turn to everyone and asks for hidden rolls only where a die is rolled', async () => {
    const { state } = fight();
    const never = vi.fn(async () => true);
    expect(await turnEndEvents(state(), never)).toEqual([{ scope: 'all', event: turnEnd(state()) }]);
    expect(never).not.toHaveBeenCalled();
  });

  it('never shows the die of a round when hidden rolls were switched on elsewhere', async () => {
    const { state, add } = fight();
    for (let turn = 0; turn < 3; turn++) add(turnEnd(state()));
    // The last turn of a round of a pursuit with surroundings
    const track = { closing: null, pursuits: [], runners: [], surroundings: 'town', rules: DEFAULT_PURSUIT_RULES, used: [] } as unknown as NonNullable<EncounterState['track']>;
    const last = { ...state(), track };
    expect(await turnEndEvents(last, async () => true)).toEqual([{ scope: 'all', event: { t: 'roundend', round: 1, hidden: true } }]);
    const open = await turnEndEvents(last, async () => false);
    expect(open.some(({ event }) => event.t === 'roundend' && event.hidden)).toBe(false);
    // Nothing is sent when nobody can say
    await expect(turnEndEvents(last, async () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
  });

  it('waits while a pursuit closes its round', () => {
    const { state, add } = fight();
    add(turnEnd(state()));
    const now = state();
    const track = { closing: null, pursuits: [], runners: [] } as unknown as NonNullable<EncounterState['track']>;
    expect(mayEndTurn({ ...now, track }, dm)).toBe(true);
    expect(mayEndTurn({ ...now, track: { ...track, closing: { tries: [] } as unknown as typeof track.closing } }, dm)).toBe(false);
  });
});

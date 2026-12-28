import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../../crypto/identity';
import { EncounterError } from '../../../encounters/client';
import { emptyState } from '../../../encounters/stateTypes';
import type { Figure, FigureOf } from '../figure';
import { loadFightsOver } from '../leftOver';
import { fightsBefore } from '../lineup';

const load = vi.hoisted(() => vi.fn());
vi.mock('../../../encounters/pastFights', () => ({ loadEndedEncounter: load }));
vi.mock('../../../encounters/openedFights', () => ({ stateOf: ({ state }: { state: unknown }) => state }));

const figure = (of: FigureOf): Figure => ({ id: 'a', of, x: 0, y: 0, size: 'medium', spot: 'b' });
const identity = {} as Identity;

describe('fights that left figures on a map', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));

  it('names every other fight once', () => {
    const of = (encounter: string): FigureOf => ({ kind: 'fighter', encounter, pid: 'g1' });
    expect(fightsBefore('now', [of('two'), of('now'), of('one'), of('two'), { kind: 'marker', name: 'Fass' } as const].map(figure))).toEqual(['one', 'two']);
  });

  it('counts only those that are over, also a deleted one', async () => {
    const odo = { pid: 'odo' };
    const gone = { pid: 'gone' };
    load.mockImplementation((_campaign: string, id: string) => {
      if (id === 'deleted') return Promise.reject(new EncounterError(404, 'gone'));
      if (id === 'offline') return Promise.reject(new EncounterError(500, 'failed'));
      return Promise.resolve({ ended: id === 'ended' ? { id } : null, state: { ...emptyState(), combatants: [odo], left: [gone] } });
    });
    const over = await loadFightsOver('campaign', ['deleted', 'ended', 'offline', 'paused'], identity);
    expect([...over]).toEqual([['deleted', []], ['ended', [odo, gone]]]);
  });
});

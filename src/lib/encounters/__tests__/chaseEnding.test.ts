import { describe, expect, it } from 'vitest';
import type { EncounterEvent, PublicEvent } from '../events';
import { DEFAULT_PURSUIT_RULES as rules, roundRules } from '../pursuitRules';
import { chaseEnding, endOptions, type EndChoice } from '../pursuitState';
import { deriveState } from '../state';

const DM = 'dm-user';
const authority = { dmIds: new Set([DM]), owners: new Map<string, string>() };
const state = (...events: PublicEvent[]) =>
  deriveState(
    events.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: DM, scope: 'all', createdAt: '2026-12-24T10:00:00Z', event })),
    authority,
  );

const pids = ['mira', 'tam', 'guard'];
const runner = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 3 });
/** Mira and Tam flee from a guard; no turn is over yet */
const chase: PublicEvent[] = [
  {
    t: 'join',
    combatants: [
      { pid: 'mira', name: 'Mira', side: 'players', kind: 'npc' },
      { pid: 'tam', name: 'Tam', side: 'players', kind: 'npc' },
      { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' },
    ],
  },
  { t: 'inits', rolls: pids.map((pid, index) => ({ pid, value: 18 - index, dice: [18 - index], mod: 0 })) },
  { t: 'pursuit', id: 'h1', quarry: ['mira', 'tam'], pursuers: ['guard'], runners: [runner('mira', 90), runner('tam', 90), runner('guard', 0)], rules: roundRules(rules) },
  { t: 'turn', pid: 'mira', round: 1 },
];
const placed = (pid: string, fate: 'escaped' | 'caught' | 'stopped'): PublicEvent => ({ t: 'place', places: [{ pid, fate }] });
/** How the pursuit ended for each quarry after these events */
const endings = (...events: PublicEvent[]) => {
  const end = state(...events).chaseMarks.at(-1);
  return end?.kind === 'end' ? Object.fromEntries(end.runners.filter(({ side }) => side === 'quarry').map(({ pid, fate }) => [pid, fate])) : null;
};

describe('ending a pursuit from a window that lags behind', () => {
  it('keeps the ends another window entered in the meantime', () => {
    const lagging = chaseEnding(state(...chase));
    expect(lagging).toEqual({ t: 'chaseoff' });
    expect(endings(...chase, placed('mira', 'escaped'), placed('tam', 'caught'), lagging)).toEqual({ mira: 'escaped', tam: 'caught' });
  });

  it('names only what was picked, open included', () => {
    const picked = chaseEnding(state(...chase, placed('mira', 'escaped')), new Map<string, EndChoice>([['mira', 'open']]));
    expect(picked).toEqual({ t: 'chaseoff', fates: [{ pid: 'mira', fate: 'open' }] });
    expect(endings(...chase, placed('mira', 'escaped'), placed('tam', 'caught'), picked)).toEqual({ mira: null, tam: 'caught' });
  });

  it('says how it stands for whoever has no stored end', () => {
    const alone = state(...chase, placed('tam', 'caught'), { t: 'place', places: [{ pid: 'guard', fate: 'gone' }] });
    expect(chaseEnding(alone)).toEqual({ t: 'chaseoff', fates: [{ pid: 'mira', fate: 'escaped' }] });
  });

  it('offers a stored end instead of calling it open, and keeps it unless something else is picked', () => {
    const turned = [...chase, placed('mira', 'stopped'), placed('tam', 'caught')];
    expect(endOptions(state(...turned), 'mira')).toEqual({ standing: 'stopped', options: ['escaped', 'caught', 'stopped'] });
    expect(endOptions(state(...turned), 'tam')).toEqual({ standing: 'caught', options: ['escaped', 'caught', 'open'] });
    expect(endOptions(state(...chase), 'mira')).toEqual({ standing: 'open', options: ['escaped', 'caught', 'open'] });
    expect(endings(...turned, chaseEnding(state(...turned)))).toEqual({ mira: 'stopped', tam: 'caught' });
  });

  it('names nobody without a pursuit', () => {
    expect(chaseEnding(state(chase[0]))).toEqual({ t: 'chaseoff' });
  });
});

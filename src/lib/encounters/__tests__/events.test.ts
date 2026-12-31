import { describe, expect, it } from 'vitest';
import { COMBATANTS_MAX, EVENT_BYTES_MAX, eventBytes, eventProblem, joinChunks, newPid, statsChunks, type JoinedCombatant, type StatsEntry } from '../events';
import { type OutgoingEvent } from '../client';
import { checkEvents, EventCheckError } from '../sending';
import { clip } from '../../validate';

const combatant = (name: string): JoinedCombatant => ({ pid: newPid(), name, side: 'enemies', kind: 'monster' });
const stats = (): StatsEntry => ({ pid: newPid(), ac: 15, hpMax: 52, initMod: 2, conSave: 3 });

describe('size cap of events', () => {
  it('keeps every stats chunk below the cap', () => {
    const entries = Array.from({ length: 120 }, stats);
    const chunks = statsChunks(entries);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toEqual(entries);
    for (const chunk of chunks) expect(eventBytes({ t: 'stats', entries: chunk })).toBeLessThanOrEqual(EVENT_BYTES_MAX);
  });

  it('splits a large join into events that each fit and parse', () => {
    const combatants = Array.from({ length: COMBATANTS_MAX }, (_, index) => combatant(`Cyrillic warrior Кощей Бессмертный ${index}`));
    expect(eventProblem({ t: 'join', combatants }, 'all')).toBe('too-large');
    const chunks = joinChunks(combatants);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toEqual(combatants);
    for (const chunk of chunks) expect(eventProblem({ t: 'join', combatants: chunk }, 'all')).toBeNull();
  });

  it('finds events readers would reject', () => {
    expect(eventProblem({ t: 'join', combatants: [combatant('Goblin ')] }, 'all')).toBe('invalid');
    expect(eventProblem({ t: 'brief', description: '字'.repeat(4000) }, 'all')).toBe('too-large');
    expect(eventProblem({ t: 'start', title: 'Ambush' }, 'all')).toBeNull();
  });
});

describe('checkEvents', () => {
  const join = (count: number): OutgoingEvent[] =>
    joinChunks(Array.from({ length: count }, (_, index) => combatant(`Goblin ${index + 1}`))).map((combatants) => ({ scope: 'all', event: { t: 'join', combatants } }));

  it('refuses more combatants than an encounter holds, counting those present', () => {
    expect(() => checkEvents(join(COMBATANTS_MAX))).not.toThrow();
    expect(() => checkEvents(join(COMBATANTS_MAX + 1))).toThrow(EventCheckError);
    expect(() => checkEvents(join(1), new Set(Array.from({ length: COMBATANTS_MAX }, (_, index) => `other${index}`)))).toThrow(expect.objectContaining({ problem: 'too-many' }));
  });

  it('refuses before anything is sent when one event is broken', () => {
    expect(() => checkEvents([{ scope: 'all', event: { t: 'start', title: 'Ambush' } }, { scope: 'all', event: { t: 'join', combatants: [combatant(' ')] } }])).toThrow(
      expect.objectContaining({ problem: 'invalid' }),
    );
  });
});

describe('clip', () => {
  it('never ends in whitespace after cutting', () => {
    expect(clip('  Bandit captain  ', 7)).toBe('Bandit');
    expect(clip('Wolf', 70)).toBe('Wolf');
    expect(clip('   ', 5)).toBe('');
  });
});

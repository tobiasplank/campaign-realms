import { describe, expect, it } from 'vitest';
import { characterIssues, isOnline, ONLINE_WINDOW_MS, sessionReadiness, type ReadinessRecord } from '../readiness';

const now = Date.parse('2026-12-16T20:00:00Z');
const record = (id: string, owner: string, extra: Partial<ReadinessRecord> = {}): ReadinessRecord => ({
  id,
  status: 'complete',
  owner: { id: owner },
  sections: { state: {} },
  ...extra,
});

describe('characterIssues', () => {
  it('names a draft alone', () => {
    expect(characterIssues(record('c', 'p', { status: 'draft' }), new Set(['c']), true)).toEqual(['draft']);
  });

  it('lists handover, approval and an unshared play state in order', () => {
    const item = record('c', 'p', { handoverPending: true, sections: {} });
    expect(characterIssues(item, new Set(['c']), true)).toEqual(['handover', 'approval', 'play-state']);
    // Players never see the play state as missing on their own line
    expect(characterIssues(item, new Set(['c']), false)).toEqual(['handover', 'approval']);
  });
});

describe('isOnline', () => {
  it('counts a heartbeat inside the window', () => {
    expect(isOnline(new Date(now - ONLINE_WINDOW_MS).toISOString(), now)).toBe(true);
    expect(isOnline(new Date(now - ONLINE_WINDOW_MS - 1000).toISOString(), now)).toBe(false);
    expect(isOnline(undefined, now)).toBe(false);
    expect(isOnline('not a date', now)).toBe(false);
  });
});

describe('sessionReadiness', () => {
  const members = [
    { id: 'dm', role: 'owner' as const },
    { id: 'a', role: 'player' as const },
    { id: 'b', role: 'player' as const },
    { id: 'g', role: 'guest' as const },
    { id: 'c', role: 'player' as const },
  ];

  it('leaves DM roles and guests out and picks the best character of a player', () => {
    const lines = sessionReadiness({
      members,
      records: [record('a1', 'a', { status: 'draft' }), record('a2', 'a'), record('r', 'dm', { reserve: true }), record('b1', 'b', { sections: {} })],
      unapproved: new Set(),
      presence: new Map([
        ['a', new Date(now - 1000).toISOString()],
        ['b', new Date(now - 1000).toISOString()],
      ]),
      dmView: true,
      now,
    });
    expect(lines.map((line) => line.userId)).toEqual(['a', 'b', 'c']);
    expect(lines[0]).toEqual({ userId: 'a', character: { id: 'a2', issues: [] }, online: true, lastSeen: new Date(now - 1000).toISOString(), ready: true });
    expect(lines[1]).toMatchObject({ character: { id: 'b1', issues: ['play-state'] }, ready: false });
    expect(lines[2]).toEqual({ userId: 'c', character: null, online: false, lastSeen: null, ready: false });
  });

  it('is ready without presence on a player\'s own line and never counts reserve characters', () => {
    const [line] = sessionReadiness({ members: [{ id: 'a', role: 'player' }], records: [record('a1', 'a')], unapproved: new Set(), presence: null, dmView: false, now });
    expect(line).toMatchObject({ online: null, ready: true });
    const [empty] = sessionReadiness({ members: [{ id: 'a', role: 'player' }], records: [record('a1', 'a', { reserve: true })], unapproved: new Set(), presence: null, dmView: false, now });
    expect(empty.character).toBeNull();
  });
});

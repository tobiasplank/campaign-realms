import { describe, expect, it } from 'vitest';
import { characterIssues, isOnline, ONLINE_WINDOW_MS, presenceOf, sessionReadiness, type ReadinessRecord } from '../readiness';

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

describe('presenceOf', () => {
  const at = (ago: number) => new Date(now - ago).toISOString();
  it('takes the later of heartbeat and open page, for members only, and the reader as here now', () => {
    const seen = presenceOf({
      members: ['dm', 'dm', 'heartbeat', 'sheet', 'never'],
      visits: [{ userId: 'dm', seenAt: at(9000) }, { userId: 'heartbeat', seenAt: at(1000) }, { userId: 'sheet', seenAt: at(8000) }, { userId: 'gone', seenAt: at(0) }],
      pages: new Map([['heartbeat', now - 5000], ['sheet', now - 2000], ['gone', now]]),
      reader: 'dm',
      now,
    });
    expect(seen).toEqual([{ userId: 'dm', seenAt: at(0) }, { userId: 'heartbeat', seenAt: at(1000) }, { userId: 'sheet', seenAt: at(2000) }]);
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
        ['dm', new Date(now).toISOString()],
      ]),
      dmView: true,
    });
    expect(lines.map((line) => line.userId)).toEqual(['a', 'b', 'c']);
    expect(lines[0]).toEqual({ userId: 'a', character: { id: 'a2', issues: [] }, online: true, lastSeen: new Date(now - 1000).toISOString(), ready: true });
    expect(lines[1]).toMatchObject({ character: { id: 'b1', issues: ['play-state'] }, ready: false });
    expect(lines[2]).toEqual({ userId: 'c', character: null, online: false, lastSeen: null, ready: false });
  });

  it('counts a DM role that plays a finished character of its own, but no guest who kept one', () => {
    const lines = sessionReadiness({ members, records: [record('d1', 'dm'), record('g1', 'g')], unapproved: new Set(), presence: new Map([['dm', new Date(now).toISOString()]]), dmView: true });
    expect(lines.map((line) => line.userId)).toEqual(['dm', 'a', 'b', 'c']);
    expect(lines[0]).toMatchObject({ character: { id: 'd1', issues: [] }, online: true, ready: true });
  });

  it('measures who is online by the answer, not by the clock of the device', () => {
    const online = (ago: number) =>
      sessionReadiness({ members: [{ id: 'a', role: 'player' }], records: [], unapproved: new Set(), dmView: true, presence: new Map([['dm', '2020-01-01T12:10:00Z'], ['a', new Date(Date.parse('2020-01-01T12:10:00Z') - ago).toISOString()]]) })[0].online;
    expect([online(0), online(60_000), online(180_000)]).toEqual([true, true, false]);
  });

  it('is ready without presence on a player\'s own line and never counts reserve characters', () => {
    const [line] = sessionReadiness({ members: [{ id: 'a', role: 'player' }], records: [record('a1', 'a')], unapproved: new Set(), presence: null, dmView: false });
    expect(line).toMatchObject({ online: null, ready: true });
    const [empty] = sessionReadiness({ members: [{ id: 'a', role: 'player' }], records: [record('a1', 'a', { reserve: true })], unapproved: new Set(), presence: null, dmView: false });
    expect(empty.character).toBeNull();
  });
});

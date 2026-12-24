import { describe, expect, it } from 'vitest';
import { attentionCount, groupLogEntries, logGroupTarget, type TargetContext } from '../dashboard';
import { parseLogAfter, type LogEntry } from '../logs';

const entry = (overrides: Partial<LogEntry>): LogEntry => ({
  id: crypto.randomUUID(),
  actorId: 'actor',
  subjectUserId: null,
  characterId: null,
  contentId: null,
  encounterId: null,
  category: 'character',
  severity: 'info',
  event: 'character.sheet_changed',
  createdAt: '2026-12-11T10:00:00.000Z',
  details: null,
  ...overrides,
});

const ctx: TargetContext = {
  campaignPublicId: 'y73hj5bsbn',
  isDm: true,
  characterPublicIds: new Map([
    ['c1', 'aaaaaaaaaa'],
    ['c2', 'bbbbbbbbbb'],
  ]),
  ownCharacterIds: new Set(['c2']),
};

describe('groupLogEntries', () => {
  it('bundles entries of one character and category, newest group first', () => {
    const groups = groupLogEntries([
      entry({ characterId: 'c1', createdAt: '2026-12-11T09:00:00.000Z' }),
      entry({ characterId: 'c1', createdAt: '2026-12-11T11:00:00.000Z', severity: 'warning' }),
      entry({ characterId: 'c2', createdAt: '2026-12-11T10:00:00.000Z' }),
      entry({ characterId: 'c1', category: 'party', event: 'party.accepted', createdAt: '2026-12-11T08:00:00.000Z' }),
    ]);
    expect(groups.map((group) => [group.characterId, group.category, group.entries.length])).toEqual([
      ['c1', 'character', 2],
      ['c2', 'character', 1],
      ['c1', 'party', 1],
    ]);
    expect(groups[0].severity).toBe('warning');
    expect(groups[0].latest).toBe('2026-12-11T11:00:00.000Z');
  });

  it('groups member events by the member they are about', () => {
    const groups = groupLogEntries([
      entry({ category: 'membership', event: 'member.joined', subjectUserId: 'u1' }),
      entry({ category: 'membership', event: 'member.role_changed', subjectUserId: 'u1' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].userId).toBe('u1');
  });
});

describe('logGroupTarget', () => {
  const group = (overrides: Partial<LogEntry>) => groupLogEntries([entry(overrides)])[0];

  it('leads DM roles to the approval view of other characters, proposals to the takeover', () => {
    expect(logGroupTarget(group({ characterId: 'c1' }), ctx)).toBe('/campaigns/y73hj5bsbn/characters/aaaaaaaaaa');
    expect(logGroupTarget(group({ characterId: 'c1', category: 'proposal', event: 'proposal.answered' }), ctx)).toBe('/campaigns/y73hj5bsbn/players/aaaaaaaaaa/review');
  });

  it('leads wiki rows to the entry, or to the codex for several entries', () => {
    const id = '01a2660c-ee12-7c36-958e-7175bd966121';
    const codexCtx = { ...ctx, codex: true };
    expect(logGroupTarget(group({ category: 'wiki', event: 'wiki.changed', contentId: id }), codexCtx)).toMatch(/^\/campaigns\/y73hj5bsbn\/codex\?entry=[0-9a-z]{10}$/);
    const several = groupLogEntries([
      entry({ category: 'wiki', event: 'wiki.changed', contentId: id }),
      entry({ category: 'wiki', event: 'wiki.commented', contentId: null }),
    ])[0];
    expect(logGroupTarget(several, codexCtx)).toBe('/campaigns/y73hj5bsbn/codex');
    expect(logGroupTarget(group({ category: 'wiki', event: 'wiki.changed', contentId: id }), ctx)).toBe('/campaigns/y73hj5bsbn/logs?player=actor');
  });

  it('leads encounter rows to the encounters page when the module is on', () => {
    const row = group({ category: 'encounter', event: 'encounter.started', encounterId: '01a2425b-785b-7000-8000-0000000000e1' });
    expect(logGroupTarget(row, { ...ctx, isDm: false, encounters: true })).toBe('/campaigns/y73hj5bsbn/encounters');
    expect(logGroupTarget(row, { ...ctx, isDm: false })).toBe('/campaigns/y73hj5bsbn/logs');
  });

  it('leads owners to their own sheet', () => {
    expect(logGroupTarget(group({ characterId: 'c2' }), ctx)).toBe('/characters/bbbbbbbbbb');
  });

  it('leads players to the campaign view of other characters', () => {
    expect(logGroupTarget(group({ characterId: 'c1' }), { ...ctx, isDm: false })).toBe('/campaigns/y73hj5bsbn/characters/aaaaaaaaaa');
  });

  it('falls back to the log, filtered to the member for DM roles', () => {
    expect(logGroupTarget(group({ category: 'membership', event: 'member.joined', subjectUserId: 'u1' }), ctx)).toBe('/campaigns/y73hj5bsbn/logs?player=u1');
    expect(logGroupTarget(group({ characterId: 'gone' }), { ...ctx, isDm: false })).toBe('/campaigns/y73hj5bsbn/logs');
  });
});

describe('attentionCount', () => {
  it('adds every open item', () => {
    const at = '2026-12-11T10:00:00.000Z';
    expect(
      attentionCount(
        { partyRequests: [{ partyId: 'p', characterId: 'c', createdAt: at }], itemRequests: [{ characterId: 'c', createdAt: at }], unapproved: [{ characterId: 'c', publicId: 'x', at }], proposals: [] },
        2,
      ),
    ).toBe(5);
  });
});

describe('parseLogAfter', () => {
  it('accepts ISO timestamps and normalises them', () => {
    expect(parseLogAfter('2026-12-11T10:00:00+01:00')).toBe('2026-12-11T09:00:00.000Z');
    expect(parseLogAfter('2026-12-11T10:00:00.123456Z')).toBe('2026-12-11T10:00:00.123Z');
  });

  it('rejects anything else', () => {
    expect(parseLogAfter('yesterday')).toBeNull();
    expect(parseLogAfter('2026-12-11')).toBeNull();
    expect(parseLogAfter("2026-12-11T10:00:00Z' or 1=1")).toBeNull();
  });
});

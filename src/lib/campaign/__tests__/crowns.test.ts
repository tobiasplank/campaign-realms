// The crowns as the member list reads them (plan documentation/20261221_plan_next_stage/03_roles.md, section 4)
import { describe, expect, it } from 'vitest';
import { parseWire } from '../../api/wire';
import { crownNotice, crownsWire, formatDeadline, requestDay, type Crowns } from '../crowns';

const request = { requesterId: 'lena', kind: 'dm' as const, absentDays: 30, askedAt: '2026-12-22T10:00:00Z', dueAt: '2026-12-29T22:59:00Z' };
const crowns = (change: Partial<Crowns> = {}): Crowns => ({ ownerId: 'jonas', deputyId: null, absentDays: 0, mayAsk: null, request: null, ...change });

describe('crownsWire', () => {
  it('reads what the database answers', () => {
    expect(parseWire(crownsWire, crowns({ request }))).toEqual(crowns({ request }));
    expect(parseWire(crownsWire, crowns({ absentDays: null }))).toEqual(crowns({ absentDays: null }));
  });

  it('rejects anything else', () => {
    expect(parseWire(crownsWire, { ...crowns(), email: 'x' })).toBeNull();
    expect(parseWire(crownsWire, { ...crowns(), mayAsk: 'owner' })).toBeNull();
    expect(parseWire(crownsWire, { ...crowns(), request: { ...request, kind: 'king' } })).toBeNull();
    expect(parseWire(crownsWire, { ...crowns(), absentDays: 1.5 })).toBeNull();
  });
});

describe('crownNotice', () => {
  it('stays quiet while the owner is there', () => {
    expect(crownNotice(crowns({ absentDays: 13, deputyId: 'lena' }), 'tarek')).toBeNull();
    expect(crownNotice(crowns({ absentDays: 29 }), 'tarek')).toBeNull();
  });

  it('offers the request to whoever may ask', () => {
    expect(crownNotice(crowns({ absentDays: 30, mayAsk: 'dm' }), 'lena')).toEqual({ kind: 'away', days: 30, by: 'dm', ask: true });
    expect(crownNotice(crowns({ absentDays: 14, deputyId: 'lena', mayAsk: 'deputy' }), 'lena')).toEqual({ kind: 'away', days: 14, by: 'deputy', ask: true });
  });

  it('tells other DMs that the silver crown can take over', () => {
    expect(crownNotice(crowns({ absentDays: 14, deputyId: 'lena' }), 'tarek')).toEqual({ kind: 'away', days: 14, by: 'deputy', ask: false });
  });

  it('shows a running request to everyone with their part in it', () => {
    const running = crowns({ request });
    expect(crownNotice(running, 'lena')).toMatchObject({ kind: 'running', mine: true, answer: false });
    expect(crownNotice(running, 'tarek')).toMatchObject({ kind: 'running', mine: false, answer: false });
    expect(crownNotice(running, 'jonas')).toMatchObject({ kind: 'running', mine: false, answer: true });
  });

  it('shows members who are no DMs nothing', () => {
    expect(crownNotice(crowns({ absentDays: null }), 'pia')).toBeNull();
  });
});

describe('deadlines', () => {
  it('counts the days of a request', () => {
    const at = (hours: number) => Date.parse(request.askedAt) + hours * 3_600_000;
    expect(requestDay(request, at(-1))).toEqual({ day: 1, of: 7 });
    expect(requestDay(request, at(23))).toEqual({ day: 1, of: 7 });
    expect(requestDay(request, at(25))).toEqual({ day: 2, of: 7 });
    expect(requestDay(request, at(24 * 9))).toEqual({ day: 7, of: 7 });
    expect(requestDay({ ...request, kind: 'deputy' }, at(49))).toEqual({ day: 3, of: 3 });
  });

  it('names the last day to answer', () => {
    expect(formatDeadline(request.dueAt, 'de')).toBe('29. Dezember 2026');
    expect(formatDeadline(request.dueAt, 'en')).toBe('December 29, 2026');
  });
});

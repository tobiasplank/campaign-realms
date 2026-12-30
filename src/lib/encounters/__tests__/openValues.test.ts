/**
 * Values nobody took over when the next fight starts: handed over by
 * themselves, except where the sheet may hold them already.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { emptyPlayState, type CharacterPlayState } from '../../play/state';
import type { EncounterEvent } from '../events';
import { fightResult } from '../result';

const at = (hour: number) => `2026-12-26T${String(hour).padStart(2, '0')}:00:00Z`;
const HERO = 'hero';
const server = vi.hoisted(() => ({
  fights: [] as { id: string; startedAt: string; endedAt: string; tracked: boolean }[],
  missing: new Map<string, string[]>(),
  storedAt: '',
  locked: 0,
  handed: [] as string[],
  opened: [] as string[],
  refuse: false,
  left: null as boolean | null,
}));
const sheet = vi.hoisted(() => ({ play: null as unknown }));

const events: EncounterEvent[] = [
  { t: 'join', combatants: [{ pid: 'h', name: 'Hero', side: 'players', kind: 'pc', characterId: HERO }] } as const,
  { t: 'pchp', pid: 'h', change: 'damage', amount: 5 } as const,
].map((event, index) => ({ seq: index + 1, authorId: 'dm', scope: 'all', createdAt: at(18), event: event as EncounterEvent['event'] }) as EncounterEvent);
const authority = { dmIds: new Set(['dm']), owners: new Map([[HERO, 'player']]) };

vi.mock('../pastFights', async (original) => ({
  ...(await original<object>()),
  loadPastFights: async () => ({ fights: server.fights, unconfirmed: [...server.missing.keys()] }),
  loadBookings: async (_campaign: string, id: string) => ({ tracked: true, lastSeq: 2, bookings: (server.missing.get(id) ?? []).map((characterId) => ({ characterId, state: 'missing' })), stored: [{ characterId: HERO, at: server.storedAt }] }),
  loadEndedEncounter: async (_campaign: string, id: string) => {
    server.opened.push(id);
    const leave = { seq: 3, authorId: 'dm', scope: 'all', createdAt: at(18), event: { t: 'leave', pid: 'h', ...(server.left ? { owed: true } : {}) } } as EncounterEvent;
    return { events: server.left === null ? events : [...events, leave], authority, locked: server.locked };
  },
  handOverResult: async (_campaign: string, id: string, characterId: string) => {
    if (server.refuse) throw new Error('taken over already');
    server.handed.push(`${id}:${characterId}`);
  },
}));
vi.mock('../../characters/client', async (original) => ({ ...(await original<object>()), fetchCampaignRecords: async () => [{ id: HERO, sections: {}, owner: { signingKeys: null } }] }));
vi.mock('../../characters/sharing', async (original) => ({
  ...(await original<object>()),
  openGrantedSection: async (_id: string, section: string) => ({ ok: true, value: section === 'card' ? { name: 'Hero' } : sheet.play, handle: { key: new Uint8Array(32), keyVersion: 1, revision: 4 } }),
}));
const limits = vi.hoisted(() => ({ maxHp: 20, conModifier: 0, slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] }));
vi.mock('../initiative', () => ({ loadCharacterSheets: async () => new Map([[HERO, { sheet: {}, content: {}, revision: 4 }]]) }));
vi.mock('../../play/state', async (original) => ({ ...(await original<object>()), playLimits: (_sheet: unknown, _content: unknown, sheet: number) => ({ ...limits, sheet }) }));

import { changedSince, handOverOpenValues, loadPeople } from '../openValues';

const input = { campaignId: 'c', keys: {} as CampaignKeys, identity: {} as Identity, sources: [] };
const fight = (id: string, hour: number) => ({ id, startedAt: at(hour), endedAt: at(hour + 1), tracked: true });

beforeEach(() => {
  Object.assign(server, { fights: [fight('new', 20), fight('old', 17)], missing: new Map([['new', [HERO]]]), storedAt: at(12), locked: 0, handed: [], opened: [], refuse: false, left: null });
  sheet.play = emptyPlayState();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('open values when the next fight starts', () => {
  it('go to the sheets without a question, the oldest fight first', async () => {
    server.missing = new Map([['new', [HERO]], ['old', [HERO]]]);
    expect(await handOverOpenValues(input)).toBeNull();
    expect(server.handed).toEqual(['old:hero', 'new:hero']);
  });

  it('count the damage of a sheet that lost hit points since on its new maximum', async () => {
    sheet.play = { ...emptyPlayState(), damage: 25, trackers: { maxHp: 30, sheet: 3 } };
    expect((await loadPeople(input, fight('new', 20), [HERO])).get(HERO)?.values?.result).toMatchObject({ now: { hp: 5 }, hpMax: 20 });
  });

  it('go to the sheet of a character that was taken out of the fight, unless that was before its damage counted', async () => {
    server.left = true;
    expect(await handOverOpenValues(input)).toBeNull();
    expect(server.handed).toEqual(['new:hero']);
    Object.assign(server, { left: false, handed: [] });
    expect(await handOverOpenValues(input)).toBeNull();
    expect(server.handed).toEqual([]);
  });

  it('are asked about when the sheet was stored since', async () => {
    server.storedAt = at(22);
    expect(await handOverOpenValues(input)).toMatchObject({ fight: { id: 'new' }, characterIds: [HERO] });
    expect(server.handed).toEqual([]);
  });

  it('wait for an earlier fight that has to be looked at', async () => {
    // Stored after the old fight and before the new one
    server.missing = new Map([['new', [HERO]], ['old', [HERO]]]);
    server.storedAt = at(19);
    expect(await handOverOpenValues(input)).toMatchObject({ fight: { id: 'new' } });
    expect([server.handed, server.opened]).toEqual([[], ['new']]);
  });

  it('stay open when the fight can be read here only in part', async () => {
    server.locked = 1;
    expect(await handOverOpenValues(input)).toBeNull();
    expect(server.handed).toEqual([]);
  });

  it('stay as they are when the own device was faster', async () => {
    server.refuse = true;
    expect(await handOverOpenValues(input)).toBeNull();
  });

  it('are nothing to look for when everybody has them', async () => {
    server.missing = new Map();
    await handOverOpenValues(input);
    expect(server.opened).toEqual([]);
  });
});

describe('whether a sheet changed since the fight', () => {
  const result = (state: CharacterPlayState) => fightResult(state, limits, 'new', events, authority, HERO);
  const played = fight('new', 20);

  it('counts what was stored during it only for a device that booked nothing', () => {
    const during = '2026-12-26T20:30:00Z';
    expect(changedSince(result(emptyPlayState()), played, during)).toBe(true);
    expect(changedSince(result({ ...emptyPlayState(), encounter: { id: 'new', seq: 1 } }), played, during)).toBe(false);
    expect(changedSince(result(emptyPlayState()), played, at(19))).toBe(false);
  });

  it('does not matter where the fight changes nothing any more', () => {
    expect(changedSince(result({ ...emptyPlayState(), damage: 5, encounter: { id: 'new', seq: 2 } }), played, at(23))).toBe(false);
  });

  it('is assumed when nobody knows when it was stored', () => {
    expect(changedSince(result(emptyPlayState()), played, undefined)).toBe(true);
  });
});

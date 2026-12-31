/**
 * Rolls a DM role asks for, shown on several pages at once with the real
 * hooks: each is rolled once, and what is done or withdrawn goes everywhere.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayRequestBody, StoredPlayRequest } from '../../../lib/play/requests';
import type { Roller } from '../useRoller';
import AskedRolls, { SETTLE_MS } from '../AskedRolls';
import RollAskDialog from '../RollAskDialog';
import { useAskedRolls } from '../useAskedRolls';
import { en } from '../../../i18n/en';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
const server = vi.hoisted(() => ({ requests: [] as StoredPlayRequest[], bodies: new Map<string, PlayRequestBody>(), signal: () => {}, down: false }));
const ui = vi.hoisted(() => ({ occupied: false, hints: new Map<string, { message: string; run: () => void }>(), said: [] as string[], closed: new Set<string>() }));

vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
const announced = vi.hoisted(() => [] as unknown[]);
vi.mock('../RollStream', () => ({ useRollStream: () => (roll: unknown) => void announced.push(roll) }));
vi.mock('../RollAskDialog', () => ({ default: () => null }));
vi.mock('../../../lib/ui/occupied', () => ({ isOccupied: () => ui.occupied }));
vi.mock('../../../lib/campaign/closedOffers', () => ({ closedOffers: () => ui.closed, rememberClosed: (_user: string, id: string) => void ui.closed.add(id) }));
vi.mock('../../../lib/ui/toast', () => ({
  showToast: (message: string) => void ui.said.push(message),
  showLastingToast: (message: string, action: { run: () => void }, _tone: string, topic: string) => void ui.hints.set(topic, { message, run: action.run }),
  dismissToast: (topic: string) => void ui.hints.delete(topic),
}));
vi.mock('../../../lib/realtime/useRealtime', () => ({ useRealtime: (_campaign: unknown, _tables: unknown, reload: () => void) => void (server.signal = reload) }));
vi.mock('../../../lib/play/requests', async (original) => ({
  ...(await original<object>()),
  fetchPlayRequests: async () => {
    if (server.down) throw new Error('down');
    return [...server.requests];
  },
  openPlayRequest: async (_key: unknown, _character: unknown, _version: unknown, stored: StoredPlayRequest) => server.bodies.get(stored.id) ?? null,
  takeRollRequest: async (_character: string, id: string) => {
    if (server.down) throw new Error('down');
    const there = server.requests.some((item) => item.id === id);
    server.requests = server.requests.filter((item) => item.id !== id);
    return there;
  },
}));

const link = { campaignId: 'c', characterId: 'bram' };
const stateKey = { key: new Uint8Array(32), keyVersion: 1 };
const rolled: string[] = [];
const healed: number[] = [];
/** Request ids and skills the rolls named */
const answered: unknown[] = [];
const skills: unknown[] = [];
const roller = { d20: (...[, label, , , skill, use]: unknown[]) => void (rolled.push(String(label)), skills.push(skill), answered.push((use as { ask?: string } | undefined)?.ask)), formula: (_kind: string, label: string) => (rolled.push(label), { total: 7 }) } as unknown as Roller;
type Shown = Parameters<typeof RollAskDialog>[0];
let dialog: Shown | null = null;
const render = () =>
  page.render(() => {
    const { asks, take } = useAskedRolls({ link, stateKey, enabled: true });
    const element = AskedRolls({ userId: 'u', asks, onTake: take, roller, onHeal: (amount) => void healed.push(amount), character: null, dictionary: en }) as { type: unknown; props: Shown } | null;
    dialog = element?.type === RollAskDialog ? element.props : null;
  });
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await vi.advanceTimersByTimeAsync(1);
    render();
  }
};
const ask = (id: string, roll: Extract<PlayRequestBody, { kind: 'roll' }>['roll'] = { type: 'd20', kind: 'check', label: id, modifier: 2 }) => {
  server.requests.push({ id, kind: 'roll', keyVersion: 1, iv: '', ciphertext: '', senderId: 'dm', createdAt: '' });
  server.bodies.set(id, { kind: 'roll', roll, at: 0 });
};
const signal = async () => {
  server.signal();
  render();
  await settle();
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.assign(server, { requests: [], down: false });
  server.bodies.clear();
  Object.assign(ui, { occupied: false, said: [] });
  ui.hints.clear();
  ui.closed.clear();
  rolled.length = healed.length = answered.length = skills.length = announced.length = 0;
  render();
  await settle();
});
afterEach(() => {
  page.reset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('rolls a DM role asks for', () => {
  it('open as a dialog, one after the other, and are rolled once', async () => {
    ask('Stealth');
    ask('Arcana');
    await signal();
    expect([dialog?.roll.label, dialog?.more, ui.hints.size]).toEqual(['Stealth', 1, 0]);
    dialog?.onRoll();
    await settle();
    expect([rolled, dialog?.roll.label, server.requests.map(({ id }) => id)]).toEqual([['Stealth'], 'Arcana', ['Arcana']]);
    expect(answered).toEqual(['Stealth']);
  });

  it('name their skill, so Advantage from a trait on it counts', async () => {
    ask('Heimlichkeit', { type: 'd20', kind: 'skill', label: 'Heimlichkeit', modifier: 5, ability: 'dex', skill: 'stealth' });
    await signal();
    dialog?.onRoll();
    await settle();
    expect(skills).toEqual(['stealth']);
  });

  it('are not rolled here when another window was faster', async () => {
    ask('Stealth');
    await signal();
    const late = dialog;
    server.requests = [];
    late?.onRoll();
    await settle();
    expect([rolled, dialog, ui.said]).toEqual([[], null, [en.asks.rollGone]]);
  });

  it('close when they are done or withdrawn elsewhere', async () => {
    ask('Stealth');
    await signal();
    server.requests = [];
    await signal();
    expect([dialog, ui.said]).toEqual([null, []]);
  });

  it('wait as a hint while the member is at something, and go with the request', async () => {
    ui.occupied = true;
    ask('Stealth');
    ask('Arcana');
    await signal();
    expect([dialog, ui.hints.get('roll:Stealth')?.message, ui.hints.size]).toEqual([null, 'The DM asks you for a roll: Stealth.', 2]);
    ui.hints.get('roll:Stealth')?.run();
    render();
    expect([dialog?.roll.label, dialog?.more, [...ui.hints.keys()]]).toEqual(['Stealth', 0, ['roll:Arcana']]);
    server.requests = server.requests.filter(({ id }) => id !== 'Arcana');
    await signal();
    expect(ui.hints.size).toBe(0);
  });

  it('are put aside by closing and gone by declining', async () => {
    ask('Stealth');
    await signal();
    dialog?.onClose();
    render();
    expect([dialog, ui.hints.size, server.requests.length]).toEqual([null, 1, 1]);
    ui.hints.get('roll:Stealth')?.run();
    render();
    dialog?.onDecline();
    await settle();
    expect([dialog, rolled, server.requests.length]).toEqual([null, [], 0]);
    expect(announced).toEqual([{ occasion: { kind: 'unrolled', label: 'Stealth' }, formula: '', dice: [], ask: 'Stealth' }]);
  });

  it('put aside, they only hint on the next page', async () => {
    ask('Stealth');
    await signal();
    dialog?.onClose();
    page.reset();
    ui.hints.clear();
    render();
    await settle();
    expect([dialog, [...ui.hints.keys()]]).toEqual([null, ['roll:Stealth']]);
    ui.hints.get('roll:Stealth')?.run();
    render();
    expect(dialog?.roll.label).toBe('Stealth');
  });

  it('take no click meant for the one before that went elsewhere', async () => {
    ask('Stealth');
    ask('Arcana');
    await signal();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    render();
    expect([dialog?.roll.label, dialog?.busy]).toEqual(['Stealth', false]);
    server.requests = server.requests.filter(({ id }) => id !== 'Stealth');
    await signal();
    expect([dialog?.roll.label, dialog?.busy]).toEqual(['Arcana', true]);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    render();
    expect(dialog?.busy).toBe(false);
  });

  it('stay when the server does not answer', async () => {
    ask('Stealth');
    await signal();
    server.down = true;
    dialog?.onRoll();
    await settle();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    render();
    expect([rolled, dialog?.roll.label, dialog?.busy, ui.said]).toEqual([[], 'Stealth', false, [en.asks.rollFailed]]);
  });

  it('heal with the total where the DM used a potion', async () => {
    ask('Potion', { type: 'formula', kind: 'dice', label: 'Potion', formula: '2d4+2', then: 'heal' });
    await signal();
    dialog?.onRoll();
    await settle();
    expect(healed).toEqual([7]);
  });
});

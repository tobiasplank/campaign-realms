// The supply rules of an open page: from the server's HTML, then as the campaign changes them
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RealtimeListener } from '../../realtime/client';

const net = vi.hoisted(() => ({ answer: {} as unknown, listeners: new Set<unknown>() }));
vi.mock('../../realtime/client', () => ({
  subscribeRealtime: (_campaign: string, listener: RealtimeListener) => {
    net.listeners.add(listener);
    return () => net.listeners.delete(listener);
  },
}));
vi.mock('../../api/client', () => ({ fetchWire: async (_url: string, _init: unknown, parser: (value: unknown) => unknown) => parser(net.answer) }));

const open = async (dataset: Record<string, string>) => {
  vi.resetModules();
  vi.stubGlobal('document', { documentElement: { dataset } });
  return import('../supplyRulesPage');
};

beforeEach(() => net.listeners.clear());
afterEach(() => vi.unstubAllGlobals());

it('starts with what the page says; outside campaigns everything counts', async () => {
  expect((await open({})).pageSupplies()).toEqual({ ammunition: true, food: true });
  expect((await open({ suppliesOf: 'c', suppliesOff: 'food' })).pageSupplies()).toEqual({ ammunition: true, food: false });
});

it('hears of a change once for all readers and stops with the last', async () => {
  const page = await open({ suppliesOf: 'c' });
  const read = vi.fn();
  const stops = [page.onSuppliesChange(read), page.onSuppliesChange(() => undefined)];
  expect(net.listeners.size).toBe(1);
  net.answer = { supplies: { ammunition: false, food: true } };
  for (const listener of net.listeners) (listener as RealtimeListener).onChange(null);
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  expect(page.pageSupplies()).toEqual({ ammunition: false, food: true });
  stops.forEach((stop) => stop());
  expect(net.listeners.size).toBe(0);
});

it('keeps the same answer while nothing changed, and another campaign never changes the page', async () => {
  const page = await open({ suppliesOf: 'c', suppliesOff: 'food' });
  const before = page.pageSupplies();
  net.answer = { supplies: { ammunition: true, food: false } };
  await page.loadSupplies('c');
  net.answer = { supplies: { ammunition: false, food: false } };
  expect(await page.loadSupplies('other')).toEqual({ ammunition: false, food: false });
  expect(page.pageSupplies()).toBe(before);
});

it('counts everything while the server does not know the rules', async () => {
  const page = await open({ suppliesOf: 'c' });
  net.answer = { rules: {} };
  expect(await page.loadSupplies('c')).toEqual({ ammunition: true, food: true });
});

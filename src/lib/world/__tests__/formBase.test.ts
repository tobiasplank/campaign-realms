import { beforeEach, describe, expect, it, vi } from 'vitest';
import { server, type Row } from './contentServer';

vi.mock('../../campaignContent/client', async () => (await import('./contentServer')).contentClient);
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { loadWorldNodes, saveWorldNode, type WorldNode } from '..';
import { ChangedMeanwhileError, formBase } from '../formBase';
import { ownWrite, ownWritesDone } from '../ownWrites';
import { reconcileWorldTies } from '../reconcileTies';
import { loadCharacterTies } from '../tieRows';
import { saveCharacterTies } from '../tieSaving';
import { NO_TIES, type Membership, type WorldTies } from '../ties';
import { characterNode } from '../views';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [GUILD, WATCH, SMITH, HERO] = [1, 2, 3, 4].map(id);
const DM_KEY = new Uint8Array(32).fill(7);
const keys = { keys: { dm: { key: DM_KEY, version: 1 }, campaign: { key: DM_KEY, version: 1 } } } as unknown as CampaignKeys;
const me = {} as Identity;
const entry = (nodeId: string, type: 'organization' | 'person', title: string) => saveWorldNode({ campaignId: 'c', id: nodeId, title, type, parentId: null, summary: '', visibility: 'party', wikiId: null }, null, keys, me);
const nodeOf = async (nodeId: string): Promise<WorldNode> => (await loadWorldNodes('c', keys, me)).find((node) => node.id === nodeId)!;
/** A form opened with `opened` stores it with other ties; `unheard`: its page doesn't know yet that somebody else did */
const save = async (opened: WorldNode, ties: Partial<WorldTies>, unheard = false) => {
  const { title, type, parentId, wikiId } = opened.payload;
  return saveWorldNode({ campaignId: 'c', title, type, parentId, wikiId, summary: '', visibility: 'party', ties: { ...(opened.ties ?? NO_TIES), ...ties } }, unheard ? opened : formBase(opened, await nodeOf(opened.id)), keys, me);
};
const openTies = () => JSON.stringify((server.rows as Row[]).filter((row) => row.kind === 'world_ties' && row.visibility !== 'gm').map((row) => row.payload));

beforeEach(async () => {
  Object.assign(server, { rows: [], writes: [], clock: 0, dm: true, fail: null });
  await entry(GUILD, 'organization', 'Guild');
  await entry(WATCH, 'organization', 'Watch');
  await entry(SMITH, 'person', 'Smith');
});

describe('two forms of the same entry', () => {
  it.each<[string, Membership[]]>([
    ['the first membership', []],
    ['one more membership', [{ id: WATCH, rank: 'Guard' }]],
  ])('refuse the older one after %s', async (_what, before) => {
    if (before.length > 0) await save(await nodeOf(SMITH), { member: before });
    const opened = await nodeOf(SMITH);
    await save(opened, { member: [...before, { id: GUILD }] });
    const written = server.writes.length;
    await expect(save(opened, { member: [{ id: WATCH, rank: 'Captain' }] })).rejects.toThrow(ChangedMeanwhileError);
    expect(server.writes).toHaveLength(written);
    await expect(save(opened, { member: [{ id: WATCH, rank: 'Captain' }] }, true)).rejects.toMatchObject({ status: 409 });
    expect((await nodeOf(SMITH)).ties?.member.map((member) => member.id)).toContain(GUILD);
  });

  it('refuse the older one after something was kept for DM roles', async () => {
    await save(await nodeOf(SMITH), { member: [{ id: GUILD }, { id: WATCH }] });
    const opened = await nodeOf(SMITH);
    await save(opened, { member: [{ id: GUILD, secret: true }, { id: WATCH }] });
    const older = { member: [{ id: GUILD }, { id: WATCH, rank: 'Captain' }] };
    await expect(save(opened, older)).rejects.toThrow(ChangedMeanwhileError);
    await expect(save(opened, older, true)).rejects.toMatchObject({ status: 409 });
    expect((await nodeOf(SMITH)).ties?.member.find((member) => member.id === GUILD)?.secret).toBe(true);
    expect(openTies()).not.toContain(GUILD);
  });

  it('go on after the automat stored the same in other rows', async () => {
    await save(await nodeOf(SMITH), { member: [{ id: GUILD }, { id: WATCH }] });
    const opened = await nodeOf(SMITH);
    const guild = await nodeOf(GUILD);
    await saveWorldNode({ campaignId: 'c', title: 'Guild', type: 'organization', parentId: null, summary: '', wikiId: null, visibility: 'gm' }, guild, keys, me);
    await reconcileWorldTies('c', keys, me);
    await save(opened, { member: [{ id: GUILD }, { id: WATCH, rank: 'Captain' }] });
    expect((await nodeOf(SMITH)).ties?.member.find((member) => member.id === WATCH)?.rank).toBe('Captain');
  });

  it('refuse the older one of a character as well', async () => {
    const character = async () => {
      const stored = (await loadCharacterTies('c', keys, me)).get(HERO);
      return characterNode({ id: HERO, name: 'Hero', placeId: null, ties: stored?.ties ?? NO_TIES, ...(stored ? { rows: stored.rows } : {}) });
    };
    const change = async (opened: WorldNode, member: Membership[], unheard = false) => saveCharacterTies('c', HERO, { ...NO_TIES, member }, (unheard ? opened : formBase(opened, await character())).tieRows, () => 'party', keys, me);
    const empty = await character();
    await change(empty, [{ id: GUILD }]);
    await expect(change(empty, [{ id: WATCH }])).rejects.toThrow(ChangedMeanwhileError);
    await expect(change(empty, [{ id: WATCH }], true)).rejects.toMatchObject({ status: 409 });
    const opened = await character();
    await change(opened, [{ id: GUILD, secret: true }]);
    await expect(change(opened, [{ id: GUILD, rank: 'Voice' }])).rejects.toThrow(ChangedMeanwhileError);
    await expect(change(opened, [{ id: GUILD, rank: 'Voice' }], true)).rejects.toMatchObject({ status: 409 });
    expect((await character()).ties?.member).toEqual([{ id: GUILD, secret: true }]);
  });
});

it('the automat waits until this page has stored everything', async () => {
  const order: string[] = [];
  let finish = () => {};
  const work = ownWrite(() => new Promise<void>((resolve) => (finish = resolve))).then(() => order.push('stored'));
  const waiting = ownWritesDone().then(() => order.push('automat'));
  await Promise.resolve();
  expect(order).toEqual([]);
  finish();
  await Promise.all([work, waiting]);
  expect(order).toEqual(['stored', 'automat']);
  await expect(ownWrite(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
  await ownWritesDone();
});

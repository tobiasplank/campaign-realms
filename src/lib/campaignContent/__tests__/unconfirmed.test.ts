/**
 * Rules content of a member who deleted their account and for which no DM
 * stands: views that show it get it, nothing else may use it (plan
 * documentation/20261225_plan_account_deletion.md, section 9).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { FormerMark } from '../../crypto/formerMembers';
import type { Identity } from '../../crypto/identity';
import { loadCampaignLibrary } from '../library';
import { emptyRulesetManifest } from '../payload';

const rows = vi.hoisted((): { list: { id: string; kind: string; former?: unknown }[] } => ({ list: [] }));
vi.mock('../client', async (original) => ({
  ...(await original<typeof import('../client')>()),
  fetchCampaignContent: async () => rows.list.map((row) => ({ ...row, visibility: 'party', updatedAt: '', rekeyRequired: false, grants: [] })),
  openCampaignContent: async (_kinds: unknown, record: { id: string; kind: string; former?: unknown }) => ({
    ok: true,
    rollback: false,
    value: { kind: record.kind, payload: record.kind === 'ruleset' ? emptyRulesetManifest() : {} },
    handle: { id: record.id, ...(record.former ? { former: record.former } : {}) },
  }),
}));

const open: FormerMark = { state: 'unconfirmed', by: '' };
const vouched: FormerMark = { state: 'vouched', by: 'Max' };
const load = (toRead?: boolean) => loadCampaignLibrary('campaign', {} as CampaignKeys, {} as Identity, { toRead });

describe('rules content nobody stands for', () => {
  beforeEach(() => {
    rows.list = [{ id: 'spell', kind: 'spell', former: open }, { id: 'item', kind: 'item', former: vouched }, { id: 'feat', kind: 'feat' }];
  });

  it('is named, but not among the entries that count', async () => {
    const library = await load();
    expect(library.entries.map((entry) => entry.id)).toEqual(['item', 'feat']);
    expect(library.unreadable).toEqual([{ id: 'spell', kind: 'spell', reason: 'unconfirmed' }]);
  });

  it('is there for the views that show it', async () => {
    const library = await load(true);
    expect(library.entries.map((entry) => entry.id)).toEqual(['spell', 'item', 'feat']);
    expect(library.unreadable).toEqual([]);
  });

  it('never sets the rules of the campaign', async () => {
    rows.list.push({ id: 'rules', kind: 'ruleset', former: open });
    await expect(load()).rejects.toMatchObject({ code: 'ruleset-unreadable' });
    expect((await load(true)).ruleset.handle?.id).toBe('rules');
  });
});

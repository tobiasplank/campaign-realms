/**
 * Failed reads of characters and fights are errors, never "there is none".
 */
import { readFileSync, readdirSync } from 'node:fs';
import type { APIContext, APIRoute, AstroGlobal } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as campaignCharacters } from '../../../pages/api/campaigns/[id]/characters';
import { GET as fights } from '../../../pages/api/campaigns/[id]/encounters';
import { GET as dashboard } from '../../../pages/api/campaigns/[id]/dashboard';
import { GET as sessions } from '../../../pages/api/campaigns/[id]/sessions';
import { GET as content } from '../../../pages/api/campaigns/[id]/content/index';
import { GET as revisions } from '../../../pages/api/campaigns/[id]/content/[contentId]/revisions';
import { GET as logs } from '../../../pages/api/campaigns/[id]/logs/index';
import { GET as messages } from '../../../pages/api/campaigns/[id]/messages';
import { GET as proposals } from '../../../pages/api/campaigns/[id]/proposals';
import { GET as recipients } from '../../../pages/api/campaigns/[id]/unlock-recipients';
import { GET as npcs } from '../../../pages/api/campaigns/[id]/npcs/index';
import { GET as approvals } from '../../../pages/api/characters/[id]/approvals';
import { GET as ownCharacters } from '../../../pages/api/characters';
import { memberPage } from '../../campaignContent/pages';
import { countPlayerAttention } from '../../campaign/players';
import { loadRunningSession } from '../../campaign/runningSession';
import { loadCatalogCampaigns } from '../../catalog/server';
import { createSupabaseServerClient } from '../../supabase';
import { pageRead, partRead, readCampaignSheet, readCheckpoints, readForEditing, readJoinedCampaign, readOwnCharacter, readOwnSheet, readTakeover } from '../pages';
import { approvalState } from '../sharing';
import { loadCampaignPlayers, type ServerClient } from '../server';

const ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const PUBLIC = 'abcdefghjk';
const db = vi.hoisted(() => ({ failing: '', once: false, campaign: '' as string | null }));

vi.mock('../../supabase', () => {
  const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  const character = { id, public_id: 'abcdefghjk', owner_id: 'member', status: 'complete', key_version: 1, campaign_id: id, rekey_required: false, ruleset: 'srd-5.2.1', updated_at: '2026-12-26T00:00:00Z', reserve_campaign_id: null, handover_from: null, created_at: '2026-12-26T00:00:00Z', npc: { revealed: true, controller_id: null, controller_can_play: false, combat: 'none', updated_at: '2026-12-26T00:00:00Z' } };
  const rows: Record<string, unknown[]> = {
    campaigns: [{ id, public_id: 'abcdefghjk', owner_id: 'member', deputy_owner_id: null }],
    campaign_members: [{ user_id: 'member', role: 'dm' }],
    characters: [character],
    campaign_messages: [{ id, sender_id: 'member' }],
    campaign_logs: [{ id, actor_id: 'member', subject_user_id: null, category: 'character', severity: 'info', event: 'character.left' }],
    campaign_content: [{ id, author_id: 'member' }],
    campaign_content_revisions: [{ revision: 1, author_id: 'member' }],
    campaign_sessions: [{ id, started_at: '2026-12-26T00:00:00Z', planned_end_at: null, plan_folder_id: null }],
    character_checkpoints: [{ id, reason: 'manual', created_at: '2026-12-26T00:00:00Z' }],
  };
  const query = (name: string) => {
    const answer = (one: boolean) => {
      if (db.failing === name) {
        if (db.once) db.failing = '';
        return { data: null, error: { code: '57014' } };
      }
      const found = name === 'characters' ? [{ ...character, campaign_id: db.campaign }] : (rows[name] ?? []);
      return { data: one ? (found[0] ?? null) : found, error: null };
    };
    const chain: Record<string, unknown> = {};
    for (const step of ['select', 'eq', 'in', 'gte', 'gt', 'order', 'limit', 'range', 'is', 'not', 'or', 'neq']) chain[step] = () => chain;
    chain.maybeSingle = async () => answer(true);
    chain.then = (done: (value: unknown) => unknown) => Promise.resolve(answer(false)).then(done);
    return chain;
  };
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'member' } } }) }, from: query, rpc: async () => ({ data: [], error: null }) };
  return { createSupabaseServerClient: () => client, createSupabaseServiceClient: () => client };
});

async function call(route: APIRoute, search: string) {
  const url = new URL(`https://realm.example/api${search}`);
  const response = await route({ locals: { locale: 'en' }, params: { id: ID, contentId: ID }, url } as unknown as APIContext);
  return { status: response.status, body: await response.json() };
}

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  db.failing = '';
  db.once = false;
  db.campaign = ID;
  log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('loading characters', () => {
  const reads: [string, APIRoute, string, string[]][] = [
    ['the own ones', ownCharacters, '', ['characters', 'character_sections', 'character_key_grants']],
    ['those of a campaign', campaignCharacters, '', ['campaigns', 'campaign_members', 'characters', 'character_sections', 'character_key_grants', 'profiles']],
    ['the players', campaignCharacters, '?players=1', ['characters', 'character_sections', 'profiles']],
    ['one for the review', campaignCharacters, '?character=abcdefghjk', ['characters', 'character_sections', 'character_approvals']],
    ['a proposal', proposals, `?character=${ID}`, ['characters', 'character_proposals', 'profiles']],
    ['who gets keys', recipients, '', ['campaigns', 'campaign_members', 'characters', 'campaign_party_members', 'profiles']],
    ['the NPCs', npcs, '', ['characters', 'campaign_members', 'campaigns', 'profiles', 'character_sections', 'character_key_grants']],
    ['the approvals', approvals, '', ['character_approvals']],
    ['the running session', sessions, '', ['campaign_members', 'campaign_sessions']],
    ['the start page', dashboard, '', ['campaigns', 'campaign_members', 'campaign_party_members', 'characters', 'campaign_inventory_entries']],
    ['the content', content, '', ['campaign_content', 'campaign_content_key_grants', 'profiles']],
    ['the older versions', revisions, '', ['campaign_content_revisions', 'profiles']],
    ['the messages', messages, '', ['campaign_messages']],
    ['the log', logs, `?player=${ID}`, ['campaign_members', 'characters', 'campaign_logs']],
    ['the fight', fights, '', ['campaign_encounters', 'campaign_members', 'characters']],
  ];

  it.each(reads)('answers %s when everything was read', async (_name, route, search) => {
    const { status, body } = await call(route, search);
    expect([status, body.success]).toEqual([200, true]);
    expect(log).not.toHaveBeenCalled();
  });

  it.each(reads.flatMap(([name, route, search, tables]) => tables.map((table) => [name, table, route, search] as const)))('is an error for %s when %s can’t be read', async (_name, table, route, search) => {
    db.failing = table;
    const { status, body } = await call(route, search);
    expect([status, body.success]).toEqual([500, false]);
    expect(log).toHaveBeenCalled();
  });
});

/** What only names something never stands in the way of what can be read */
describe('names that could not be read', () => {
  it('leaves the messages readable', async () => {
    db.failing = 'profiles';
    const { status, body } = await call(messages, '?type=chat');
    expect([status, body.messages.map((message: { senderName: string }) => message.senderName)]).toEqual([200, ['']]);
    expect(log).toHaveBeenCalled();
  });

  it('leaves the log readable', async () => {
    db.failing = 'profiles';
    const { status, body } = await call(logs, '');
    expect([status, body.entries.length, body.people]).toEqual([200, 1, {}]);
    expect(log).toHaveBeenCalled();
  });

  it('opens the page without the part', async () => {
    db.failing = 'profiles';
    const client = createSupabaseServerClient({} as APIContext);
    expect(await partRead(() => loadCampaignPlayers(client, ID))).toBeNull();
    await expect(partRead(() => Promise.reject(new Error('other')))).rejects.toThrow('other');
  });

  it.each(['index', 'codex', 'journal', 'shops', 'quests', 'documents', 'maps', 'logs', 'settings'])('opens the campaign page %s without the players', (page) => {
    const source = readFileSync(new URL(`../../../pages/campaigns/[publicId]/${page}.astro`, import.meta.url), 'utf8');
    expect(source).not.toContain('pageRead(');
    expect(source).toContain("<Unread players title={t('unread.players')} />");
  });
});

/** Nobody is said to wait for an approval, and nobody to have one */
describe('approvals that could not be read', () => {
  it.each([['', 'others'], ['?players=1', 'records']])('opens the lists without them (%s)', async (search, list) => {
    db.failing = 'character_approvals';
    const { status, body } = await call(campaignCharacters, search);
    const entry = search ? body[list][0] : body;
    expect([status, entry.approvalsUnread]).toEqual([200, true]);
    expect(log).toHaveBeenCalled();
  });

  it('are neither missing nor given', async () => {
    const target = { characterId: ID, campaignId: ID, ruleset: 'srd-5.2.1', ownerId: 'member', approvals: [] };
    expect((await approvalState(target, new Uint8Array(1))).kind).toBe('pending');
    expect((await approvalState({ ...target, approvalsUnread: true }, new Uint8Array(1))).kind).toBe('unread');
  });
});

/** A page that could not read everything says so; it never shows a sheet as damaged, locked or gone */
describe('the pages of a character', () => {
  const joined = ['characters', 'character_sections', 'character_key_grants', 'campaigns'];
  const shared = [...joined, 'campaign_members', 'character_approvals', 'profiles'];
  const pages: [string, (client: ServerClient) => Promise<unknown>, string[], (string | null)?][] = [
    ['the own sheet', (client) => readOwnSheet(client, 'member', PUBLIC), [...joined, 'campaign_members', 'character_approvals']],
    ['the level up', (client) => readOwnCharacter(client, 'member', PUBLIC), joined],
    ['the checkpoints', (client) => readCheckpoints(client, 'member', PUBLIC), [...joined, 'character_checkpoints', 'character_checkpoint_sections']],
    ['editing', (client) => readForEditing(client, 'member', PUBLIC, null), joined],
    ['editing a draft of a campaign', (client) => readForEditing(client, 'member', PUBLIC, PUBLIC), [...joined, 'campaign_members'], null],
    ['joining a campaign', (client) => readJoinedCampaign(client, PUBLIC), ['campaigns']],
    ['the sheet in the campaign', (client) => readCampaignSheet(client, 'member', PUBLIC, PUBLIC), shared],
    ['the take-over', (client) => readTakeover(client, ID, PUBLIC), shared.filter((table) => table !== 'campaign_members')],
  ];
  const load = async (read: (client: ServerClient) => Promise<unknown>, campaign: string | null = ID) => {
    db.campaign = campaign;
    const response = { status: 200 };
    const client = createSupabaseServerClient({} as APIContext);
    return { found: await pageRead({ response } as Parameters<typeof pageRead>[0], () => read(client)), status: response.status };
  };

  it.each(pages)('shows %s when everything was read', async (_name, read, _tables, campaign) => {
    const { found, status } = await load(read, campaign);
    expect([status, found?.value !== null && found !== null]).toEqual([200, true]);
    expect(log).not.toHaveBeenCalled();
  });

  it.each(pages.flatMap(([name, read, tables, campaign]) => tables.map((table) => [name, table, read, campaign] as const)))('says that %s could not be loaded when %s can’t be read', async (_name, table, read, campaign) => {
    db.failing = table;
    expect(await load(read, campaign)).toEqual({ found: null, status: 503 });
    expect(log).toHaveBeenCalled();
  });

  it.each(['characters/[publicId]/index', 'characters/[publicId]/checkpoints', 'characters/[publicId]/conform', 'characters/[publicId]/edit', 'characters/[publicId]/level-up', 'campaigns/[publicId]/characters/[characterId]', 'campaigns/[publicId]/players/[characterId]/review'])('%s reads characters only this way', (page) => {
    const source = readFileSync(new URL(`../../../pages/${page}.astro`, import.meta.url), 'utf8');
    expect(source).toContain('pageRead(Astro');
    expect(source).toContain('<SheetUnread />');
    expect(source).not.toMatch(/\bload(?:Own|Campaign)Characters\b|\bloadCheckpoints\b|\bloadApprovals\b/);
  });
});

/** A campaign page never sends a member away because the campaign or the role could not be read */
describe('the pages of a campaign', () => {
  const open = async () => {
    const sent: string[] = [];
    const go = (kind: string) => (path: string) => {
      sent.push(`${kind} ${path}`);
      return new Response(null);
    };
    const page = await memberPage({ params: { publicId: PUBLIC }, locals: { locale: 'en' }, url: new URL('https://realm.example/'), redirect: go('redirect'), rewrite: go('rewrite') } as unknown as AstroGlobal);
    return { page, sent };
  };

  it('opens for a member', async () => {
    const { page, sent } = await open();
    expect([page instanceof Response, sent]).toEqual([false, []]);
  });

  it.each(['campaigns', 'campaign_members'])('says so when %s can’t be read', async (table) => {
    db.failing = table;
    expect((await open()).sent).toEqual(['rewrite /unavailable']);
    expect(log).toHaveBeenCalled();
  });

  it('asks a second time for the running session', async () => {
    const client = createSupabaseServerClient({} as APIContext);
    db.failing = 'campaign_sessions';
    db.once = true;
    expect((await loadRunningSession(client, ID))?.id).toBe(ID);
    db.failing = 'campaign_sessions';
    db.once = false;
    expect(await loadRunningSession(client, ID)).toBeNull();
    expect(log).toHaveBeenCalled();
  });

  it.each(['campaign_party_members', 'campaign_inventory_entries', 'characters', 'campaign_members'])('never counts what waits without %s', async (table) => {
    db.failing = table;
    await expect(countPlayerAttention(createSupabaseServerClient({} as APIContext), ID)).rejects.toThrow();
  });

  it.each(['campaign_members', 'campaigns'])('never makes a shorter catalog without %s', async (table) => {
    db.failing = table;
    await expect(loadCatalogCampaigns(createSupabaseServerClient({} as APIContext), 'member')).rejects.toThrow();
  });
});

/** Loads that may refuse are run by `pageRead`, or by `partRead` where the page opens without them */
it('no page loads characters without saying when that failed', () => {
  const folder = new URL('../../../', import.meta.url);
  const files = ['pages', 'components', 'layouts'].flatMap((name) => readdirSync(new URL(name, folder), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.astro')).map((file) => `${name}/${file}`));
  const loads = /\b(?:loadCampaignPlayers|loadOwnCharacters|loadCampaignCharacters|loadCampaignCharacterLists|loadWizardCampaign|loadCatalogCampaigns)\(/;
  const using = files.map((file) => ({ file, source: readFileSync(new URL(file, folder), 'utf8') })).filter(({ source }) => loads.test(source));
  expect(using.length).toBeGreaterThan(15);
  expect(using.filter(({ source }) => !/\b(?:pageRead\(Astro|partRead\()/.test(source) || !/<(?:Sheet)?Unread\b|\/unavailable/.test(source)).map(({ file }) => file)).toEqual([]);
});

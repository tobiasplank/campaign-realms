/**
 * A start whose first events the server refuses (full storage) leaves no
 * running, empty encounter behind and passes the reason on.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import { objectWith } from '../../validate';
import { EncounterError, type OutgoingEvent } from '../client';
import { IncompleteStartError, launchEncounter } from '../sending';

const CAMPAIGN = '01a2425b-785b-7000-8000-0000000000c1';
const FIGHT = '01a2425b-785b-7000-8000-0000000000a1';
const FULL = 'The text storage is full.';
const keys: CampaignKeys = { keys: { campaign: { version: 1, key: new Uint8Array(32).fill(1) }, dm: null } } as unknown as CampaignKeys;
const events: OutgoingEvent[] = [
  { scope: 'all', event: { t: 'start', title: 'Bandits' } },
  { scope: 'all', event: { t: 'brief', description: 'A camp' } },
];

const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Answers each action in turn; `appends` holds the status of each sent event */
function server(appends: number[], discard = 200): string[] {
  const actions: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const body = objectWith(JSON.parse(String(init.body)), ['action', 'characterIds', 'encounterId', 'scope', 'keyVersion', 'iv', 'ciphertext']);
    const action = String(body?.action);
    actions.push(action);
    if (action === 'start') return answer(200, { success: true, id: FIGHT });
    if (action === 'discard') expect(body?.encounterId).toBe(FIGHT);
    const status = action === 'append' ? (appends.shift() ?? 200) : discard;
    return status === 200 ? answer(200, { success: true, ...(action === 'append' ? { seq: actions.length } : {}) }) : answer(status, { success: false, error: FULL });
  });
  return actions;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('launchEncounter', () => {
  it('keeps an encounter whose events all arrive', async () => {
    const actions = server([200, 200]);
    await launchEncounter(CAMPAIGN, keys, events);
    expect(actions).toEqual(['start', 'append', 'append']);
  });

  it.each([[[413]], [[200, 413]]])('removes the encounter when an event is refused (%j)', async (appends) => {
    const sent = appends.length;
    const actions = server([...appends]);
    const failed = await launchEncounter(CAMPAIGN, keys, events).catch((err: unknown) => err);
    expect(failed).toBeInstanceOf(EncounterError);
    expect(failed).toMatchObject({ status: 413, shown: FULL });
    expect(actions).toEqual(['start', ...Array.from({ length: sent }, () => 'append'), 'discard']);
  });

  it('says so when the encounter could not be removed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    server([413], 500);
    const failed = await launchEncounter(CAMPAIGN, keys, events).catch((err: unknown) => err);
    expect(failed).toBeInstanceOf(IncompleteStartError);
    expect(failed).toMatchObject({ reason: { shown: FULL } });
  });
});

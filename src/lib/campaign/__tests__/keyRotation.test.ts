/** A due rotation the server refuses must not lock the Dungeon Master out (finding A2-P-12), and no copy of a key is ever deleted */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { campaignKeyCheck, deriveDmKeypair, generateCampaignKey, wrapCampaignKey } from '../../crypto/campaignKeys';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import type { Identity } from '../../crypto/identity';
import { changedKeys, ensureCampaignKeys, forgetCampaignKeys } from '../keys';
import { replaceLostDmKey, restartCampaignKeys } from '../lostKeys';

vi.mock('../inventoryRewrap', () => ({ rewrapInventoryForDm: async () => 0 }));

const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';
const USER = '0193a1b2-0000-7000-8000-0000000000aa';
const pair = generateHybridKeypair();
const identity = { userId: USER, publicKeys: serializePublicKeys(pair), privateKeys: serializePrivateKeys(pair) } as unknown as Identity;

async function keyState() {
  const [campaignKey, dmKey] = [generateCampaignKey(), generateCampaignKey()];
  const campaign = { campaignId: CAMPAIGN, keyKind: 'campaign' as const, keyVersion: 1 };
  const dm = { campaignId: CAMPAIGN, keyKind: 'dm' as const, keyVersion: 1 };
  return {
    campaignId: CAMPAIGN,
    isDm: true,
    rotation: { campaign: true, dm: false },
    grants: [],
    contentGrants: [],
    versions: { campaign: 1, dm: 1 },
    checks: { campaign: await campaignKeyCheck(campaignKey, campaign), dm: await campaignKeyCheck(dmKey, dm) },
    dmPublicKeys: (await deriveDmKeypair(dmKey, CAMPAIGN, 1)).publicKeys,
    own: { campaign: await wrapCampaignKey(campaignKey, campaign, USER, identity.publicKeys), dm: await wrapCampaignKey(dmKey, dm, USER, identity.publicKeys) },
    recipients: [],
  };
}

afterEach(() => {
  forgetCampaignKeys();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a due key rotation', () => {
  it('keeps the campaign open with the current keys when the server refuses it', async () => {
    const state = await keyState();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const posts: unknown[] = [];
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => {
      if (init?.method !== 'POST') return Response.json({ success: true, state });
      posts.push(init.body);
      return Response.json({ success: false, error: 'refused' }, { status: 400 });
    });
    const keys = await ensureCampaignKeys(CAMPAIGN, identity);
    expect(posts).toHaveLength(1);
    expect(keys.keys.campaign?.version).toBe(1);
    expect(keys.keys.dm?.version).toBe(1);
    expect(keys.rotated).toEqual([]);
    expect(log).toHaveBeenCalledWith('[campaign-keys] Rotation failed:', 400);
  });
});

describe('keys the server refuses to take', () => {
  const refuse = () => Response.json({ success: false, error: 'refused' }, { status: 403 });
  const { x25519PublicKey, mlkemPublicKey } = serializePublicKeys(pair);
  const waiting = (count: number) => Array.from({ length: count }, (_, index) => ({ userId: `0193a1b2-0000-7000-8000-${String(index).padStart(12, '0')}`, keyKind: 'campaign', keyVersion: 1, publicKeys: { x25519PublicKey, mlkemPublicKey } }));

  /** The state with members waiting for the key; the server answers the writes in this order */
  async function open(count: number, answers: (() => Response | Promise<Response>)[], due = false) {
    const state = { ...(await keyState()), rotation: { campaign: due, dm: false }, recipients: waiting(count) };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => (init?.method === 'POST' ? answers.shift()!() : Response.json({ success: true, state })));
    return ensureCampaignKeys(CAMPAIGN, identity);
  }

  it('keeps the campaign open and says so when a key can’t be handed on', async () => {
    const keys = await open(1, [refuse]);
    expect([keys.keys.campaign?.version, keys.dmKeypair !== null, keys.waiting, keys.delivered, keys.handoverFailed]).toEqual([1, true, [], 0, true]);
  });

  it('counts what was handed on before', async () => {
    const keys = await open(60, [() => Response.json({ success: true }), refuse]);
    expect([keys.delivered, keys.handoverFailed]).toEqual([50, true]);
  });

  it('says so too when a due key can’t be replaced', async () => {
    const keys = await open(0, [refuse], true);
    expect([keys.keys.campaign?.version, keys.rotated, keys.handoverFailed]).toEqual([1, [], true]);
  });

  it('keeps the campaign open after every kind of failure', async () => {
    const status = (code: number) => () => Response.json({ success: false }, { status: code });
    for (const answer of [status(500), status(413), status(429), () => Promise.reject(new TypeError('offline'))]) {
      const keys = await open(1, [answer]);
      expect([keys.keys.campaign?.version, keys.delivered, keys.handoverFailed]).toEqual([1, 0, true]);
      forgetCampaignKeys();
    }
  });

  it('keeps the campaign open when the connection breaks while the key changes', async () => {
    const offline = () => Promise.reject(new TypeError('offline'));
    const keys = await open(0, [offline, offline, offline], true);
    expect([keys.keys.campaign?.version, keys.waiting, keys.rotated, keys.handoverFailed]).toEqual([1, [], [], true]);
  });

  it('also when the state can’t be read again afterwards', async () => {
    const state = { ...(await keyState()), rotation: { campaign: true, dm: false } };
    let reads = 0;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => {
      if (init?.method !== 'POST' && reads++ === 0) return Response.json({ success: true, state });
      throw new TypeError('offline');
    });
    const keys = await ensureCampaignKeys(CAMPAIGN, identity);
    expect([keys.keys.campaign?.version, keys.handoverFailed]).toEqual([1, true]);
  });

  it('says nothing when the second try gets through', async () => {
    const keys = await open(0, [() => Promise.reject(new TypeError('offline')), () => Response.json({ success: true })], true);
    expect([keys.rotated, keys.handoverFailed]).toEqual([['campaign'], false]);
  });

  it('leaves it to the next run when somebody changed the key meanwhile', async () => {
    const keys = await open(1, [() => Response.json({ success: false }, { status: 409 })]);
    expect([keys.keys.campaign?.version, keys.handoverFailed]).toEqual([1, false]);
  });
});

describe('a copy that does not open', () => {
  it('stays on the server, also when the keys of the page are the wrong ones, and is told', async () => {
    // The only Dungeon Master: a lost copy would lose the campaign
    const state = { ...(await keyState()), rotation: { campaign: false, dm: true }, contentGrants: [{ id: USER, contentId: CAMPAIGN, keyVersion: 1, recipientKind: 'campaign_gm', wrappedKey: 'x' }] };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const methods: string[] = [];
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => {
      methods.push(init?.method ?? 'GET');
      return Response.json({ success: true, state, heldByOthers: [] });
    });
    const other = generateHybridKeypair();
    const wrong = [
      { ...identity, userId: '0193a1b2-0000-7000-8000-0000000000bb' },
      { ...identity, publicKeys: serializePublicKeys(other), privateKeys: serializePrivateKeys(other) },
    ] as unknown as Identity[];
    for (const mine of wrong) {
      const keys = await ensureCampaignKeys(CAMPAIGN, mine);
      expect([keys.keys, keys.broken, keys.waiting]).toEqual([{}, ['campaign', 'dm'], ['campaign', 'dm']]);
      forgetCampaignKeys();
    }
    expect(new Set(methods)).toEqual(new Set(['GET']));
    expect((await ensureCampaignKeys(CAMPAIGN, identity)).keys.dm?.version).toBe(1);
  });
});

describe('keys the member lacks', () => {
  /** Answers GET with the state, notes what is posted and lets the state follow */
  function serve(answer: { state: Awaited<ReturnType<typeof keyState>>; heldByOthers?: string[]; dmKeyGone?: boolean }, onPost: (body: Record<string, unknown>) => object = () => ({})) {
    const posts: Record<string, unknown>[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => {
      if (init?.method !== 'POST') return Response.json({ success: true, ...answer });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push(body);
      return Response.json({ success: true, ...onPost(body) });
    });
    return posts;
  }
  const without = async (rotation = { campaign: false, dm: false }) => ({ ...(await keyState()), rotation, own: { campaign: null, dm: null } }) as unknown as Awaited<ReturnType<typeof keyState>>;

  it('are lost only when the server says that nobody else holds them', async () => {
    const state = await without();
    for (const [heldByOthers, lost] of [
      [['campaign', 'dm'], []],
      [['campaign'], ['dm']],
      [[], ['campaign', 'dm']],
      [undefined, []],
    ] as const) {
      serve({ state, ...(heldByOthers ? { heldByOthers: [...heldByOthers] } : {}) });
      const keys = await ensureCampaignKeys(CAMPAIGN, identity);
      expect([keys.waiting, keys.lost]).toEqual([['campaign', 'dm'], lost]);
      forgetCampaignKeys();
    }
  });

  it('are told as gone when the DM key went with a deleted account', async () => {
    serve({ state: await without(), heldByOthers: ['campaign'], dmKeyGone: true });
    const keys = await ensureCampaignKeys(CAMPAIGN, identity);
    expect([keys.waiting, keys.lost, keys.gone]).toEqual([['campaign', 'dm'], [], ['dm']]);
  });

  it('are made anew after a take-over for the DM key alone, and only when nobody else has it', async () => {
    const state = await without();
    for (const [heldByOthers, sent] of [
      [[], [['replace-lost', 'dm', 1]]],
      [['campaign'], [['replace-lost', 'dm', 1]]],
      [['dm'], []],
      [undefined, []],
    ] as const) {
      const posts = serve({ state, ...(heldByOthers ? { heldByOthers: [...heldByOthers] } : {}) }, () => ({ keyVersion: 2 }));
      expect(await replaceLostDmKey(CAMPAIGN, identity)).toBe(sent.length > 0);
      expect(posts.map((body) => [body.action, body.keyKind, body.fromVersion])).toEqual(sent);
    }
    // An own copy that does not open may still be saved
    const posts = serve({ state: { ...(await keyState()), rotation: { campaign: false, dm: false } }, heldByOthers: [] });
    expect([await replaceLostDmKey(CAMPAIGN, identity), posts]).toEqual([false, []]);
  });

  it('stay as they are after a take-over when the server knows of another copy', async () => {
    const state = await without();
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => (init?.method === 'POST' ? Response.json({ success: false, error: 'x' }, { status: 409 }) : Response.json({ success: true, state, heldByOthers: [] })));
    expect(await replaceLostDmKey(CAMPAIGN, identity)).toBe(false);
  });

  it('are never replaced by themselves, also when nothing has to be re-wrapped', async () => {
    const posts = serve({ state: await without({ campaign: true, dm: true }), heldByOthers: [] });
    expect((await ensureCampaignKeys(CAMPAIGN, identity)).rotated).toEqual([]);
    expect(posts).toEqual([]);
  });

  it('are asked for again when the own copy does not open and somebody can deliver one', async () => {
    const other = generateHybridKeypair();
    const wrong = { ...identity, publicKeys: serializePublicKeys(other), privateKeys: serializePrivateKeys(other) } as unknown as Identity;
    const state = { ...(await keyState()), rotation: { campaign: false, dm: false } };
    const posts = serve({ state, heldByOthers: ['campaign'] }, () => ({ setAside: true }));
    const keys = await ensureCampaignKeys(CAMPAIGN, wrong);
    expect(posts).toEqual([{ action: 'set-aside', keyKind: 'campaign' }]);
    expect([keys.waiting, keys.broken, keys.lost]).toEqual([['campaign', 'dm'], ['dm'], []]);
  });

  it('are only waited for when the own copy does not open and the server does not say who else holds them', async () => {
    const other = generateHybridKeypair();
    const wrong = { ...identity, publicKeys: serializePublicKeys(other), privateKeys: serializePrivateKeys(other) } as unknown as Identity;
    const posts = serve({ state: { ...(await keyState()), rotation: { campaign: false, dm: false } } });
    const keys = await ensureCampaignKeys(CAMPAIGN, wrong);
    expect([keys.waiting, keys.broken, keys.held, keys.lost, posts]).toEqual([['campaign', 'dm'], [], [], [], []]);
  });

  it('are told as held by others when the server sets no further copy aside', async () => {
    const other = generateHybridKeypair();
    const wrong = { ...identity, publicKeys: serializePublicKeys(other), privateKeys: serializePrivateKeys(other) } as unknown as Identity;
    serve({ state: { ...(await keyState()), rotation: { campaign: false, dm: false } }, heldByOthers: ['dm'] }, () => ({ setAside: false }));
    const keys = await ensureCampaignKeys(CAMPAIGN, wrong);
    expect([keys.waiting, keys.broken, keys.held, keys.lost]).toEqual([['campaign', 'dm'], ['campaign'], ['dm'], []]);
  });

  it('start over on request, only for the kind nobody holds, and re-wrap nothing', async () => {
    const state = await keyState();
    const answer = { state: { ...state, rotation: { campaign: false, dm: false }, own: { ...state.own, dm: null } } as unknown as typeof state, heldByOthers: [] as string[] };
    const posts = serve(answer, (body) => {
      const { keyCheck, wrappedKey, dmPublicKeys } = body as { keyCheck: string; wrappedKey: string; dmPublicKeys: typeof state.dmPublicKeys };
      Object.assign(answer.state, { versions: { campaign: 1, dm: 2 }, checks: { ...state.checks, dm: keyCheck }, dmPublicKeys, own: { ...state.own, dm: wrappedKey } });
      return { keyVersion: 2 };
    });
    await restartCampaignKeys(CAMPAIGN, identity);
    expect(posts.map((body) => [body.action, body.keyKind, body.fromVersion, 'rewrapped' in body, 'rewrappedContent' in body])).toEqual([['restart', 'dm', 1, false, false]]);
    const keys = await ensureCampaignKeys(CAMPAIGN, identity);
    expect([keys.keys.dm?.version, keys.lost]).toEqual([2, []]);
  });

  it('start over on request when the only copy does not open, never while others hold the key or the server does not say', async () => {
    const other = generateHybridKeypair();
    const wrong = { ...identity, publicKeys: serializePublicKeys(other), privateKeys: serializePrivateKeys(other) } as unknown as Identity;
    const state = { ...(await keyState()), rotation: { campaign: false, dm: false } };
    for (const [heldByOthers, restarted] of [
      [['campaign'], ['dm']],
      [['campaign', 'dm'], []],
      [undefined, []],
    ] as const) {
      const posts = serve({ state, ...(heldByOthers ? { heldByOthers: [...heldByOthers] } : {}) }, (body) => (body.action === 'restart' ? { keyVersion: 2 } : { setAside: true }));
      const done = restartCampaignKeys(CAMPAIGN, wrong);
      await (heldByOthers ? done : expect(done).rejects.toThrow());
      expect(posts.filter((body) => body.action === 'restart').map((body) => body.keyKind)).toEqual(restarted);
      forgetCampaignKeys();
    }
  });
});

it('asks the server again for keys that a form still holds, and says when they were replaced', async () => {
  const quiet = { campaign: false, dm: false };
  let state = { ...(await keyState()), rotation: quiet };
  vi.stubGlobal('fetch', async () => Response.json({ success: true, state }));
  const before = await ensureCampaignKeys(CAMPAIGN, identity);
  expect(await changedKeys(before, identity)).toBeNull();
  const key = generateCampaignKey();
  const ctx = { campaignId: CAMPAIGN, keyKind: 'campaign' as const, keyVersion: 2 };
  state = { ...state, versions: { campaign: 2, dm: 1 }, checks: { ...state.checks, campaign: await campaignKeyCheck(key, ctx) }, own: { ...state.own, campaign: await wrapCampaignKey(key, ctx, USER, identity.publicKeys) } };
  expect((await changedKeys(before, identity))?.keys.campaign?.version).toBe(2);
});

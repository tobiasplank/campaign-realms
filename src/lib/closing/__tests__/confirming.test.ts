/** Confirming what former members signed: the browser's part and the server's, against rows as the database lists them */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '../../crypto/encoding';
import { base64ToBytea } from '../../characters/wire';
import { sealContent } from '../../crypto/campaignContent';
import { generateContentKey } from '../../crypto/campaignContent';
import { sealInventoryChange } from '../../crypto/inventory';
import { generateRawAesKey } from '../../crypto/aes';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import type { ServiceClient } from '../../storage/media';
import { confirmationsFor, vouchersFor, vouchFor } from '../confirm';
import { checkFormerRows, confirmRows } from '../origins';
import { formerRowsOf, formerRowWire, parseOriginInputs, type FormerRow } from '../rows';

const person = (id: string) => {
  const pair = generateSigningKeypair();
  return { id, secret: serializeSigningPrivateKeys(pair), open: serializeSigningPublicKeys(pair) };
};
const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [lea, max, eve] = [person(id(1)), person(id(2)), person(id(3))];
const [CAMPAIGN, ARTICLE, GIVEN, TAKEN, TRADE, ANNA, BEN] = [10, 11, 12, 13, 14, 15, 16].map(id);
const EMPTY = { section: null, revision: null, campaign_id: CAMPAIGN, author_id: lea.id, author_role: null, distribution_id: null, holder: null, kind: null, visibility: null, key_version: null, sheet_hash: null, ruleset: null, state: null, message_hash: null, confirmed_by: null, confirmed_signature: null };
type DbRow = { [K in keyof typeof EMPTY]: string | number | null } & { target: string; id: string; iv: string; ciphertext: string; signature: string };

async function article(): Promise<DbRow> {
  const sealed = await sealContent(generateContentKey(), { campaignId: CAMPAIGN, contentId: ARTICLE, kind: 'wiki', visibility: 'party', keyVersion: 1, revision: 2 }, { v: 1 }, lea.secret);
  return { ...EMPTY, target: 'content', id: ARTICLE, kind: 'wiki', visibility: 'party', key_version: 1, revision: 2, iv: base64ToBytea(sealed.iv), ciphertext: base64ToBytea(sealed.ct), signature: base64ToBytea(sealed.sig) };
}
async function side(entry: string, holder: string): Promise<DbRow> {
  const sealed = await sealInventoryChange(generateRawAesKey(), { campaignId: CAMPAIGN, holder }, { v: 1 }, lea.secret);
  return { ...EMPTY, target: 'entry', id: entry, holder, author_role: 'owner', distribution_id: TRADE, iv: base64ToBytea(sealed.iv), ciphertext: base64ToBytea(sealed.ciphertext), signature: base64ToBytea(sealed.signature) };
}

vi.mock('../../crypto/identity', () => ({ loadIdentityState: async () => ({ state: 'unlocked', identity: { userId: max.id, signingKeys: max.secret } }) }));
const people = [lea, max, eve];
let rows: DbRow[] = [];
let saved: { rows: Record<string, unknown>[]; by?: string }[] = [];
const service = {
  from: () => ({
    select: () => ({
      in: async (_column: string, ids: string[]) => ({
        data: people.filter((one) => ids.includes(one.id)).map((one) => ({ id: one.id, display_name: 'Name', username: 'name', public_key_ed25519: one.open.ed25519PublicKey, public_key_mldsa: one.open.mldsaPublicKey, deleted_at: one === lea ? '2026-12-01T00:00:00Z' : null })),
        error: null,
      }),
    }),
  }),
  rpc: vi.fn(async (name: string, args: { p_rows?: Record<string, unknown>[]; p_confirmed_by?: string; p_vouch?: boolean; p_ids?: string[] }) => {
    if (name === 'former_rows_to_check') return { data: rows.filter((row) => row.state === null), error: null };
    if (name === 'former_rows_to_confirm') return { data: rows.filter((row) => row.state !== null && (row.author_id === null) === Boolean(args.p_vouch) && (!args.p_ids || args.p_ids.includes(row.id))), error: null };
    const answers = args.p_rows ?? [];
    saved.push({ rows: answers, by: args.p_confirmed_by });
    for (const answer of answers) {
      const row = rows.find((candidate) => candidate.id === answer.id);
      const text = (value: unknown) => (typeof value === 'string' ? base64ToBytea(value) : null);
      if (row) Object.assign(row, { state: answer.state, message_hash: text(answer.messageHash), confirmed_by: args.p_confirmed_by ?? null, confirmed_signature: text(answer.signature) });
    }
    return { data: answers.length, error: null };
  }),
} as unknown as ServiceClient;

const signers = Object.fromEntries(people.map((one) => [one.id, one.open]));
const listed = (): FormerRow[] => formerRowsOf(rows).map((row) => formerRowWire(JSON.parse(JSON.stringify(row)), ''));
const flip = (bytea: string) => bytea.slice(0, -2) + (bytea.endsWith('00') ? '01' : '00');

beforeEach(async () => {
  saved = [];
  rows = [await article(), await side(GIVEN, ANNA), await side(TAKEN, BEN)];
});

describe('the server', () => {
  it('finds the signatures of a former member right', async () => {
    expect(await checkFormerRows(service)).toBe(true);
    expect(rows.map((row) => row.state)).toEqual(['unconfirmed', 'unconfirmed', 'unconfirmed']);
    expect(saved[0].by).toBeUndefined();
  });

  it('closes what was changed', async () => {
    rows[0].ciphertext = flip(rows[0].ciphertext);
    rows[1].holder = BEN;
    await checkFormerRows(service);
    expect(rows.map((row) => row.state)).toEqual(['damaged', 'damaged', 'unconfirmed']);
    expect(rows[0].message_hash).toBeNull();
  });
});

describe('a DM', () => {
  const confirm = async (dm: typeof max) => confirmRows(service, CAMPAIGN, max.id, await confirmationsFor({ rows: listed(), signers }, dm.secret));

  it('confirms what the browser finds right by itself, and the server stores it', async () => {
    await checkFormerRows(service);
    expect(await confirm(max)).toEqual({ ok: true, count: 3 });
    expect(rows.every((row) => row.state === 'confirmed' && row.confirmed_by === max.id)).toBe(true);
  });

  it('is not believed with a key of somebody else', async () => {
    await checkFormerRows(service);
    expect(await confirm(eve)).toEqual({ ok: false, error: 'signature' });
    expect(rows.every((row) => row.state === 'unconfirmed')).toBe(true);
  });

  it('confirms a transfer with both sides or not at all', async () => {
    await checkFormerRows(service);
    rows[2].ciphertext = flip(rows[2].ciphertext);
    expect((await confirmationsFor({ rows: listed(), signers }, max.secret)).map((answer) => answer.id)).toEqual([ARTICLE]);
  });

  it('takes over what a DM confirmed who left since, with the same kind', async () => {
    await checkFormerRows(service);
    await confirm(max);
    const answers = await confirmationsFor({ rows: listed(), signers }, eve.secret);
    expect(answers.map((answer) => answer.statement)).toEqual(['confirmed', 'confirmed', 'confirmed']);
    expect(await confirmRows(service, CAMPAIGN, eve.id, answers)).toEqual({ ok: true, count: 3 });
    rows[0].state = 'vouched';
    expect(await confirmationsFor({ rows: listed().slice(0, 1), signers }, eve.secret)).toEqual([]);
  });

  it('vouches only for what the server had found right, once the keys are gone', async () => {
    await checkFormerRows(service);
    const seen = new Set(listed().flatMap((row) => row.messageHash ?? []));
    expect(await vouchersFor([{ ...listed()[0], state: 'damaged' }], max.secret, seen)).toEqual([]);
    for (const row of rows) Object.assign(row, { author_id: null, signature: '\\x' });
    expect(await confirmationsFor({ rows: listed(), signers }, max.secret)).toEqual([]);
    const answers = await vouchersFor(listed(), max.secret, seen);
    expect(answers.map((answer) => answer.statement)).toEqual(['vouched', 'vouched', 'vouched']);
    expect(await confirmRows(service, CAMPAIGN, max.id, answers)).toEqual({ ok: true, count: 3 });
    rows[0].state = 'unconfirmed';
    rows[0].ciphertext = flip(rows[0].ciphertext);
    expect(await vouchersFor(listed().slice(0, 1), max.secret, seen)).toEqual([]);
  });
});

describe('vouching from a page', () => {
  /** The next answers of the server, and what the page sent */
  const asked: string[][] = [];
  const sent: string[][] = [];
  beforeEach(async () => {
    asked.length = sent.length = 0;
    await checkFormerRows(service);
    for (const row of rows) Object.assign(row, { author_id: null, signature: '\\x' });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const inputs = parseOriginInputs(JSON.parse(String(init.body)).rows)!;
        sent.push(inputs.map((row) => row.id));
        return Response.json({ success: true, ...(await confirmRows(service, CAMPAIGN, max.id, inputs)) });
      }
      const ids = new URL(url, 'https://realm.test').searchParams.get('vouch')!.split(',');
      asked.push(ids);
      // As the database: every side of a transfer one of them belongs to
      const trades = rows.filter((row) => ids.includes(row.id) && row.distribution_id).map((row) => row.distribution_id);
      return Response.json({ success: true, rows: listed().filter((row) => row.state === 'unconfirmed' && (ids.includes(row.id) || trades.includes(row.distributionId))), signers: {} });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const shown = (...ids: string[]) => ids.map((rowId) => ({ id: rowId, seen: listed().find((row) => row.id === rowId)?.messageHash ?? undefined }));

  it('sends both sides of a transfer, and leaves one alone whose other side was not shown', async () => {
    expect(await vouchFor(CAMPAIGN, shown(ARTICLE, GIVEN))).toBe(1);
    expect(sent).toEqual([[ARTICLE]]);
    expect(await vouchFor(CAMPAIGN, shown(GIVEN, TAKEN))).toBe(0);
    expect(sent.at(-1)).toEqual([GIVEN, TAKEN]);
  });

  it('never signs a version the page did not show', async () => {
    const before = shown(ARTICLE);
    const [newer] = [await article()];
    Object.assign(rows[0], { ciphertext: newer.ciphertext, iv: newer.iv, message_hash: null, state: null, author_id: lea.id, signature: newer.signature });
    await checkFormerRows(service);
    Object.assign(rows[0], { author_id: null, signature: '\\x' });
    expect(await vouchFor(CAMPAIGN, before)).toBe(1);
    expect(sent).toEqual([]);
  });

  it('asks in groups', async () => {
    const many = Array.from({ length: 130 }, (_, index) => ({ id: id(1000 + index), seen: 'x' }));
    expect(await vouchFor(CAMPAIGN, [...many, ...shown(ARTICLE)])).toBe(0);
    expect(asked.every((ids) => ids.length <= 20)).toBe(true);
    expect(new Set(asked.flat()).size).toBe(131);
    expect(sent).toEqual([[ARTICLE]]);
  });
});

describe('what a browser sends', () => {
  const good = { target: 'content', id: ARTICLE, section: null, revision: 2, statement: 'confirmed', signature: bytesToBase64(new Uint8Array(3374)) };
  it('is read strictly', () => {
    expect(parseOriginInputs([good])).toEqual([good]);
    const bad = [{ ...good, more: 1 }, { ...good, target: 'chat' }, { ...good, id: 'x' }, { ...good, statement: 'unconfirmed' }, { ...good, revision: 0 }, { ...good, section: 'diary' }, { ...good, signature: bytesToBase64(new Uint8Array(3373)) }, { ...good, signature: '' }];
    for (const row of bad) expect(parseOriginInputs([row]), JSON.stringify(row).slice(0, 120)).toBeNull();
    expect(parseOriginInputs([])).toBeNull();
    expect(parseOriginInputs({})).toBeNull();
    expect(parseOriginInputs([good, good])).toBeNull();
    expect(base64ToBytes(good.signature)).toHaveLength(3374);
  });
});

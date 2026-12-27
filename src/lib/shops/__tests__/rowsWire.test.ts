/** What the server takes as the rows of a shop */
import { describe, expect, it } from 'vitest';
import { bytesToBase64 } from '../../crypto/encoding';
import { HYBRID_WRAPPED_BYTES } from '../../crypto/keyWrap';
import { HYBRID_SIGNATURE_BYTES } from '../../crypto/signing';
import { parseShopPaperBody, parseShopRowsBody, toShopPaperArgs, toShopRowsArgs } from '../rowsServer';

const id = (n: number) => `01900000-0000-7000-8000-00000000000${n}`;
const row = (kind: string, n: number) => ({
  id: id(n),
  kind,
  visibility: kind === 'shop' ? 'party' : 'gm',
  envelope: ENVELOPE,
  grants: [],
});
const ENVELOPE = { v: 1, keyVersion: 1, revision: 2, iv: bytesToBase64(new Uint8Array(12)), ct: bytesToBase64(new Uint8Array(1024)), sig: bytesToBase64(new Uint8Array(HYBRID_SIGNATURE_BYTES)) };
const zeros = (length: number) => bytesToBase64(new Uint8Array(length));
const entry = { characterId: id(7), ownerWrappedKey: zeros(HYBRID_WRAPPED_BYTES), dmKeyVersion: 1, dmWrappedKey: zeros(HYBRID_WRAPPED_BYTES), iv: zeros(12), ciphertext: zeros(1024), signature: zeros(HYBRID_SIGNATURE_BYTES) };
const order = { distributionId: id(9), decision: 'applied' };

describe('parseShopRowsBody', () => {
  it('takes a shop, its secret row or both, with or without an order', () => {
    expect(parseShopRowsBody({ rows: [row('shop', 1), row('shop_secret', 2)], order })?.order).toEqual(order);
    expect(parseShopRowsBody({ rows: [row('shop_secret', 2)] })?.rows).toHaveLength(1);
  });

  it('takes an entry only together with the secret row, whose journal names it', () => {
    const args = toShopRowsArgs(id(8), parseShopRowsBody({ rows: [row('shop_secret', 2)], entry })!);
    expect(args.p_entry).toEqual(entry);
    expect(parseShopRowsBody({ rows: [row('shop', 1)], entry })).toBeNull();
    expect(parseShopRowsBody({ rows: [row('shop_secret', 2)], entry: { ...entry, partyId: id(6) } })).toBeNull();
    expect(parseShopRowsBody({ rows: [row('shop_secret', 2)], entry: null })).toBeNull();
  });

  it('refuses other kinds, the same kind twice, unknown keys and unknown decisions', () => {
    for (const body of [
      { rows: [] },
      { rows: [row('quest', 1)] },
      { rows: [row('shop', 1), row('shop', 2)] },
      { rows: [{ ...row('shop', 1), holders: [] }] },
      { rows: [{ ...row('shop', 1), id: 'x' }] },
      { rows: [row('shop', 1)], more: 1 },
      { rows: [row('shop', 1)], order: { ...order, decision: 'withdrawn' } },
      { rows: [row('shop', 1)], order: { ...order, extra: true } },
      { rows: [row('shop', 1)], order: null },
    ]) {
      expect(parseShopRowsBody(body)).toBeNull();
    }
  });

  it('names the rows as the database reads them', () => {
    const args = toShopRowsArgs(id(8), parseShopRowsBody({ rows: [row('shop', 1)], order })!);
    expect(args).toMatchObject({ p_campaign_id: id(8), p_distribution_id: id(9), p_decision: 'applied' });
    expect(Object.keys(args.p_rows[0]).sort()).toEqual(['ciphertext', 'grants', 'id', 'iv', 'keyVersion', 'kind', 'revision', 'signature', 'visibility']);
  });
});

describe('papers that change hands with the rows', () => {
  const HOLDER = id(5);
  const grants = [{ recipientKind: 'user', recipientId: HOLDER, wrappedKey: zeros(HYBRID_WRAPPED_BYTES) }];
  const part = (kind: string, n: number, more = {}) => ({ ...row(kind, n), visibility: 'selected', grants, ...more });
  const paper = { outside: part('document', 3, { holders: [], textId: id(4) }), inside: part('document_text', 4, { holders: [] }), place: part('document_place', 6), drop: [id(7)] };
  const body = { rows: [row('shop', 1), row('shop_secret', 2)], order, papers: [paper] };

  it('are taken with both parts, their place and what it replaces', () => {
    const args = toShopRowsArgs(id(8), parseShopRowsBody(body)!);
    expect(args.p_papers).toMatchObject([{ outside: { kind: 'document', textId: id(4), holders: [], grants }, inside: { kind: 'document_text', holders: [] }, place: { kind: 'document_place' }, drop: [id(7)] }]);
    const { place: _place, ...back } = paper;
    expect(parseShopRowsBody({ ...body, papers: [back] })?.papers).toEqual([back]);
  });

  it('are refused without the secret row, with a declined order, with parts of two papers or anything unknown', () => {
    for (const bad of [
      { rows: [row('shop', 1)] },
      { order: { ...order, decision: 'declined' } },
      { papers: [] },
      { papers: [paper, paper] },
      { papers: [{ ...paper, inside: part('document_text', 9, { holders: [] }) }] },
      { papers: [{ ...paper, outside: part('document', 3, { textId: id(4) }) }] },
      { papers: [{ ...paper, place: part('document_text', 6, { holders: [] }) }] },
      { papers: [{ ...paper, drop: ['x'] }] },
      { papers: [{ ...paper, title: 'x' }] },
    ])
      expect(parseShopRowsBody({ ...body, ...bad }), JSON.stringify(Object.keys(bad))).toBeNull();
  });
});

describe('what customers read of a paper', () => {
  const copy = (n: number, more = {}) => ({ ...row('shop_paper', n), visibility: 'party', envelope: { ...ENVELOPE, revision: 1 }, ...more });
  const known = (n: number) => ({ id: id(n), revision: n });
  const body = { shop: known(1), document: known(2), text: known(3), rows: [copy(4), copy(5)] };

  it('is taken with its picture and what it was made from', () => {
    expect(parseShopPaperBody(body)).toEqual(body);
    expect(parseShopPaperBody({ ...body, rows: [copy(4)] })?.rows).toHaveLength(1);
    expect(toShopPaperArgs(id(8), parseShopPaperBody(body)!)).toMatchObject({ p_campaign_id: id(8), p_shop: known(1), p_document: known(2), p_text: known(3), p_rows: [{ id: id(4), kind: 'shop_paper' }, { id: id(5) }] });
  });

  it('is refused as another kind, for DM roles only, as a change, twice or with anything unknown', () => {
    for (const bad of [
      { rows: [] },
      { rows: [copy(4), copy(5), copy(6)] },
      { rows: [copy(4), copy(4)] },
      { rows: [copy(4, { kind: 'shop' })] },
      { rows: [copy(4, { visibility: 'gm' })] },
      { rows: [copy(4, { envelope: ENVELOPE })] },
      { shop: { id: id(1) } },
      { document: { id: id(2), revision: 0 } },
      { text: { ...known(3), title: 'x' } },
      { more: 1 },
    ])
      expect(parseShopPaperBody({ ...body, ...bad }), JSON.stringify(bad).slice(0, 80)).toBeNull();
  });
});

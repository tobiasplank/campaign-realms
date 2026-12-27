import { describe, expect, it } from 'vitest';
import type { WikiGallerySlot } from '../../wiki/entry';
import type { WikiImage } from '../../wiki/imagePayload';
import { buildWorldGraph, type WorldNode } from '../index';
import { parseWorldNode, WORLD_LIMITS, type WorldNodePayload } from '../node';
import { shownMemberships, shownPicture } from '../shown';

const id = (nr: number) => `00000000-0000-7000-8000-${String(nr).padStart(12, '0')}`;
const image = (nr: number): WikiImage => ({ path: `${id(900)}/${id(nr)}.bin`, key: `${'A'.repeat(43)}=`, width: 800, height: 600 });
const node = (nr: number, change: Partial<WorldNodePayload> = {}): WorldNode => ({ id: id(nr), visibility: 'party', updatedAt: '', payload: { v: 1, title: `Entry ${nr}`, type: 'organization', parentId: null, summary: '', wikiId: null, ...change } });
const open = (nr: number): WikiGallerySlot => ({ kind: 'image', image: image(nr) });

describe('picture and organizations of an entry', () => {
  const payload = { ...node(1).payload, image: image(1), memberOf: [id(2), id(3)] };

  it('are read strictly', () => {
    expect(parseWorldNode(payload)).toEqual(payload);
    expect(parseWorldNode({ ...payload, memberOf: [id(2), id(2)] })?.memberOf).toEqual([id(2)]);
    const bad = [{ image: null }, { image: { ...image(1), url: 'x' } }, { image: { ...image(1), path: 'https://example.test/a.png' } }, { memberOf: [] }, { memberOf: ['x'] }, { memberOf: id(2) }, { memberOf: Array.from({ length: WORLD_LIMITS.memberOf + 1 }, (_, nr) => id(nr)) }];
    for (const change of bad) expect(parseWorldNode({ ...payload, ...change }), JSON.stringify(change)).toBeNull();
  });
});

describe('the picture an entry shows', () => {
  const own = node(1, { image: image(1) });

  it('is the first open image of its article, otherwise its own', () => {
    expect(shownPicture(own, null)).toEqual(image(1));
    expect(shownPicture(own, { links: {} })).toEqual(image(1));
    expect(shownPicture(own, { links: {}, gallery: [open(2), open(3)] })).toEqual(image(2));
    expect(shownPicture(node(1), { links: {} })).toBeNull();
  });

  it('is never a secret image or its veil, whoever looks', () => {
    const secret: WikiGallerySlot = { kind: 'image', image: image(4), secret: { fid: id(5), audience: 'c', veil: 'hidden' } };
    const veil: WikiGallerySlot = { kind: 'veil', id: id(5) };
    expect(shownPicture(node(1), { links: {}, gallery: [secret, veil] })).toBeNull();
    expect(shownPicture(node(1), { links: {}, gallery: [secret, veil, open(2)] })).toEqual(image(2));
  });
});

describe('the organizations an entry shows', () => {
  const watch = node(2, { wikiId: id(102) });
  const guild = node(3);
  const graph = buildWorldGraph([node(1), watch, guild], 'en');
  const names = (ids: { own?: string[]; article?: string[] }) => shownMemberships(node(1, ids.own ? { memberOf: ids.own } : {}), ids.article ? { links: { memberOf: ids.article } } : null, graph).map((group) => group.id);

  it('are those of the article and its own, each once', () => {
    expect(names({})).toEqual([]);
    expect(names({ own: [id(3)] })).toEqual([id(3)]);
    expect(names({ own: [id(2), id(3)], article: [id(102)] })).toEqual([id(2), id(3)]);
  });

  it('leave out what the reader cannot open, and the entry itself', () => {
    expect(names({ own: [id(99), id(1)], article: [id(199)] })).toEqual([]);
  });
});
